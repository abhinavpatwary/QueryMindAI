"""Page 1: Ask — Plain-English sales analyst workspace with follow-up memory."""

from dataclasses import dataclass
from html import escape
from pathlib import Path
from typing import Callable, Collection, List, Optional
from uuid import uuid4

import streamlit as st

from src.db.csv_sandbox import CSVSandboxError, UploadedCSVSession, ingest_csv_to_sandbox
from src.ui.components import (
    AnswerPayload,
    ThemeMode,
    render_answer_card,
    render_clarification_state,
    render_empty_state,
    render_error_state,
    render_loading_steps,
)

SAMPLE_QUESTIONS = (
    "What was total net revenue by category over the last 12 months?",
    "Which 10 products had the highest return rate this year?",
    "Show monthly order volume and average order value trend.",
    "Who are our top 10 repeat customers by lifetime spend?",
)


@dataclass
class AskExecutionResult:
    """Result contract returned by the backend Text-to-SQL pipeline."""

    status: str  # "success" | "clarify" | "error"
    payload: Optional[AnswerPayload] = None
    clarification_prompt: str = ""
    clarification_options: tuple[str, ...] = ()
    error_message: str = ""
    next_step: str = ""
    technical_details: str = ""


AskRunner = Callable[[str, List[AnswerPayload], ThemeMode], AskExecutionResult]


def default_ask_runner(
    question: str,
    history: List[AnswerPayload],
    theme_mode: ThemeMode,
    on_step: Optional[Callable[[int], None]] = None,
    db_path: Optional[Path] = None,
    allowed_tables: Optional[Collection[str]] = None,
) -> AskExecutionResult:
    """Invoke the real backend Text-to-SQL pipeline."""
    from src.agent.pipeline import run_analyst_question

    return run_analyst_question(
        question=question,
        history=history,
        theme_mode=theme_mode,
        db_path=db_path,
        allowed_tables=allowed_tables,
        on_step=on_step,
    )


