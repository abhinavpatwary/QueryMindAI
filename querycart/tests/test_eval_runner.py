"""Tests for Module 7: 50-question benchmark SQL validity and result-equivalence runner."""

from collections import Counter
import json
from pathlib import Path
from typing import Optional, Sequence

import pandas as pd
import pytest

from src.config import Settings
from src.db.connection import ensure_database_ready
from src.db.executor import execute_safe_sql
from src.eval.eval_store import get_eval_run_cases, list_eval_runs
from src.eval.runner import (
    dataframes_equivalent,
    load_eval_questions,
    run_evaluation_suite,
)
from src.llm.base import BaseLLMProvider, LLMMessage, LLMResponse

PROJECT_ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def seeded_db() -> Path:
    return ensure_database_ready(
        Settings(_env_file=None, database_path=str(PROJECT_ROOT / "data" / "querycart.db"))
    )


class ScriptedEvalProvider(BaseLLMProvider):
    provider_name = "mock"
    model = "mock-eval-v1"

    def __init__(self, responses: Sequence[str]) -> None:
        self._responses = list(responses)

    def generate(
        self,
        prompt: str,
        system_instruction: Optional[str] = None,
        temperature: float = 0.0,
        messages: Optional[Sequence[LLMMessage]] = None,
    ) -> LLMResponse:
        text = self._responses.pop(0) if self._responses else ""
        return LLMResponse(
            text=text,
            provider="mock",
            model="mock-eval-v1",
            prompt_tokens=30,
            completion_tokens=15,
            total_tokens=45,
            latency_ms=10.0,
        )


def test_50_eval_questions_exist_balanced_and_reference_sql_execute_cleanly(seeded_db: Path) -> None:
    questions = load_eval_questions()
    assert len(questions) == 50

    ids = [q.id for q in questions]
    assert len(set(ids)) == 50

    counts = Counter(q.difficulty for q in questions)
    assert counts["easy"] == 15
    assert counts["medium"] == 20
    assert counts["hard"] == 15

    # Validate every single reference query against the real SQLite database
    for q in questions:
        res = execute_safe_sql(q.expected_sql, db_path=seeded_db)
        assert not res.df.empty, f"Reference SQL for {q.id} returned 0 rows: {q.expected_sql}"


def test_dataframes_equivalent_handles_aliases_order_and_mismatches() -> None:
    exp = pd.DataFrame({"category": ["Electronics", "Books"], "revenue": [100.004, 50.0]})
    act_diff_alias = pd.DataFrame({"rev": [50.0, 100.00], "cat_name": ["books", "electronics"]})

    ok_unordered, reason = dataframes_equivalent(exp, act_diff_alias, order_sensitive=False)
    assert ok_unordered, reason

    ok_ordered, _ = dataframes_equivalent(exp, act_diff_alias, order_sensitive=True)
    assert not ok_ordered

    wrong_vals = pd.DataFrame({"category": ["Electronics", "Books"], "revenue": [999.0, 50.0]})
    ok_wrong, _ = dataframes_equivalent(exp, wrong_vals, order_sensitive=False)
    assert not ok_wrong


def test_run_evaluation_suite_records_real_metrics_and_failures(
    seeded_db: Path,
    tmp_path: Path,
) -> None:
    questions = load_eval_questions()[:2]  # Q01 (total customers), Q02 (category count)
    state_db = tmp_path / "eval_state.db"

    # Q01 returns exact matching count with different column alias; Q02 returns wrong count
    provider = ScriptedEvalProvider([
        json.dumps({"sql": "SELECT COUNT(*) AS cnt FROM customers;", "explanation": "Counts customers."}),
        "There are 1000 customers.",
        json.dumps({"sql": "SELECT 999 AS wrong_count;", "explanation": "Incorrect literal."}),
        "Returned 999 instead of 8.",
    ])

    run_id, cases = run_evaluation_suite(
        questions=questions,
        provider=provider,
        db_path=seeded_db,
        state_db_path=state_db,
        settings=Settings(_env_file=None, max_sql_retries=0),
    )

    assert len(cases) == 2
    assert cases[0].passed is True
    assert cases[1].passed is False
    assert cases[1].error_category in {"result_mismatch", "pipeline_error"}

    runs = list_eval_runs(db_path=state_db)
    assert len(runs) == 1
    assert runs[0].run_id == run_id
    assert runs[0].accuracy_pct == 50.0
    assert runs[0].total_tokens > 0

    stored_cases = get_eval_run_cases(run_id, db_path=state_db)
    assert len(stored_cases) == 2
