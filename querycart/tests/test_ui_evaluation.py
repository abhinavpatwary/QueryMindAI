"""Tests for evaluation telemetry store and Page 5 Evaluation UI."""

from pathlib import Path

from streamlit.testing.v1 import AppTest

from src.eval.eval_store import (
    EvalCaseInput,
    get_eval_run_cases,
    list_eval_runs,
    record_eval_run,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def test_eval_store_records_aggregates_and_failures(tmp_path: Path) -> None:
    db_file = tmp_path / "eval_state.db"
    assert list_eval_runs(db_path=db_file) == []

    run_id = record_eval_run(
        provider="gemini",
        model="gemini-4-hydrogen",
        cases=[
            EvalCaseInput(
                question_id="Q01",
                difficulty="easy",
                question="Count customers",
                expected_sql="SELECT COUNT(*) FROM customers;",
                generated_sql="SELECT COUNT(*) FROM customers;",
                passed=True,
                latency_ms=120.0,
                total_tokens=150,
            ),
            EvalCaseInput(
                question_id="Q02",
                difficulty="hard",
                question="Return rate by category",
                expected_sql="SELECT category_id FROM returns;",
                generated_sql="SELECT * FROM wrong_table;",
                passed=False,
                latency_ms=280.0,
                total_tokens=310,
                error_category="result_mismatch",
                error_detail="No such table: wrong_table",
            ),
        ],
        db_path=db_file,
    )

    runs = list_eval_runs(db_path=db_file)
    assert len(runs) == 1
    assert runs[0].run_id == run_id
    assert runs[0].accuracy_pct == 50.0
    assert runs[0].avg_latency_ms == 200.0
    assert runs[0].total_tokens == 460
    assert runs[0].failed_count == 1

    cases = get_eval_run_cases(run_id, db_path=db_file)
    assert len(cases) == 2
    assert cases[1].error_category == "result_mismatch"


def test_evaluation_page_empty_and_populated_in_apptest(tmp_path: Path) -> None:
    empty_db = tmp_path / "empty_eval.db"
    empty_script = tmp_path / "run_empty_eval.py"
    empty_script.write_text(
        "from pathlib import Path\nimport sys\n"
        f"root = Path(r'{PROJECT_ROOT}')\n"
        "if str(root) not in sys.path: sys.path.insert(0, str(root))\n"
        "from src.ui.pages.evaluation import render_evaluation_page\n"
        f"render_evaluation_page(theme_mode='dark', state_db_path=Path(r'{empty_db}'))\n",
        encoding="utf-8",
    )

    at_empty = AppTest.from_file(str(empty_script), default_timeout=15)
    at_empty.run()
    assert not at_empty.exception
    assert "No evaluation runs recorded yet" in "\n".join(m.value for m in at_empty.markdown)

    pop_db = tmp_path / "pop_eval.db"
    record_eval_run(
        provider="ollama",
        model="qwen2.5-coder:7b",
        cases=[
            EvalCaseInput(
                question_id="Q01",
                difficulty="easy",
                question="Total orders?",
                expected_sql="SELECT COUNT(*) FROM orders;",
                generated_sql="SELECT COUNT(*) FROM orders;",
                passed=True,
                latency_ms=95.0,
                total_tokens=110,
            ),
            EvalCaseInput(
                question_id="Q02",
                difficulty="medium",
                question="Top coupon?",
                expected_sql="SELECT code FROM coupons LIMIT 1;",
                generated_sql="SELECT code FROM orders LIMIT 1;",
                passed=False,
                latency_ms=210.0,
                total_tokens=220,
                error_category="result_mismatch",
                error_detail="Column code does not exist on orders",
            ),
        ],
        db_path=pop_db,
    )

    pop_script = tmp_path / "run_pop_eval.py"
    pop_script.write_text(
        "from pathlib import Path\nimport sys\n"
        f"root = Path(r'{PROJECT_ROOT}')\n"
        "if str(root) not in sys.path: sys.path.insert(0, str(root))\n"
        "from src.ui.pages.evaluation import render_evaluation_page\n"
        f"render_evaluation_page(theme_mode='light', state_db_path=Path(r'{pop_db}'))\n",
        encoding="utf-8",
    )

    at_pop = AppTest.from_file(str(pop_script), default_timeout=15)
    at_pop.run()
    assert not at_pop.exception
    html = "\n".join(m.value for m in at_pop.markdown)
    assert "50.0%" in html
    assert "152 ms" in html or "153 ms" in html
    assert "330" in html