def render_ask_page(
    theme_mode: ThemeMode,
    runner: Optional[AskRunner] = None,
) -> None:
    """Render the Ask page with empty, loading, clarification, error, and answer states."""
    if "ask_history" not in st.session_state:
        st.session_state.ask_history = []
    if "pending_clarification" not in st.session_state:
        st.session_state.pending_clarification = None
    if "last_error" not in st.session_state:
        st.session_state.last_error = None
    if "csv_sandbox" not in st.session_state:
        st.session_state.csv_sandbox = None
    if "csv_upload_sig" not in st.session_state:
        st.session_state.csv_upload_sig = None

    header_col, action_col = st.columns([5, 1])
    with header_col:
        st.markdown(
            """
            <div class="qc-page-header" style="border-bottom: none; margin-bottom: 0; padding-bottom: 0;">
              <div>
                <h1 class="qc-page-title">Ask QueryCart</h1>
                <p class="qc-page-subtitle">Ask business questions in plain English and inspect validated SQL, charts, and insights.</p>
              </div>
            </div>
            """,
            unsafe_allow_html=True,
        )
    with action_col:
        if st.session_state.ask_history or st.session_state.last_error:
            if st.button("New thread", key="ask_clear_btn", use_container_width=True):
                st.session_state.ask_history = []
                st.session_state.pending_clarification = None
                st.session_state.last_error = None
                st.rerun()

    st.markdown("<hr style='border: none; border-top: 1px solid var(--qc-border); margin: 0.75rem 0 1rem 0;' />", unsafe_allow_html=True)

    # Optional CSV Upload Q&A Sandbox (strictly isolated from the 12-table retail DB)
    with st.expander("Upload a CSV to query your own dataset", expanded=False):
        uploaded_file = st.file_uploader(
            "Choose a CSV file (max 25 MB)",
            type=["csv"],
            key="ask_csv_uploader",
        )
        if uploaded_file is not None:
            file_bytes = uploaded_file.getvalue()
            sig = f"{uploaded_file.name}:{len(file_bytes)}"
            if sig != st.session_state.csv_upload_sig:
                try:
                    sandbox = ingest_csv_to_sandbox(file_bytes, uploaded_file.name)
                except CSVSandboxError as exc:
                    render_error_state(
                        user_message="Could not load the uploaded CSV file.",
                        next_step="Check that the file is a valid UTF-8 CSV with column headers.",
                        technical_details=str(exc),
                    )
                else:
                    st.session_state.csv_sandbox = sandbox
                    st.session_state.csv_upload_sig = sig
                    st.session_state.ask_history = []
                    st.session_state.pending_clarification = None
                    st.session_state.last_error = None
                    st.rerun()

    active_sandbox: Optional[UploadedCSVSession] = st.session_state.csv_sandbox
    if active_sandbox is not None:
        info_col, reset_col = st.columns([4.4, 1.2])
        with info_col:
            cols_preview = ", ".join(active_sandbox.columns[:8])
            if len(active_sandbox.columns) > 8:
                cols_preview += f" (+{len(active_sandbox.columns) - 8} more)"
            st.markdown(
                f"""
                <div class="qc-card" style="padding: 0.85rem 1.1rem; margin-bottom: 0.85rem;">
                  <div class="qc-insight-label">Active CSV Sandbox</div>
                  <div style="font-size: 0.92rem; color: var(--qc-text);">
                    <strong>{escape(active_sandbox.original_filename)}</strong>
                    &rarr; table <code>{escape(active_sandbox.table_name)}</code>
                    &middot; {active_sandbox.row_count:,} rows
                  </div>
                  <div class="qc-page-subtitle" style="margin-top: 0.25rem;">
                    Columns: {escape(cols_preview)}
                  </div>
                </div>
                """,
                unsafe_allow_html=True,
            )
        with reset_col:
            if st.button("Use Retail DB", key="ask_reset_csv_btn", use_container_width=True):
                st.session_state.csv_sandbox = None
                st.session_state.csv_upload_sig = None
                st.session_state.ask_history = []
                st.session_state.pending_clarification = None
                st.session_state.last_error = None
                st.rerun()

    active_samples = (
        active_sandbox.sample_questions
        if active_sandbox is not None
        else SAMPLE_QUESTIONS
    )

    # Empty state when no conversation turns exist yet
    triggered_question: Optional[str] = st.session_state.pop("rerun_question", None)
    if (
        not triggered_question
        and not st.session_state.ask_history
        and not st.session_state.pending_clarification
    ):
        clicked_sample = render_empty_state(active_samples)
        if clicked_sample:
            triggered_question = clicked_sample

    # Render completed conversation turns (chat-style follow-ups)
    for item in st.session_state.ask_history:
        render_answer_card(item)

    # Render clarification state if the previous question was ambiguous
    clarify_state = st.session_state.pending_clarification
    if clarify_state is not None:
        chosen_option = render_clarification_state(
            prompt_text=clarify_state["prompt"],
            options=clarify_state["options"],
            state_key=clarify_state["id"],
        )
        if chosen_option:
            triggered_question = f"{clarify_state['original_question']} ({chosen_option})"
            st.session_state.pending_clarification = None

    # Render error state cleanly without hiding the question form
    if st.session_state.last_error is not None:
        err = st.session_state.last_error
        render_error_state(
            user_message=err["message"],
            next_step=err["next_step"],
            technical_details=err.get("details"),
        )

    # Large question box & follow-up form
    with st.form(key="ask_question_form", clear_on_submit=True):
        placeholder = (
            "Ask a follow-up (e.g. 'now only for last month')..."
            if st.session_state.ask_history
            else (
                f"Ask a question about {active_sandbox.table_name}..."
                if active_sandbox is not None
                else "Ask a sales question (e.g. 'What was revenue by category in Q4?')..."
            )
        )
        user_input = st.text_area(
            "Question",
            placeholder=placeholder,
            height=96,
            label_visibility="collapsed",
            key="ask_question_textarea",
        )
        submitted = st.form_submit_button("Ask Analyst", type="primary")
        if submitted and user_input.strip():
            triggered_question = user_input.strip()

    if triggered_question:
        st.session_state.last_error = None
        progress_slot = st.empty()

        def _update_step(step_idx: int) -> None:
            with progress_slot.container():
                render_loading_steps(step_idx)

        _update_step(0)

        try:
            if runner is not None:
                _update_step(1)
                result = runner(
                    triggered_question,
                    st.session_state.ask_history,
                    theme_mode,
                )
                _update_step(2)
            else:
                result = default_ask_runner(
                    triggered_question,
                    st.session_state.ask_history,
                    theme_mode,
                    on_step=_update_step,
                    db_path=active_sandbox.db_path if active_sandbox is not None else None,
                    allowed_tables=(
                        (active_sandbox.table_name,)
                        if active_sandbox is not None
                        else None
                    ),
                )
        except Exception as exc:
            progress_slot.empty()
            st.session_state.last_error = {
                "message": "Something went wrong while running your question.",
                "next_step": "Check your LLM provider settings in .env and try again.",
                "details": repr(exc),
            }
            st.rerun()

        progress_slot.empty()

        if result.status == "success" and result.payload is not None:
            from src.config import get_settings
            from src.db.history_store import record_query

            cfg = get_settings()
            result.payload.history_id = record_query(
                question=result.payload.question,
                sql_query=result.payload.sql,
                insight=result.payload.insight,
                explanation=result.payload.explanation,
                row_count=len(result.payload.df),
                latency_ms=float(result.payload.latency_ms or 0.0),
                provider=cfg.llm_provider,
            )
            st.session_state.ask_history.append(result.payload)
        elif result.status == "clarify":
            st.session_state.pending_clarification = {
                "id": uuid4().hex[:8],
                "original_question": triggered_question,
                "prompt": result.clarification_prompt,
                "options": result.clarification_options,
            }
        else:
            st.session_state.last_error = {
                "message": result.error_message or "Unable to answer that question.",
                "next_step": result.next_step or "Try rephrasing your question with specific metrics or dates.",
                "details": result.technical_details,
            }
        st.rerun()
