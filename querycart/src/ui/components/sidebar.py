"""Sidebar navigation, appearance toggle, and active provider display."""

from typing import Literal, Tuple

import streamlit as st

from .theme import ThemeMode

PageName = Literal["Ask", "Dashboard", "Schema", "History", "Evaluation"]

PAGES: Tuple[PageName, ...] = (
    "Ask",
    "Dashboard",
    "Schema",
    "History",
    "Evaluation",
)


def render_sidebar(
    active_page: PageName,
    theme_mode: ThemeMode,
    provider_label: str,
    model_label: str,
) -> Tuple[PageName, ThemeMode]:
    """Render SaaS sidebar navigation and return (selected_page, theme_mode)."""
    with st.sidebar:
        st.markdown(
            """
            <div class="qc-brand">
              <span class="qc-brand-mark">Q</span>
              <span class="qc-brand-name">QueryCart</span>
            </div>
            """,
            unsafe_allow_html=True,
        )

        st.markdown('<div class="qc-section-label">Workspace</div>', unsafe_allow_html=True)

        selected_page: PageName = active_page
        for page in PAGES:
            is_current = page == active_page
            if st.button(
                page,
                key=f"nav_{page.lower()}",
                use_container_width=True,
                type="primary" if is_current else "secondary",
            ):
                selected_page = page

        st.markdown('<div class="qc-section-label">Appearance</div>', unsafe_allow_html=True)
        theme_choice = st.radio(
            "Theme",
            options=("Dark", "Light"),
            index=0 if theme_mode == "dark" else 1,
            horizontal=True,
            label_visibility="collapsed",
            key="qc_theme_radio",
        )
        next_theme: ThemeMode = "dark" if theme_choice == "Dark" else "light"

        st.markdown('<div class="qc-section-label">Model Configuration</div>', unsafe_allow_html=True)
        st.markdown(
            f"""
            <div class="qc-card" style="padding: 0.75rem 0.9rem; margin-bottom: 0;">
              <div style="font-size: 0.78rem; color: var(--qc-text-muted);">Provider</div>
              <div style="font-size: 0.88rem; font-weight: 600; margin-bottom: 0.4rem;">{provider_label}</div>
              <div style="font-size: 0.78rem; color: var(--qc-text-muted);">Model</div>
              <div style="font-family: 'JetBrains Mono', monospace; font-size: 0.78rem;">{model_label}</div>
            </div>
            """,
            unsafe_allow_html=True,
        )

    return selected_page, next_theme
