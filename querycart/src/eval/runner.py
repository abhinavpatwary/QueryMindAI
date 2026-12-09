"""50-question Text-to-SQL benchmark runner scoring execution result equivalence."""

import argparse
from collections import Counter
from dataclasses import dataclass
import json
from pathlib import Path
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import pandas as pd

from src.agent.pipeline import run_analyst_question
from src.config import PROJECT_ROOT, Settings, get_settings
from src.db.connection import ensure_database_ready
from src.db.executor import QueryExecutionError, execute_safe_sql
from src.eval.eval_store import EvalCaseInput, record_eval_run
from src.llm import BaseLLMProvider, LLMProviderError, get_llm_provider
from src.security.sql_validator import SQLValidationError

DEFAULT_QUESTIONS_PATH = PROJECT_ROOT / "eval" / "questions_50.json"


@dataclass(frozen=True)
class EvalQuestion:
    """Single benchmark prompt paired with reference SQL."""

    id: str
    difficulty: str
    question: str
    expected_sql: str
    order_sensitive: bool = False


def load_eval_questions(path: Optional[Path] = None) -> List[EvalQuestion]:
    """Load benchmark questions from JSON."""
    target = path or DEFAULT_QUESTIONS_PATH
    raw_items = json.loads(target.read_text(encoding="utf-8"))
    return [
        EvalQuestion(
            id=str(item["id"]),
            difficulty=str(item["difficulty"]).lower(),
            question=str(item["question"]),
            expected_sql=str(item["expected_sql"]),
            order_sensitive=bool(item.get("order_sensitive", False)),
        )
        for item in raw_items
    ]


def _normalize_scalar(value: object) -> object:
    if pd.isna(value):
        return ("null", "")
    if isinstance(value, bool):
        return ("bool", value)
    if isinstance(value, (int, float)):
        return ("num", round(float(value), 2))
    # Attempt numeric coercion for numeric-like strings
    text = str(value).strip()
    try:
        num = float(text)
        return ("num", round(num, 2))
    except ValueError:
        return ("str", text.lower())


def _normalized_columns(df: pd.DataFrame) -> List[Tuple[object, ...]]:
    return [
        tuple(_normalize_scalar(v) for v in df.iloc[:, idx].tolist())
        for idx in range(df.shape[1])
    ]


def _align_column_order(
    exp_df: pd.DataFrame,
    act_df: pd.DataFrame,
) -> Optional[List[int]]:
    """Find a column permutation mapping act_df columns onto exp_df columns."""
    exp_cols = [sorted(_normalize_scalar(v) for v in exp_df.iloc[:, i].tolist()) for i in range(exp_df.shape[1])]
    act_cols = [sorted(_normalize_scalar(v) for v in act_df.iloc[:, i].tolist()) for i in range(act_df.shape[1])]

    used: set[int] = set()
    mapping: List[int] = []
    for e_sig in exp_cols:
        found = None
        for idx, a_sig in enumerate(act_cols):
            if idx not in used and a_sig == e_sig:
                found = idx
                break
        if found is None:
            return None
        used.add(found)
        mapping.append(found)
    return mapping


def dataframes_equivalent(
    expected_df: pd.DataFrame,
    actual_df: pd.DataFrame,
    order_sensitive: bool = False,
) -> Tuple[bool, str]:
    """Verify whether two query result DataFrames contain equivalent values."""
    if expected_df.shape[0] != actual_df.shape[0]:
        return (
            False,
            f"Row count mismatch: expected {expected_df.shape[0]}, got {actual_df.shape[0]}.",
        )
    if expected_df.shape[1] != actual_df.shape[1]:
        return (
            False,
            f"Column count mismatch: expected {expected_df.shape[1]}, got {actual_df.shape[1]}.",
        )
    if expected_df.empty and actual_df.empty:
        return True, ""

    col_mapping = _align_column_order(expected_df, actual_df)
    if col_mapping is None:
        return False, "Column values do not match expected result distribution."

    aligned_act = actual_df.iloc[:, col_mapping]

    exp_rows = [
        tuple(_normalize_scalar(v) for v in row)
        for row in expected_df.itertuples(index=False, name=None)
    ]
    act_rows = [
        tuple(_normalize_scalar(v) for v in row)
        for row in aligned_act.itertuples(index=False, name=None)
    ]

    if order_sensitive:
        if exp_rows == act_rows:
            return True, ""
        return False, "Row ordering or row tuple values differ from expected result."

    if Counter(exp_rows) == Counter(act_rows):
        return True, ""
    return False, "Row multisets differ from expected query result."


