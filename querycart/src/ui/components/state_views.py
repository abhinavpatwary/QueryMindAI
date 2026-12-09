"""Empty, loading, error, no-results, and clarification UI states."""

from html import escape
from typing import Optional, Sequence

import streamlit as st

LOADING_STEPS: Sequence[str] = (
    "Generating SQL",
    "Validating safety",
    "Running query",
)


def render_empty_state(sample_questions: Sequence[str]) -> Optional[str]:
    """Render welcome guidance with clickable sample questions. Returns clicked question."""
    st.markdown(
        """
        <div class="qc-empty-hero">
          <h2 class="qc-empty-title">Ask your retail database in plain English</h2>
          <p class="qc-empty-body">
            QueryCart translates business questions into read-only SQLite queries,
            validates them with an AST safety check, and returns charts and concise answers.
          </p>
        </div>
        """,
        unsafe_allow_html=True,
    )

    st.markdown('<div class="qc-section-label">Sample Questions</div>', unsafe_allow_html=True)
    clicked: Optional[str] = None
    cols = st.columns(2)
    for idx, question in enumerate(sample_questions):
        with cols[idx % 2]:
            if st.button(
                question,
                key=f"sample_q_{idx}",
                use_container_width=True,
            ):
                clicked = question
    return clicked


def render_loading_steps(active_step_index: int) -> None:
    """Render real execution step progress (0: generating, 1: validating, 2: running)."""
    items = []
    for idx, label in enumerate(LOADING_STEPS):
        if idx < active_step_index:
            cls = "qc-step qc-step-done"
            prefix = "Done"
        elif idx == active_step_index:
            cls = "qc-step qc-step-active"
            prefix = "Running"
        else:
            cls = "qc-step"
            prefix = "Pending"
        items.append(
            f'<span class="{cls}"><span>{idx + 1}. {escape(label)}</span>'
            f'<span style="opacity:0.7;">· {prefix}</span></span>'
        )
    st.markdown(f'<div class="qc-steps">{"".join(items)}</div>', unsafe_allow_html=True)


def render_error_state(
    user_message: str,
    next_step: str,
    technical_details: Optional[str] = None,
) -> None:
    """Render a plain-English error message with collapsed technical details."""
    st.markdown(
        f"""
        <div class="qc-error-card">
          <p class="qc-error-title">{escape(user_message)}</p>
          <p class="qc-error-next">{escape(next_step)}</p>
        </div>
        """,
        unsafe_allow_html=True,
    )
    if technical_details:
        with st.expander("Technical details", expanded=False):
            st.code(technical_details, language="text")


def render_no_results_state(sql: str) -> None:
    """Render an informative zero-row state."""
    st.markdown(
        """
        <div class="qc-card">
          <p class="qc-error-title">No matching rows found</p>
          <p class="qc-error-next">
            Your query ran safely against the database, but no records matched those filters.
            Try broadening the date range, product category, or status filter.
          </p>
        </div>
        """,
        unsafe_allow_html=True,
    )
    with st.expander("View executed SQL", expanded=False):
        st.code(sql, language="sql")


def render_clarification_state(
    prompt_text: str,
    options: Sequence[str],
    state_key: str,
) -> Optional[str]:
    """Render a clarification request with clickable options before generating SQL."""
    st.markdown(
        f"""
        <div class="qc-card">
          <div class="qc-insight-label">Clarification Needed</div>
          <p class="qc-insight-text">{escape(prompt_text)}</p>
        </div>
        """,
        unsafe_allow_html=True,
    )
    if not options:
        return None

    chosen: Optional[str] = None
    cols = st.columns(min(len(options), 3))
    for idx, opt in enumerate(options):
        with cols[idx % len(cols)]:
            if st.button(opt, key=f"clarify_{state_key}_{idx}", use_container_width=True):
                chosen = opt
    return chosen
