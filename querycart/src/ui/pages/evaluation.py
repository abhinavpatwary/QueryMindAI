"""Page 5: Evaluation — Real accuracy, response time, token usage, and failure logs."""

from pathlib import Path
from typing import Optional

import pandas as pd
import plotly.express as px
import streamlit as st

from src.eval.eval_store import get_eval_run_cases, list_eval_runs
from src.eval.runner import run_evaluation_suite
from src.llm import LLMProviderError
from src.ui.components import ThemeMode, get_plotly_layout, render_error_state


def render_evaluation_page(
    theme_mode: ThemeMode,
    state_db_path: Optional[Path] = None,
) -> None:
    """Render evaluation metrics and failure analysis strictly from real recorded runs."""
    st.markdown(
        """
        <div class="qc-page-header">
          <div>
            <h1 class="qc-page-title">Model Evaluation</h1>
            <p class="qc-page-subtitle">Measured SQL execution accuracy, response latency, token usage, and failure diagnostics.</p>
          </div>
        </div>
        """,
        unsafe_allow_html=True,
    )

    with st.expander("Run 50-Question Evaluation Benchmark", expanded=False):
        st.caption(
            "Executes benchmark questions through the live LLM pipeline and checks real SQL result equivalence."
        )
        b_col1, b_col2, _ = st.columns([1.2, 1.3, 2.5])
        run_10 = b_col1.button("Run Quick Check (10)", key="eval_run_10_btn", use_container_width=True)
        run_50 = b_col2.button("Run Full Suite (50)", key="eval_run_50_btn", type="primary", use_container_width=True)

        if run_10 or run_50:
            limit = 10 if run_10 else 50
            progress_bar = st.progress(0, text="Starting evaluation benchmark...")

            def _on_prog(idx: int, total: int, qid: str) -> None:
                progress_bar.progress(min(idx / max(total, 1), 1.0), text=f"Evaluating {qid} ({idx}/{total})...")

            try:
                run_evaluation_suite(
                    state_db_path=state_db_path,
                    limit=limit,
                    on_progress=_on_prog,
                )
            except LLMProviderError as exc:
                progress_bar.empty()
                render_error_state(
                    user_message="LLM provider is not configured for live evaluation.",
                    next_step="Set GEMINI_API_KEY, OPENAI_API_KEY, or LLM_PROVIDER=ollama in querycart/.env, or run pytest.",
                    technical_details=str(exc),
                )
            else:
                progress_bar.empty()
                st.rerun()

    runs = list_eval_runs(db_path=state_db_path)

    if not runs:
        st.markdown(
            """
            <div class="qc-empty-hero">
              <h2 class="qc-empty-title">No evaluation runs recorded yet</h2>
              <p class="qc-empty-body">
                Accuracy, response time, token usage, and failure breakdowns will appear here once
                you run the 50-question evaluation benchmark above or via CLI. No simulated metrics are shown.
              </p>
            </div>
            """,
            unsafe_allow_html=True,
        )
        return

    run_labels = {
        f"Run #{r.run_id} · {r.provider}/{r.model} · {r.accuracy_pct:.1f}% ({r.created_at})": r
        for r in runs
    }
    selected_label = st.selectbox(
        "Evaluation Run",
        options=list(run_labels.keys()),
        index=0,
        key="eval_run_select",
    )
    selected_run = run_labels[selected_label]
    cases = get_eval_run_cases(selected_run.run_id, db_path=state_db_path)

    # 4 Real KPI Cards
    c1, c2, c3, c4 = st.columns(4)
    with c1:
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Accuracy</div>'
            f'<div class="qc-kpi-value">{selected_run.accuracy_pct:.1f}%</div>'
            f'<div class="qc-kpi-delta">{selected_run.passed_count} / {selected_run.total_questions} passed</div></div>',
            unsafe_allow_html=True,
        )
    with c2:
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Avg Response Time</div>'
            f'<div class="qc-kpi-value">{selected_run.avg_latency_ms:.0f} ms</div>'
            f'<div class="qc-kpi-delta">{selected_run.provider} / {selected_run.model}</div></div>',
            unsafe_allow_html=True,
        )
    with c3:
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Total Tokens</div>'
            f'<div class="qc-kpi-value">{selected_run.total_tokens:,}</div>'
            f'<div class="qc-kpi-delta">Across {selected_run.total_questions} questions</div></div>',
            unsafe_allow_html=True,
        )
    with c4:
        fail_cls = "qc-delta-neg" if selected_run.failed_count > 0 else "qc-delta-pos"
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Failures</div>'
            f'<div class="qc-kpi-value">{selected_run.failed_count}</div>'
            f'<div class="qc-kpi-delta {fail_cls}">{"Needs review" if selected_run.failed_count > 0 else "Zero failures"}</div></div>',
            unsafe_allow_html=True,
        )

    if not cases:
        st.info("No individual test case records stored for this evaluation run.")
        return

    df_cases = pd.DataFrame(
        [
            {
                "ID": c.question_id,
                "Difficulty": c.difficulty.capitalize(),
                "Question": c.question,
                "Passed": c.passed,
                "Latency (ms)": round(c.latency_ms, 1),
                "Tokens": c.total_tokens,
                "Error Category": c.error_category or "—",
                "Error Detail": c.error_detail,
                "Expected SQL": c.expected_sql,
                "Generated SQL": c.generated_sql,
            }
            for c in cases
        ]
    )

    plotly_layout = get_plotly_layout(theme_mode)
    left_col, right_col = st.columns(2)

    with left_col:
        st.markdown('<div class="qc-section-label">Accuracy by Difficulty</div>', unsafe_allow_html=True)
        diff_df = (
            df_cases.groupby("Difficulty", as_index=False)
            .agg(
                accuracy_pct=("Passed", lambda s: round(float(s.mean()) * 100.0, 1)),
                count=("Passed", "count"),
            )
        )
        fig_acc = px.bar(
            diff_df,
            x="Difficulty",
            y="accuracy_pct",
            text="accuracy_pct",
            labels={"accuracy_pct": "Accuracy (%)", "Difficulty": ""},
        )
        fig_acc.update_traces(
            marker_color="#6366F1",
            texttemplate="%{text:.1f}%",
            textposition="outside",
        )
        fig_acc.update_layout(**plotly_layout, height=320, yaxis_range=[0, 110], showlegend=False)
        st.plotly_chart(fig_acc, use_container_width=True, key="eval_diff_chart")

    with right_col:
        st.markdown('<div class="qc-section-label">Response Time Distribution</div>', unsafe_allow_html=True)
        fig_lat = px.histogram(
            df_cases,
            x="Latency (ms)",
            nbins=min(15, max(5, len(df_cases))),
            labels={"Latency (ms)": "Latency (ms)"},
        )
        fig_lat.update_traces(marker_color="#38BDF8")
        fig_lat.update_layout(**plotly_layout, height=320, showlegend=False)
        st.plotly_chart(fig_lat, use_container_width=True, key="eval_latency_chart")

    # Failures Breakdown
    failures_df = df_cases[~df_cases["Passed"]].copy()
    st.markdown('<div class="qc-section-label">Failures & Diagnostics</div>', unsafe_allow_html=True)
    if failures_df.empty:
        st.success("All questions in this evaluation run passed.")
    else:
        st.dataframe(
            failures_df[
                ["ID", "Difficulty", "Question", "Error Category", "Error Detail", "Latency (ms)"]
            ],
            use_container_width=True,
            hide_index=True,
        )
        with st.expander("Inspect Failed SQL Comparisons", expanded=False):
            for _, row in failures_df.iterrows():
                st.markdown(f"**{row['ID']} ({row['Difficulty']})** — {row['Question']}")
                c_exp, c_gen = st.columns(2)
                with c_exp:
                    st.caption("Expected SQL")
                    st.code(row["Expected SQL"], language="sql")
                with c_gen:
                    st.caption("Generated SQL")
                    st.code(row["Generated SQL"] or "-- No SQL generated --", language="sql")