def run_evaluation_suite(
    questions: Optional[Sequence[EvalQuestion]] = None,
    provider: Optional[BaseLLMProvider] = None,
    db_path: Optional[Path] = None,
    state_db_path: Optional[Path] = None,
    settings: Optional[Settings] = None,
    limit: Optional[int] = None,
    difficulty: Optional[str] = None,
    on_progress: Optional[Callable[[int, int, str], None]] = None,
) -> Tuple[int, List[EvalCaseInput]]:
    """Run benchmark questions through the pipeline, compare real results, and persist run."""
    cfg = settings or get_settings()
    resolved_db = db_path or ensure_database_ready(cfg)
    llm = provider or get_llm_provider(cfg)

    all_qs = list(questions) if questions is not None else load_eval_questions()
    if difficulty and difficulty.lower() in {"easy", "medium", "hard"}:
        all_qs = [q for q in all_qs if q.difficulty == difficulty.lower()]
    if limit is not None and limit > 0:
        all_qs = all_qs[:limit]

    provider_name = getattr(llm, "provider_name", cfg.llm_provider)
    model_name = (
        getattr(llm, "model", None)
        or (
            cfg.gemini_model
            if provider_name == "gemini"
            else cfg.openai_model
            if provider_name == "openai"
            else cfg.ollama_model
        )
    )

    outcomes: List[EvalCaseInput] = []
    total = len(all_qs)

    for idx, q in enumerate(all_qs, start=1):
        if on_progress:
            on_progress(idx, total, q.id)

        # Ground truth from real SQLite DB
        try:
            expected_res = execute_safe_sql(
                raw_sql=q.expected_sql,
                db_path=resolved_db,
                max_rows=cfg.max_query_rows,
                timeout_seconds=cfg.query_timeout_seconds,
            )
        except (SQLValidationError, QueryExecutionError) as exc:
            outcomes.append(
                EvalCaseInput(
                    question_id=q.id,
                    difficulty=q.difficulty,
                    question=q.question,
                    expected_sql=q.expected_sql,
                    generated_sql="",
                    passed=False,
                    latency_ms=0.0,
                    total_tokens=0,
                    error_category="reference_sql_error",
                    error_detail=str(exc),
                )
            )
            continue

        ask_res = run_analyst_question(
            question=q.question,
            history=[],
            theme_mode="dark",
            provider=llm,
            db_path=resolved_db,
            settings=cfg,
            use_cache=False,
            enforce_rate_limit=False,
        )

        if ask_res.status != "success" or ask_res.payload is None:
            err_cat = "clarification_triggered" if ask_res.status == "clarify" else "pipeline_error"
            detail = ask_res.technical_details or ask_res.error_message or ask_res.clarification_prompt
            outcomes.append(
                EvalCaseInput(
                    question_id=q.id,
                    difficulty=q.difficulty,
                    question=q.question,
                    expected_sql=q.expected_sql,
                    generated_sql="",
                    passed=False,
                    latency_ms=0.0,
                    total_tokens=0,
                    error_category=err_cat,
                    error_detail=detail,
                )
            )
            continue

        payload = ask_res.payload
        matched, mismatch_reason = dataframes_equivalent(
            expected_df=expected_res.df,
            actual_df=payload.df,
            order_sensitive=q.order_sensitive,
        )
        outcomes.append(
            EvalCaseInput(
                question_id=q.id,
                difficulty=q.difficulty,
                question=q.question,
                expected_sql=q.expected_sql,
                generated_sql=payload.sql,
                passed=matched,
                latency_ms=float(payload.latency_ms or 0.0),
                total_tokens=int(payload.total_tokens or 0),
                error_category="" if matched else "result_mismatch",
                error_detail=mismatch_reason,
            )
        )

    run_id = record_eval_run(
        provider=str(provider_name),
        model=str(model_name),
        cases=outcomes,
        db_path=state_db_path,
    )
    return run_id, outcomes


def main() -> None:
    parser = argparse.ArgumentParser(description="Run QueryCart 50-question evaluation benchmark.")
    parser.add_argument("--limit", type=int, default=50, help="Number of benchmark questions to run.")
    parser.add_argument(
        "--difficulty",
        type=str,
        default="all",
        choices=["all", "easy", "medium", "hard"],
        help="Optional difficulty filter.",
    )
    args = parser.parse_args()

    try:
        run_id, cases = run_evaluation_suite(limit=args.limit, difficulty=args.difficulty)
    except LLMProviderError as exc:
        raise SystemExit(f"Evaluation failed: {exc}") from exc

    passed = sum(1 for c in cases if c.passed)
    total = len(cases)
    acc = (passed / total * 100.0) if total else 0.0
    avg_ms = (sum(c.latency_ms for c in cases) / total) if total else 0.0
    print(
        f"Eval Run #{run_id} complete: {passed}/{total} passed ({acc:.1f}% accuracy), "
        f"avg latency {avg_ms:.0f} ms."
    )


if __name__ == "__main__":
    main()
