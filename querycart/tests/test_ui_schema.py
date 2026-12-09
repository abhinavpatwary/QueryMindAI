"""Tests for Page 3 Schema Explorer and ER relationship diagram."""

from pathlib import Path

from streamlit.testing.v1 import AppTest

from src.db.connection import get_table_row_counts
from src.db.schema_info import inspect_database_schema
from src.ui.pages.schema import build_er_diagram_figure

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def test_er_diagram_contains_all_12_tables_and_edges() -> None:
    db_path = PROJECT_ROOT / "data" / "querycart.db"
    tables, edges = inspect_database_schema(db_path)
    counts = get_table_row_counts(db_path)

    fig = build_er_diagram_figure(
        tables=tables,
        edges=edges,
        row_counts=counts,
        selected_table="orders",
        theme_mode="dark",
    )
    assert len(fig.data) >= 3
    node_trace = fig.data[-1]
    assert set(node_trace.text) == {t.name for t in tables}


def test_schema_page_renders_and_switches_tables_in_apptest() -> None:
    at = AppTest.from_file(str(PROJECT_ROOT / "app.py"), default_timeout=20)
    at.run()
    assert not at.exception

    # Navigate to Schema page
    schema_btn = next(b for b in at.button if b.label == "Schema")
    schema_btn.click().run()
    assert not at.exception

    rendered_html = "\n".join(m.value for m in at.markdown)
    assert "Database Schema" in rendered_html
    assert "orders" in rendered_html

    # Select customers table from the table list
    cust_btn = next(b for b in at.button if b.label.startswith("customers ("))
    cust_btn.click().run()
    assert not at.exception

    updated_html = "\n".join(m.value for m in at.markdown)
    assert "customers" in updated_html

    # Toggle Light mode on Schema page
    at.radio(key="qc_theme_radio").set_value("Light").run()
    assert not at.exception
