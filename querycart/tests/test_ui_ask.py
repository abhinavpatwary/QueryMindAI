"""UI verification tests for Streamlit theme, styles, Ask page, and AnswerCard."""

from pathlib import Path
import tomllib

import pandas as pd
import plotly.express as px
from streamlit.testing.v1 import AppTest

from src.ui.components.answer_card import AnswerPayload
from src.ui.components.theme import get_plotly_layout
from src.ui.pages.ask import SAMPLE_QUESTIONS

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def test_streamlit_config_uses_dark_navy_default() -> None:
    cfg_path = PROJECT_ROOT / ".streamlit" / "config.toml"
    assert cfg_path.exists()
    data = tomllib.loads(cfg_path.read_text(encoding="utf-8"))
    theme = data["theme"]
    assert theme["base"] == "dark"
    assert theme["backgroundColor"] == "#0B1120"
    assert theme["secondaryBackgroundColor"] == "#131C31"
    assert theme["primaryColor"] == "#6366F1"


def test_styles_css_defines_fonts_cards_light_and_mobile() -> None:
    css_path = PROJECT_ROOT / "src" / "ui" / "styles.css"
    css = css_path.read_text(encoding="utf-8")
    assert "Inter" in css
    assert "JetBrains Mono" in css
    assert "#0B1120" in css
    assert "#22C55E" in css
    assert "#EF4444" in css
    assert "@media (max-width: 768px)" in css


def test_plotly_layout_supports_dark_and_light() -> None:
    dark_layout = get_plotly_layout("dark")
    light_layout = get_plotly_layout("light")
    assert dark_layout["template"] == "plotly_dark"
    assert light_layout["template"] == "plotly_white"
    assert dark_layout["font"]["color"] == "#F8FAFC"
    assert light_layout["font"]["color"] == "#0F172A"


def test_ask_page_renders_empty_state_and_handles_submission() -> None:
    at = AppTest.from_file(str(PROJECT_ROOT / "app.py"), default_timeout=15)
    at.run()
    assert not at.exception

    # Sidebar navigation buttons and sample questions should exist
    button_labels = [btn.label for btn in at.button]
    for nav_label in ("Ask", "Dashboard", "Schema", "History", "Evaluation"):
        assert nav_label in button_labels
    for sample in SAMPLE_QUESTIONS:
        assert sample in button_labels

    # Toggle Light theme cleanly via sidebar radio
    at.radio(key="qc_theme_radio").set_value("Light").run()
    assert not at.exception

    # Submit a question through the text area when no API key is configured
    at.text_area(key="ask_question_textarea").set_value("Show total revenue")
    submit_btn = next(btn for btn in at.button if btn.label == "Ask Analyst")
    submit_btn.click().run()
    assert not at.exception
    rendered_html = "\n".join(m.value for m in at.markdown)
    assert "LLM provider is not configured." in rendered_html


def test_answer_payload_with_real_dataframe_and_plotly_fig() -> None:
    df = pd.DataFrame({"category": ["Electronics", "Home"], "revenue": [1200.5, 840.0]})
    fig = px.bar(df, x="category", y="revenue")
    fig.update_layout(**get_plotly_layout("dark"))
    payload = AnswerPayload(
        turn_id="t1",
        question="Revenue by category?",
        insight="Electronics generated $1,200.50 compared to $840.00 in Home.",
        sql="SELECT category, SUM(revenue) AS revenue FROM orders GROUP BY category;",
        explanation="Groups orders by category and sums revenue.",
        df=df,
        figure=fig,
    )
    assert not payload.df.empty
    assert payload.figure is not None


def test_answer_card_and_clarification_render_in_apptest() -> None:
    def _runner_app() -> None:
        from pathlib import Path
        import sys
        import pandas as pd
        import plotly.express as px

        root = Path.cwd() / "querycart" if (Path.cwd() / "querycart").exists() else Path.cwd()
        if str(root) not in sys.path:
            sys.path.insert(0, str(root))

        from src.ui.components import AnswerPayload, render_answer_card, render_clarification_state

        df = pd.DataFrame({"category": ["Electronics", "Home"], "revenue": [1200.5, 840.0]})
        fig = px.bar(df, x="category", y="revenue")
        payload = AnswerPayload(
            turn_id="demo1",
            question="Revenue by category?",
            insight="Electronics leads with $1,200.50 in revenue.",
            sql="SELECT category, SUM(revenue) AS revenue FROM orders GROUP BY category;",
            explanation="Aggregates revenue across categories.",
            df=df,
            figure=fig,
        )
        render_answer_card(payload)
        render_clarification_state(
            "Did you mean net revenue or gross revenue?",
            ("Net revenue", "Gross revenue"),
            state_key="c1",
        )

    at = AppTest.from_function(_runner_app, default_timeout=15)
    at.run()
    assert not at.exception
    labels = [b.label for b in at.button]
    assert "Copy SQL" in labels
    assert "Save" in labels
    assert "Helpful" in labels
    assert "Issue" in labels
    assert "Net revenue" in labels
    assert "Gross revenue" in labels
