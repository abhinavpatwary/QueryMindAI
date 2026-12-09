"""Answer card component: Insight first -> Chart -> Table/SQL/Explanation tabs -> Actions."""

from dataclasses import dataclass
from html import escape
from pathlib import Path
from typing import Optional

import pandas as pd
import plotly.graph_objects as go
import streamlit as st

from src.analytics.exporters import export_dataframe_to_excel, export_report_to_pdf
from src.db.history_store import set_favorite, set_feedback
from .state_views import render_error_state, render_no_results_state
from .theme import ThemeMode


@dataclass
class AnswerPayload:
    """Structured answer rendered inside the Ask page."""

    turn_id: str
    question: str
    insight: str
    sql: str
    explanation: str
    df: pd.DataFrame
    figure: Optional[go.Figure] = None
    latency_ms: Optional[float] = None
    total_tokens: int = 0
    saved: bool = False
    feedback: Optional[str] = None
    history_id: Optional[int] = None
    db_path: Optional[Path] = None
    allowed_tables: Optional[tuple[str, ...]] = None
    theme_mode: ThemeMode = "dark"


def _summarize_edited_df(df: pd.DataFrame) -> str:
    """Build a purely factual 1-sentence summary strictly from edited SQL rows."""
    if df.empty:
        return "The edited query succeeded and returned 0 matching rows."
    preview = df.head(1).to_dict(orient="records")[0]
    if len(df) == 1 and len(df.columns) <= 3:
        parts = [f"{k.replace('_', ' ')}: {v}" for k, v in preview.items()]
        return f"Edited query result — {', '.join(parts)}."
    first_desc = ", ".join(f"{k}={v}" for k, v in list(preview.items())[:3])
    return f"Edited query returned {len(df)} rows. Top row: {first_desc}."


