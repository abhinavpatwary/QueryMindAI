"""Tests for persistent query history store and Page 4 History UI."""

from pathlib import Path

from streamlit.testing.v1 import AppTest

from src.db.history_store import (
    delete_history_entry,
    list_history,
    record_query,
    set_feedback,
    toggle_favorite,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def test_history_store_crud_search_favorites_and_feedback(tmp_path: Path) -> None:
    db_file = tmp_path / "state.db"
    assert list_history(db_path=db_file) == []

    id1 = record_query(
        question="Total revenue by category?",
        sql_query="SELECT c.name, SUM(oi.line_total) FROM order_items oi JOIN products p ON p.id=oi.product_id JOIN categories c ON c.id=p.category_id GROUP BY c.id;",
        insight="Electronics leads revenue.",
        row_count=8,
        latency_ms=145.2,
        provider="gemini",
        model="gemini-4-hydrogen",
        db_path=db_file,
    )
    id2 = record_query(
        question="Top 5 returned products?",
        sql_query="SELECT product_id, COUNT(*) FROM returns GROUP BY product_id LIMIT 5;",
        insight="5 products had elevated returns.",
        row_count=5,
        latency_ms=98.0,
        provider="ollama",
        model="qwen2.5-coder:7b",
        is_favorite=True,
        db_path=db_file,
    )

    all_items = list_history(db_path=db_file)
    assert [e.id for e in all_items] == [id2, id1]

    fav_items = list_history(favorites_only=True, db_path=db_file)
    assert [e.id for e in fav_items] == [id2]

    searched = list_history(search="category", db_path=db_file)
    assert [e.id for e in searched] == [id1]

    new_fav = toggle_favorite(id1, db_path=db_file)
    assert new_fav is True
    set_feedback(id1, "up", db_path=db_file)

    updated = [e for e in list_history(db_path=db_file) if e.id == id1][0]
    assert updated.is_favorite is True
    assert updated.feedback == "up"

    delete_history_entry(id2, db_path=db_file)
    assert [e.id for e in list_history(db_path=db_file)] == [id1]


def test_history_page_empty_state_in_apptest(tmp_path: Path) -> None:
    code_path = str(tmp_path / "empty_state.db")
    src_text = (
        "from pathlib import Path\nimport sys\n"
        f"root = Path(r'{PROJECT_ROOT}')\n"
        "if str(root) not in sys.path: sys.path.insert(0, str(root))\n"
        "from src.ui.pages.history import render_history_page\n"
        f"render_history_page(state_db_path=Path(r'{code_path}'))\n"
    )
    script_file = tmp_path / "run_empty_hist.py"
    script_file.write_text(src_text, encoding="utf-8")

    at = AppTest.from_file(str(script_file), default_timeout=15)
    at.run()
    assert not at.exception
    rendered = "\n".join(m.value for m in at.markdown)
    assert "No queries recorded yet" in rendered
    assert any(b.label == "Go to Ask" for b in at.button)


def test_history_page_populated_favorite_and_rerun_flow(tmp_path: Path) -> None:
    state_db = tmp_path / "populated_state.db"
    record_query(
        question="What was net revenue in Q4?",
        sql_query="SELECT SUM(total_amount) FROM orders;",
        insight="Q4 revenue peaked in December.",
        row_count=1,
        latency_ms=112.0,
        provider="gemini",
        db_path=state_db,
    )

    script_file = tmp_path / "run_pop_hist.py"
    script_file.write_text(
        "from pathlib import Path\nimport sys\nimport streamlit as st\n"
        f"root = Path(r'{PROJECT_ROOT}')\n"
        "if str(root) not in sys.path: sys.path.insert(0, str(root))\n"
        "if 'qc_page' not in st.session_state: st.session_state.qc_page = 'History'\n"
        "from src.ui.pages.history import render_history_page\n"
        f"render_history_page(state_db_path=Path(r'{state_db}'))\n",
        encoding="utf-8",
    )

    at = AppTest.from_file(str(script_file), default_timeout=15)
    at.run()
    assert not at.exception
    rendered = "\n".join(m.value for m in at.markdown)
    assert "What was net revenue in Q4?" in rendered

    # Toggle favorite
    fav_btn = next(b for b in at.button if b.label == "Favorite")
    fav_btn.click().run()
    assert not at.exception
    assert any(b.label == "Favorited" for b in at.button)

    # Click Rerun -> updates session state to jump to Ask with rerun_question
    rerun_btn = next(b for b in at.button if b.label == "Rerun")
    rerun_btn.click().run()
    assert not at.exception
    assert at.session_state["qc_page"] == "Ask"
    assert at.session_state["rerun_question"] == "What was net revenue in Q4?"
