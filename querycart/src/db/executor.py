"""Read-only SQLite query executor with AST validation and hard wall-clock timeout."""

from dataclasses import dataclass
from pathlib import Path
import sqlite3
import time
from typing import Collection, Optional, Tuple

import pandas as pd

from src.config import get_settings
from src.db.connection import ensure_database_ready
from src.security.sql_validator import SQLValidationError, validate_and_sanitize_sql


class QueryExecutionError(RuntimeError):
    """Raised when a validated SQL query fails during SQLite execution."""


class QueryTimeoutError(QueryExecutionError):
    """Raised when a SQLite query exceeds the configured wall-clock timeout."""


@dataclass(frozen=True)
class ExecutionResult:
    """Result returned after safe read-only SQLite execution."""

    df: pd.DataFrame
    safe_sql: str
    row_count: int
    elapsed_ms: float
    tables_used: Tuple[str, ...]
    limit_applied: int


def execute_safe_sql(
    raw_sql: str,
    db_path: Optional[Path] = None,
    allowed_tables: Optional[Collection[str]] = None,
    max_rows: Optional[int] = None,
    timeout_seconds: Optional[float] = None,
) -> ExecutionResult:
    """Validate SQL via AST guard and execute in SQLite ?mode=ro with timeout."""
    settings = get_settings()
    resolved_max_rows = max_rows if max_rows is not None else settings.max_query_rows
    resolved_timeout = (
        timeout_seconds if timeout_seconds is not None else settings.query_timeout_seconds
    )

    validation = validate_and_sanitize_sql(
        raw_sql=raw_sql,
        allowed_tables=allowed_tables,
        max_rows=resolved_max_rows,
    )

    resolved_db = db_path or ensure_database_ready(settings)
    uri = f"file:{resolved_db.resolve()}?mode=ro"

    start = time.perf_counter()
    deadline = start + resolved_timeout
    timed_out = False

    def _progress_handler() -> int:
        nonlocal timed_out
        if time.perf_counter() > deadline:
            timed_out = True
            return 1
        return 0

    conn = sqlite3.connect(uri, uri=True, check_same_thread=False)
    try:
        conn.set_progress_handler(_progress_handler, 5000)
        cursor = conn.execute(validation.safe_sql)
        columns = [desc[0] for desc in (cursor.description or [])]
        rows = cursor.fetchall()
        df = pd.DataFrame(rows, columns=columns)
    except sqlite3.OperationalError as exc:
        if timed_out or "interrupted" in str(exc).lower():
            raise QueryTimeoutError(
                f"Query exceeded the {resolved_timeout:.1f}s execution timeout."
            ) from exc
        raise QueryExecutionError(f"SQLite execution error: {exc}") from exc
    except sqlite3.Error as exc:
        raise QueryExecutionError(f"SQLite execution error: {exc}") from exc
    finally:
        conn.set_progress_handler(None, 0)
        conn.close()

    elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
    return ExecutionResult(
        df=df,
        safe_sql=validation.safe_sql,
        row_count=len(df),
        elapsed_ms=elapsed_ms,
        tables_used=validation.referenced_tables,
        limit_applied=validation.limit_applied,
    )