def render_answer_card(
    payload: AnswerPayload,
    state_db_path: Optional[Path] = None,
    theme_mode: Optional[ThemeMode] = None,
) -> None:
    """Render an answer strictly ordered: Insight -> Chart -> Table | SQL | Explanation + Controls."""
    active_theme: ThemeMode = theme_mode or st.session_state.get("qc_theme", payload.theme_mode)

    st.markdown(
        f'<div class="qc-question-bubble">{escape(payload.question)}</div>',
        unsafe_allow_html=True,
    )

    if payload.df.empty:
        render_no_results_state(payload.sql)
    else:
        # 1. Short Insight First
        st.markdown(
            f"""
            <div class="qc-insight-card">
              <div class="qc-insight-label">Key Insight</div>
              <p class="qc-insight-text">{escape(payload.insight)}</p>
            </div>
            """,
            unsafe_allow_html=True,
        )

        # 2. Chart (if available for the returned dataset)
        if payload.figure is not None:
            st.plotly_chart(
                payload.figure,
                use_container_width=True,
                key=f"chart_{payload.turn_id}",
            )

    # 3. Tabs for Table, SQL (with safe edit & re-run), and Explanation
    tab_table, tab_sql, tab_explain = st.tabs(["Table", "SQL", "Explanation"])

    with tab_table:
        st.dataframe(payload.df, use_container_width=True, hide_index=True)

    with tab_sql:
        st.code(payload.sql, language="sql")
        st.caption("Edit SQL below (re-validated via read-only safety checks before running):")
        edited_sql = st.text_area(
            "Edit SQL",
            value=payload.sql,
            height=130,
            label_visibility="collapsed",
            key=f"sql_edit_{payload.turn_id}",
        )
        run_edited = st.button(
            "Run Edited SQL",
            key=f"run_edit_{payload.turn_id}",
            type="secondary",
        )
        edit_err_key = f"sql_edit_err_{payload.turn_id}"
        if run_edited:
            from src.analytics.chart_builder import build_auto_chart
            from src.config import get_settings
            from src.db.executor import QueryExecutionError, execute_safe_sql
            from src.security.sql_validator import SQLValidationError

            cfg = get_settings()
            try:
                exec_res = execute_safe_sql(
                    raw_sql=edited_sql,
                    db_path=payload.db_path,
                    allowed_tables=payload.allowed_tables,
                    max_rows=cfg.max_query_rows,
                    timeout_seconds=cfg.query_timeout_seconds,
                )
            except (SQLValidationError, QueryExecutionError) as exc:
                st.session_state[edit_err_key] = {
                    "message": "Edited SQL was blocked or failed to run.",
                    "next_step": "Use a single read-only SELECT query over valid schema tables.",
                    "details": str(exc),
                }
            else:
                st.session_state.pop(edit_err_key, None)
                payload.sql = exec_res.safe_sql
                payload.df = exec_res.df
                payload.figure = build_auto_chart(
                    exec_res.df,
                    question=payload.question,
                    theme_mode=active_theme,
                )
                payload.insight = _summarize_edited_df(exec_res.df)
                payload.explanation = "Executed user-edited read-only SQL query."
                payload.latency_ms = exec_res.elapsed_ms
                st.rerun()

        if st.session_state.get(edit_err_key):
            err = st.session_state[edit_err_key]
            render_error_state(
                user_message=err["message"],
                next_step=err["next_step"],
                technical_details=err.get("details"),
            )

    with tab_explain:
        st.markdown(payload.explanation)

    if payload.df.empty:
        return

    # 4. Export & Action Controls: Copy, CSV, Excel, PDF, Save, Feedback
    col_copy, col_csv, col_xlsx, col_pdf = st.columns(4)

    with col_copy:
        if st.button("Copy SQL", key=f"copy_{payload.turn_id}", use_container_width=True):
            st.session_state[f"copied_{payload.turn_id}"] = True

    with col_csv:
        csv_bytes = payload.df.to_csv(index=False).encode("utf-8")
        st.download_button(
            label="Download CSV",
            data=csv_bytes,
            file_name=f"querycart_{payload.turn_id}.csv",
            mime="text/csv",
            key=f"dl_csv_{payload.turn_id}",
            use_container_width=True,
        )

    with col_xlsx:
        xlsx_bytes = export_dataframe_to_excel(
            df=payload.df,
            question=payload.question,
            insight=payload.insight,
            sql=payload.sql,
        )
        st.download_button(
            label="Download Excel",
            data=xlsx_bytes,
            file_name=f"querycart_{payload.turn_id}.xlsx",
            mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            key=f"dl_xlsx_{payload.turn_id}",
            use_container_width=True,
        )

    with col_pdf:
        pdf_bytes = export_report_to_pdf(
            df=payload.df,
            question=payload.question,
            insight=payload.insight,
            sql=payload.sql,
        )
        st.download_button(
            label="Download PDF",
            data=pdf_bytes,
            file_name=f"querycart_{payload.turn_id}.pdf",
            mime="application/pdf",
            key=f"dl_pdf_{payload.turn_id}",
            use_container_width=True,
        )

    col_save, col_up, col_down, _ = st.columns([1, 1, 1, 1])

    with col_save:
        save_label = "Saved" if payload.saved else "Save"
        if st.button(
            save_label,
            key=f"save_{payload.turn_id}",
            type="primary" if payload.saved else "secondary",
            use_container_width=True,
        ):
            payload.saved = not payload.saved
            if payload.history_id is not None:
                set_favorite(payload.history_id, payload.saved, db_path=state_db_path)
            st.rerun()

    with col_up:
        if st.button(
            "Helpful",
            key=f"up_{payload.turn_id}",
            type="primary" if payload.feedback == "up" else "secondary",
            use_container_width=True,
        ):
            payload.feedback = "up"
            if payload.history_id is not None:
                set_feedback(payload.history_id, "up", db_path=state_db_path)
            st.rerun()

    with col_down:
        if st.button(
            "Issue",
            key=f"down_{payload.turn_id}",
            type="primary" if payload.feedback == "down" else "secondary",
            use_container_width=True,
        ):
            payload.feedback = "down"
            if payload.history_id is not None:
                set_feedback(payload.history_id, "down", db_path=state_db_path)
            st.rerun()

    if st.session_state.get(f"copied_{payload.turn_id}"):
        st.caption("Use the copy icon in the top-right corner of the SQL block to copy to clipboard.")
