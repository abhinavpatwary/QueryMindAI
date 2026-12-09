"""Tests for Module 5: Excel/PDF exporters and safe Editable SQL re-execution."""

from io import BytesIO
from pathlib import Path

from openpyxl import load_workbook
import pandas as pd
import pytest
from streamlit.testing.v1 import AppTest

from src.analytics.exporters import export_dataframe_to_excel, export_report_to_pdf
from src.config import Settings
from src.db.connection import ensure_database_ready

PROJECT_ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def seeded_db() -> Path:
    return ensure_database_ready(Settings(_env_file=None, database_path=str(PROJECT_ROOT / "data" / "querycart.db")))


def test_excel_exporter_creates_valid_two_sheet_workbook() -> None:
    df = pd.DataFrame({
        "category": ["Electronics", "Books"],
        "revenue": [12500.75, 4320.10],
    })
    raw = export_dataframe_to_excel(
        df=df,
        question="Revenue by category?",
        insight="Electronics generated $12,500.75 vs $4,320.10 in Books.",
        sql="SELECT category, revenue FROM summary LIMIT 500",
    )
    wb = load_workbook(BytesIO(raw))
    assert "Results" in wb.sheetnames
    assert "Summary" in wb.sheetnames

    ws = wb["Results"]
    assert ws["A1"].value == "category"
    assert ws["B1"].value == "revenue"
    assert ws["A2"].value == "Electronics"
    assert ws["B2"].value == 12500.75

    summary = wb["Summary"]
    summary_text = "\n".join(str(cell.value or "") for row in summary.iter_rows() for cell in row)
    assert "Revenue by category?" in summary_text
    assert "Electronics generated" in summary_text


def test_pdf_exporter_creates_valid_pdf_report() -> None:
    df = pd.DataFrame({
        "product": [f"SKU-{i}" for i in range(45)],
        "units": list(range(45)),
    })
    pdf_bytes = export_report_to_pdf(
        df=df,
        question="Top products by units",
        insight="Returned 45 products from the catalog.",
        sql="SELECT product, units FROM products LIMIT 500",
    )
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 1500

    empty_pdf = export_report_to_pdf(
        df=pd.DataFrame(),
        question="Empty check",
        insight="No rows.",
        sql="SELECT 1 WHERE 1=0",
    )
    assert empty_pdf.startswith(b"%PDF-")


def test_editable_sql_revalidates_blocks_unsafe_and_updates_on_valid_select(seeded_db: Path) -> None:
    def _edit_sql_app() -> None:
        from pathlib import Path
        import sys
        import pandas as pd
        import streamlit as st

        root = Path.cwd() / "querycart" if (Path.cwd() / "querycart").exists() else Path.cwd()
        if str(root) not in sys.path:
            sys.path.insert(0, str(root))

        from src.config import Settings
        from src.db.connection import ensure_database_ready
        from src.ui.components import AnswerPayload, render_answer_card

        db_path = ensure_database_ready(
            Settings(_env_file=None, database_path=str(root / "data" / "querycart.db"))
        )
        if "test_payload" not in st.session_state:
            st.session_state.test_payload = AnswerPayload(
                turn_id="edit1",
                question="Count categories",
                insight="Initial insight.",
                sql="SELECT COUNT(*) AS category_count FROM categories LIMIT 500",
                explanation="Initial query.",
                df=pd.DataFrame({"category_count": [8]}),
                db_path=db_path,
            )
        render_answer_card(st.session_state.test_payload)

    at = AppTest.from_function(_edit_sql_app, default_timeout=15)
    at.run()
    assert not at.exception

    labels = [b.label for b in at.button]
    assert "Run Edited SQL" in labels
    dl_labels = [d.label for d in at.get("download_button")]
    assert "Download CSV" in dl_labels
    assert "Download Excel" in dl_labels
    assert "Download PDF" in dl_labels

    # 1. Try unsafe SQL edit -> must be blocked and leave original DataFrame intact
    at.text_area(key="sql_edit_edit1").set_value("DROP TABLE orders;")
    next(b for b in at.button if b.label == "Run Edited SQL").click().run()
    assert not at.exception
    rendered = "\n".join(m.value for m in at.markdown)
    assert "Edited SQL was blocked or failed to run." in rendered
    assert at.session_state["test_payload"].df.iloc[0]["category_count"] == 8

    # 2. Try valid SELECT SQL edit -> must re-validate, execute against real DB, and update payload
    at.text_area(key="sql_edit_edit1").set_value("SELECT name FROM categories ORDER BY name LIMIT 3")
    next(b for b in at.button if b.label == "Run Edited SQL").click().run()
    assert not at.exception
    updated = at.session_state["test_payload"]
    assert len(updated.df) == 3
    assert "name" in updated.df.columns
    assert "LIMIT 3" in updated.sql
