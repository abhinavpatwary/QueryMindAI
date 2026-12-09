"""Tests for Page 2 Dashboard queries, period deltas, and Streamlit UI rendering."""

from pathlib import Path

from streamlit.testing.v1 import AppTest

from src.analytics.dashboard_queries import load_dashboard_snapshot

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def test_dashboard_snapshot_returns_real_metrics_and_breakdowns() -> None:
    db_path = PROJECT_ROOT / "data" / "querycart.db"
    snapshot = load_dashboard_snapshot(window_days=90, db_path=db_path)

    assert len(snapshot.kpis) == 4
    labels = [k.label for k in snapshot.kpis]
    assert labels == ["Net Revenue", "Orders", "Avg Order Value", "Return Rate"]

    rev_kpi, ord_kpi, aov_kpi, ret_kpi = snapshot.kpis
    assert rev_kpi.current_value > 0
    assert ord_kpi.current_value > 0
    assert aov_kpi.current_value > 0
    assert 0.0 <= ret_kpi.current_value <= 100.0
    assert ret_kpi.higher_is_better is False

    assert not snapshot.revenue_trend_df.empty
    assert len(snapshot.top_categories_df) == 8
    assert len(snapshot.top_products_df) == 10


def test_dashboard_page_renders_in_apptest_dark_and_light() -> None:
    at = AppTest.from_file(str(PROJECT_ROOT / "app.py"), default_timeout=20)
    at.run()
    assert not at.exception

    # Navigate to Dashboard via sidebar button
    dash_btn = next(b for b in at.button if b.label == "Dashboard")
    dash_btn.click().run()
    assert not at.exception

    rendered_html = "\n".join(m.value for m in at.markdown)
    assert "Sales Dashboard" in rendered_html
    assert "Net Revenue" in rendered_html
    assert "Avg Order Value" in rendered_html
    assert "Return Rate" in rendered_html

    # Change comparison window to Last 30 Days
    at.selectbox(key="dashboard_window_select").set_value("Last 30 Days").run()
    assert not at.exception

    # Switch theme to Light while on Dashboard
    at.radio(key="qc_theme_radio").set_value("Light").run()
    assert not at.exception
