"""Persistent SQLite store for real evaluation runs, accuracy, latency, tokens, and failures."""

from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import List, Optional, Sequence

from src.config import get_settings


@dataclass(frozen=True)
class EvalCaseInput:
    """Single evaluated question result recorded into SQLite."""

    question_id: str
    difficulty: str  # "easy" | "medium" | "hard"
    question: str
    expected_sql: str
    generated_sql: str
    passed: bool
    latency_ms: float
    total_tokens: int
    error_category: str = ""  # "" when passed, else e.g. "result_mismatch", "syntax_error"
    error_detail: str = ""


@dataclass(frozen=True)
class EvalRunSummary:
    """Aggregate summary of one evaluation run."""

    run_id: int
    provider: str
    model: str
    total_questions: int
    passed_count: int
    failed_count: int
    accuracy_pct: float
    avg_latency_ms: float
    total_tokens: int
    created_at: str


@dataclass(frozen=True)
class EvalCaseRecord:
    """Stored evaluation case row."""

    id: int
    run_id: int
    question_id: str
    difficulty: str
    question: str
    expected_sql: str
    generated_sql: str
    passed: bool
    latency_ms: float
    total_tokens: int
    error_category: str
    error_detail: str


def _resolve_db(db_path: Optional[Path] = None) -> Path:
    path = db_path or get_settings().resolved_app_state_db_path
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _connect(db_path: Optional[Path] = None) -> sqlite3.Connection:
    conn = sqlite3.connect(str(_resolve_db(db_path)), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS eval_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            provider TEXT NOT NULL,
            model TEXT NOT NULL,
            total_questions INTEGER NOT NULL,
            passed_count INTEGER NOT NULL,
            failed_count INTEGER NOT NULL,
            accuracy_pct REAL NOT NULL,
            avg_latency_ms REAL NOT NULL,
            total_tokens INTEGER NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS eval_case_results (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            run_id INTEGER NOT NULL,
            question_id TEXT NOT NULL,
            difficulty TEXT NOT NULL,
            question TEXT NOT NULL,
            expected_sql TEXT NOT NULL,
            generated_sql TEXT NOT NULL,
            passed INTEGER NOT NULL,
            latency_ms REAL NOT NULL,
            total_tokens INTEGER NOT NULL,
            error_category TEXT NOT NULL DEFAULT '',
            error_detail TEXT NOT NULL DEFAULT '',
            FOREIGN KEY (run_id) REFERENCES eval_runs(id) ON DELETE CASCADE
        )
        """
    )
    conn.commit()
    return conn


def record_eval_run(
    provider: str,
    model: str,
    cases: Sequence[EvalCaseInput],
    db_path: Optional[Path] = None,
) -> int:
    """Persist a completed evaluation run and all case-level outcomes."""
    total = len(cases)
    passed = sum(1 for c in cases if c.passed)
    failed = total - passed
    accuracy = (passed / total * 100.0) if total > 0 else 0.0
    avg_latency = (sum(c.latency_ms for c in cases) / total) if total > 0 else 0.0
    total_tokens = sum(c.total_tokens for c in cases)
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    with _connect(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO eval_runs (
                provider, model, total_questions, passed_count, failed_count,
                accuracy_pct, avg_latency_ms, total_tokens, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                provider,
                model,
                total,
                passed,
                failed,
                round(accuracy, 2),
                round(avg_latency, 2),
                total_tokens,
                now_iso,
            ),
        )
        run_id = int(cur.lastrowid)
        conn.executemany(
            """
            INSERT INTO eval_case_results (
                run_id, question_id, difficulty, question, expected_sql,
                generated_sql, passed, latency_ms, total_tokens,
                error_category, error_detail
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    run_id,
                    c.question_id,
                    c.difficulty,
                    c.question,
                    c.expected_sql,
                    c.generated_sql,
                    1 if c.passed else 0,
                    c.latency_ms,
                    c.total_tokens,
                    c.error_category,
                    c.error_detail,
                )
                for c in cases
            ],
        )
        conn.commit()
        return run_id


def list_eval_runs(db_path: Optional[Path] = None) -> List[EvalRunSummary]:
    """Return all recorded evaluation runs newest-first."""
    with _connect(db_path) as conn:
        rows = conn.execute("SELECT * FROM eval_runs ORDER BY id DESC").fetchall()
    return [
        EvalRunSummary(
            run_id=int(r["id"]),
            provider=str(r["provider"]),
            model=str(r["model"]),
            total_questions=int(r["total_questions"]),
            passed_count=int(r["passed_count"]),
            failed_count=int(r["failed_count"]),
            accuracy_pct=float(r["accuracy_pct"]),
            avg_latency_ms=float(r["avg_latency_ms"]),
            total_tokens=int(r["total_tokens"]),
            created_at=str(r["created_at"]),
        )
        for r in rows
    ]


def get_eval_run_cases(
    run_id: int,
    db_path: Optional[Path] = None,
) -> List[EvalCaseRecord]:
    """Fetch all case-level outcomes for a given evaluation run."""
    with _connect(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM eval_case_results WHERE run_id = ? ORDER BY id ASC",
            (run_id,),
        ).fetchall()
    return [
        EvalCaseRecord(
            id=int(r["id"]),
            run_id=int(r["run_id"]),
            question_id=str(r["question_id"]),
            difficulty=str(r["difficulty"]),
            question=str(r["question"]),
            expected_sql=str(r["expected_sql"]),
            generated_sql=str(r["generated_sql"]),
            passed=bool(r["passed"]),
            latency_ms=float(r["latency_ms"]),
            total_tokens=int(r["total_tokens"]),
            error_category=str(r["error_category"]),
            error_detail=str(r["error_detail"]),
        )
        for r in rows
    ]
