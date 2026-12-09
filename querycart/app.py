"""QueryCart: AI Sales Analyst — Streamlit Application Entrypoint."""

from pathlib import Path
import sys

import streamlit as st

PROJECT_ROOT = Path(__file__).resolve().parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.config import get_settings
from src.ui.components import PageName, ThemeMode, inject_theme_css, render_sidebar
from src.ui.pages.ask import render_ask_page
from src.ui.pages.dashboard import render_dashboard_page
from src.ui.pages.evaluation import render_evaluation_page
from src.ui.pages.history import render_history_page
from src.ui.pages.schema import render_schema_page


def _active_model_name(provider: str) -> str:
    settings = get_settings()
    if provider == "gemini":
        return settings.gemini_model
    if provider == "openai":
        return settings.openai_model
    if provider == "ollama":
        return settings.ollama_model
    return "configured"


def main() -> None:
    st.set_page_config(
        page_title="QueryCart: AI Sales Analyst",
        page_icon="Q",
        layout="wide",
        initial_sidebar_state="expanded",
    )

    if "qc_page" not in st.session_state:
        st.session_state.qc_page = "Ask"
    if "qc_theme" not in st.session_state:
        st.session_state.qc_theme = "dark"

    settings = get_settings()
    current_page: PageName = st.session_state.qc_page
    current_theme: ThemeMode = st.session_state.qc_theme

    next_page, next_theme = render_sidebar(
        active_page=current_page,
        theme_mode=current_theme,
        provider_label=settings.llm_provider.capitalize(),
        model_label=_active_model_name(settings.llm_provider),
    )

    if next_page != current_page or next_theme != current_theme:
        st.session_state.qc_page = next_page
        st.session_state.qc_theme = next_theme
        st.rerun()

    inject_theme_css(next_theme)

    if next_page == "Ask":
        render_ask_page(theme_mode=next_theme)
    elif next_page == "Dashboard":
        render_dashboard_page(theme_mode=next_theme)
    elif next_page == "Schema":
        render_schema_page(theme_mode=next_theme)
    elif next_page == "History":
        render_history_page()
    elif next_page == "Evaluation":
        render_evaluation_page(theme_mode=next_theme)


if __name__ == "__main__":
    main()
