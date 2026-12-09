"""Page 4: History — Past queries, favorites filter, and one-click rerun."""

from html import escape
from pathlib import Path
from typing import Optional

import streamlit as st

from src.db.history_store import (
    delete_history_entry,
    list_history,
    toggle_favorite,
)


def render_history_page(state_db_path: Optional[Path] = None) -> None:
    """Render persisted query history, favorites filter, and rerun actions."""
    st.markdown(
        """
        <div class="qc-page-header">
          <div>
            <h1 class="qc-page-title">Query History</h1>
            <p class="qc-page-subtitle">Browse past questions, filter saved favorites, and rerun any query in Ask.</p>
          </div>
        </div>
        """,
        unsafe_allow_html=True,
    )

    all_entries = list_history(db_path=state_db_path)

    if not all_entries:
        st.markdown(
            """
            <div class="qc-empty-hero">
              <h2 class="qc-empty-title">No queries recorded yet</h2>
              <p class="qc-empty-body">
                Questions you run in the Ask workspace are saved automatically here so you can
                star favorites, review generated SQL, and rerun analyses anytime.
              </p>
            </div>
            """,
            unsafe_allow_html=True,
        )
        if st.button("Go to Ask", type="primary", key="history_go_ask_btn"):
            st.session_state.qc_page = "Ask"
            st.rerun()
        return

    # Real summary counters
    fav_count = sum(1 for e in all_entries if e.is_favorite)
    helpful_count = sum(1 for e in all_entries if e.feedback == "up")

    c1, c2, c3 = st.columns(3)
    with c1:
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Saved Runs</div>'
            f'<div class="qc-kpi-value">{len(all_entries)}</div></div>',
            unsafe_allow_html=True,
        )
    with c2:
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Favorites</div>'
            f'<div class="qc-kpi-value">{fav_count}</div></div>',
            unsafe_allow_html=True,
        )
    with c3:
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Marked Helpful</div>'
            f'<div class="qc-kpi-value">{helpful_count}</div></div>',
            unsafe_allow_html=True,
        )

    # Search and Favorites Filter
    search_col, fav_col = st.columns([3.5, 1.5])
    with search_col:
        search_text = st.text_input(
            "Search history",
            placeholder="Search by question, insight, or SQL...",
            label_visibility="collapsed",
            key="history_search_input",
        )
    with fav_col:
        favorites_only = st.toggle(
            "Favorites only",
            value=False,
            key="history_favorites_toggle",
        )

    filtered = list_history(
        search=search_text,
        favorites_only=favorites_only,
        db_path=state_db_path,
    )

    if not filtered:
        st.info("No saved queries match your current search or favorites filter.")
        return

    for entry in filtered:
        meta_parts = [entry.created_at, f"{entry.row_count} rows"]
        if entry.latency_ms > 0:
            meta_parts.append(f"{entry.latency_ms:.0f} ms")
        if entry.provider:
            meta_parts.append(entry.provider)
        meta_line = " · ".join(meta_parts)

        insight_html = (
            f'<p class="qc-page-subtitle" style="margin-top:0.45rem;">{escape(entry.insight)}</p>'
            if entry.insight
            else ""
        )

        st.markdown(
            f"""
            <div class="qc-card">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem; flex-wrap:wrap;">
                <div style="font-size:1rem; font-weight:600; color:var(--qc-text);">{escape(entry.question)}</div>
                <div class="qc-meta-tag">{escape(meta_line)}</div>
              </div>
              {insight_html}
            </div>
            """,
            unsafe_allow_html=True,
        )

        if entry.sql_query:
            with st.expander("View SQL", expanded=False):
                st.code(entry.sql_query, language="sql")

        b_rerun, b_fav, b_del, _ = st.columns([1.1, 1.2, 1.0, 2.7])
        with b_rerun:
            if st.button("Rerun", key=f"hist_rerun_{entry.id}", type="primary", use_container_width=True):
                st.session_state.rerun_question = entry.question
                st.session_state.qc_page = "Ask"
                st.rerun()

        with b_fav:
            fav_label = "Favorited" if entry.is_favorite else "Favorite"
            if st.button(
                fav_label,
                key=f"hist_fav_{entry.id}",
                type="primary" if entry.is_favorite else "secondary",
                use_container_width=True,
            ):
                toggle_favorite(entry.id, db_path=state_db_path)
                st.rerun()

        with b_del:
            if st.button("Delete", key=f"hist_del_{entry.id}", use_container_width=True):
                delete_history_entry(entry.id, db_path=state_db_path)
                st.rerun()
