"""Real Excel (.xlsx) and PDF report exporters grounded strictly in executed DataFrames."""

from datetime import datetime, timezone
from io import BytesIO
from typing import Sequence

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
import pandas as pd
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, Preformatted, SimpleDocTemplate, Spacer, Table, TableStyle


def _safe_cell_value(val: object) -> object:
    if pd.isna(val):
        return ""
    if isinstance(val, (int, float, str, bool)):
        return val
    return str(val)


def export_dataframe_to_excel(
    df: pd.DataFrame,
    question: str,
    insight: str,
    sql: str,
) -> bytes:
    """Build a formatted 2-sheet Excel workbook (Results + Summary) from real query results."""
    wb = Workbook()

    # Sheet 1: Results
    ws = wb.active
    ws.title = "Results"
    ws.freeze_panes = "A2"

    header_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    body_font = Font(name="Calibri", size=10, color="0F172A")

    headers = list(df.columns)
    for col_idx, col_name in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=col_idx, value=str(col_name))
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="left", vertical="center")

    for row_idx, row in enumerate(df.itertuples(index=False, name=None), start=2):
        for col_idx, val in enumerate(row, start=1):
            cell = ws.cell(row=row_idx, column=col_idx, value=_safe_cell_value(val))
            cell.font = body_font

    for col_idx, col_name in enumerate(headers, start=1):
        max_len = len(str(col_name))
        if not df.empty:
            col_max = int(df.iloc[:, col_idx - 1].astype(str).str.len().max() or 0)
            max_len = max(max_len, col_max)
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 4, 12), 48)

    # Sheet 2: Summary & Audit Metadata
    summary_ws = wb.create_sheet(title="Summary")
    summary_rows: Sequence[tuple[str, object]] = (
        ("Report", "QueryCart Analyst Export"),
        ("Generated (UTC)", datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")),
        ("Question", question),
        ("Key Insight", insight),
        ("Row Count", int(len(df))),
        ("Validated SQL", sql),
    )
    for idx, (label, value) in enumerate(summary_rows, start=1):
        k_cell = summary_ws.cell(row=idx, column=1, value=label)
        k_cell.font = Font(name="Calibri", size=10, bold=True, color="334155")
        v_cell = summary_ws.cell(row=idx, column=2, value=value)
        v_cell.font = Font(name="Calibri", size=10, color="0F172A")
        v_cell.alignment = Alignment(wrap_text=True, vertical="top")

    summary_ws.column_dimensions["A"].width = 20
    summary_ws.column_dimensions["B"].width = 88

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def export_report_to_pdf(
    df: pd.DataFrame,
    question: str,
    insight: str,
    sql: str,
    max_table_rows: int = 40,
) -> bytes:
    """Build a clean, readable PDF analyst report with question, insight, SQL, and results."""
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=letter,
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36,
        title="QueryCart Analyst Report",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "QCTitle",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=16,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=4,
    )
    meta_style = ParagraphStyle(
        "QCMeta",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8.5,
        textColor=colors.HexColor("#64748B"),
        spaceAfter=12,
    )
    section_style = ParagraphStyle(
        "QCSection",
        parent=styles["Heading3"],
        fontName="Helvetica-Bold",
        fontSize=10.5,
        textColor=colors.HexColor("#4F46E5"),
        spaceBefore=8,
        spaceAfter=4,
    )
    body_style = ParagraphStyle(
        "QCBody",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=13.5,
        textColor=colors.HexColor("#1E293B"),
        spaceAfter=6,
    )
    sql_style = ParagraphStyle(
        "QCSql",
        fontName="Courier",
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#0F172A"),
        backColor=colors.HexColor("#F1F5F9"),
        borderPadding=6,
    )
    cell_style = ParagraphStyle(
        "QCCell",
        fontName="Helvetica",
        fontSize=8,
        leading=10,
        textColor=colors.HexColor("#0F172A"),
    )
    header_cell_style = ParagraphStyle(
        "QCHeaderCell",
        fontName="Helvetica-Bold",
        fontSize=8.5,
        leading=10.5,
        textColor=colors.white,
    )

    def _esc(text: str) -> str:
        return (
            text.replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
        )

    story = [
        Paragraph("QueryCart Analyst Report", title_style),
        Paragraph(
            f"Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} | "
            f"Returned rows: {len(df)}",
            meta_style,
        ),
        Paragraph("Question", section_style),
        Paragraph(_esc(question), body_style),
        Paragraph("Key Insight", section_style),
        Paragraph(_esc(insight), body_style),
        Paragraph("Validated SQL", section_style),
        Preformatted(sql.strip(), sql_style),
        Spacer(1, 10),
        Paragraph("Query Results", section_style),
    ]

    if df.empty:
        story.append(Paragraph("The query returned 0 matching rows.", body_style))
    else:
        display_df = df.head(max_table_rows)
        # Keep PDF table readable even for wide schemas by showing up to 8 columns
        cols = list(display_df.columns)[:8]
        table_data = [[Paragraph(_esc(str(c)), header_cell_style) for c in cols]]
        for row in display_df[cols].itertuples(index=False, name=None):
            table_data.append(
                [Paragraph(_esc(str(_safe_cell_value(v))[:120]), cell_style) for v in row]
            )

        avail_width = letter[0] - 72
        col_width = avail_width / max(len(cols), 1)
        tbl = Table(table_data, colWidths=[col_width] * len(cols), repeatRows=1)
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4F46E5")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 5),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(tbl)
        if len(df) > max_table_rows:
            story.append(Spacer(1, 6))
            story.append(
                Paragraph(
                    f"Showing top {max_table_rows} of {len(df)} rows. Download CSV or Excel for the full result set.",
                    meta_style,
                )
            )

    doc.build(story)
    return buf.getvalue()
