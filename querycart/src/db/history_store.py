"""Persistent SQLite store for query history, saved favorites, and user feedback."""

from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import List, Optional

from src.config import get_settings


@dataclass
class HistoryEntry:
    """Single persisted query execution record."""

    id: int
    question: str
    sql_query: str
    insight: str
    explanation: str
    row_count: int
    latency_ms: float
    provider: str
    model: str
    is_favorite: bool
    feedback: Optional[str]
    status: str
    created_at: str


def _resolve_state_db(db_path: Optional[Path] = None) -> Path:
    path = db_path or get_settings().resolved_app_state_db_path
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _connect(db_path: Optional[Path] = None) -> sqlite3.Connection:
    path = _resolve_state_db(db_path)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS query_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            question TEXT NOT NULL,
            sql_query TEXT NOT NULL,
            insight TEXT NOT NULL DEFAULT '',
            explanation TEXT NOT NULL DEFAULT '',
            row_count INTEGER NOT NULL DEFAULT 0,
            latency_ms REAL NOT NULL DEFAULT 0.0,
            provider TEXT NOT NULL DEFAULT '',
            model TEXT NOT NULL DEFAULT '',
            is_favorite INTEGER NOT NULL DEFAULT 0,
            feedback TEXT DEFAULT NULL,
            status TEXT NOT NULL DEFAULT 'success',
            created_at TEXT NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def _row_to_entry(row: sqlite3.Row) -> HistoryEntry:
    return HistoryEntry(
        id=int(row["id"]),
        question=str(row["question"]),
        sql_query=str(row["sql_query"]),
        insight=str(row["insight"]),
        explanation=str(row["explanation"]),
        row_count=int(row["row_count"]),
        latency_ms=float(row["latency_ms"]),
        provider=str(row["provider"]),
        model=str(row["model"]),
        is_favorite=bool(row["is_favorite"]),
        feedback=row["feedback"],
        status=str(row["status"]),
        created_at=str(row["created_at"]),
    )


def record_query(
    question: str,
    sql_query: str,
    insight: str = "",
    explanation: str = "",
    row_count: int = 0,
    latency_ms: float = 0.0,
    provider: str = "",
    model: str = "",
    is_favorite: bool = False,
    feedback: Optional[str] = None,
    status: str = "success",
    db_path: Optional[Path] = None,
) -> int:
    """Insert a query run into query_history and return its ID."""
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    with _connect(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO query_history (
                question, sql_query, insight, explanation, row_count,
                latency_ms, provider, model, is_favorite, feedback, status, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                question,
                sql_query,
                insight,
                explanation,
                row_count,
                latency_ms,
                provider,
                model,
                1 if is_favorite else 0,
                feedback,
                status,
                now_iso,
            ),
        )
        conn.commit()
        return int(cur.lastrowid)


def list_history(
    search: str = "",
    favorites_only: bool = False,
    limit: int = 100,
    db_path: Optional[Path] = None,
) -> List[HistoryEntry]:
    """Fetch persisted query history newest-first with optional search and favorites filter."""
    clauses: List[str] = []
    params: List[object] = []

    if favorites_only:
        clauses.append("is_favorite = 1")
    if search.strip():
        like = f"%{search.strip()}%"
        clauses.append("(question LIKE ? OR sql_query LIKE ? OR insight LIKE ?)")
        params.extend([like, like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"SELECT * FROM query_history {where_sql} ORDER BY id DESC LIMIT ?"
    params.append(limit)

    with _connect(db_path) as conn:
        rows = conn.execute(sql, params).fetchall()
    return [_row_to_entry(r) for r in rows]


def toggle_favorite(entry_id: int, db_path: Optional[Path] = None) -> bool:
    """Toggle is_favorite for an entry and return the new boolean value."""
    with _connect(db_path) as conn:
        row = conn.execute(
            "SELECT is_favorite FROM query_history WHERE id = ?",
            (entry_id,),
        ).fetchone()
        if row is None:
            return False
        next_val = 0 if row["is_favorite"] else 1
        conn.execute(
            "UPDATE query_history SET is_favorite = ? WHERE id = ?",
            (next_val, entry_id),
        )
        conn.commit()
        return bool(next_val)


def set_favorite(entry_id: int, is_favorite: bool, db_path: Optional[Path] = None) -> None:
    """Set explicit favorite state on a persisted query entry."""
    with _connect(db_path) as conn:
        conn.execute(
            "UPDATE query_history SET is_favorite = ? WHERE id = ?",
            (1 if is_favorite else 0, entry_id),
        )
        conn.commit()


def set_feedback(entry_id: int, feedback: Optional[str], db_path: Optional[Path] = None) -> None:
    """Persist thumbs up/down feedback ('up', 'down', or None)."""
    with _connect(db_path) as conn:
        conn.execute(
            "UPDATE query_history SET feedback = ? WHERE id = ?",
            (feedback, entry_id),
        )
        conn.commit()


def delete_history_entry(entry_id: int, db_path: Optional[Path] = None) -> None:
    """Remove a single entry from query_history."""
    with _connect(db_path) as conn:
        conn.execute("DELETE FROM query_history WHERE id = ?", (entry_id,))
        conn.commit()
