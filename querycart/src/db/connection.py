"""Database connection helpers and idempotent initialization."""

from pathlib import Path
import sqlite3
from typing import Optional

from sqlalchemy import Engine, create_engine, text

from src.config import Settings, get_settings
from src.db.seed import seed_database


def get_writable_engine(db_path: Optional[Path] = None) -> Engine:
    """Create a SQLAlchemy engine for seeding or app state."""
    path = db_path or get_settings().resolved_database_path
    return create_engine(f"sqlite:///{path}", future=True)


def get_readonly_engine(db_path: Optional[Path] = None) -> Engine:
    """Create a strictly read-only SQLite engine (?mode=ro) for analyst queries."""
    path = db_path or get_settings().resolved_database_path
    uri = f"file:{path.resolve()}?mode=ro"
    return create_engine(
        "sqlite://",
        creator=lambda: sqlite3.connect(uri, uri=True, check_same_thread=False),
        future=True,
    )


def ensure_database_ready(settings: Optional[Settings] = None) -> Path:
    """Ensure the 12-table QueryCart SQLite database exists and is seeded."""
    cfg = settings or get_settings()
    db_path = cfg.resolved_database_path
    seed_database(db_path=db_path)
    return db_path


def get_table_row_counts(db_path: Optional[Path] = None) -> dict[str, int]:
    """Return exact row counts for all tables in the database."""
    path = ensure_database_ready() if db_path is None else db_path
    engine = get_readonly_engine(path)
    counts: dict[str, int] = {}
    with engine.connect() as conn:
        tables = conn.execute(
            text("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        ).scalars().all()
        for table in tables:
            counts[table] = int(conn.execute(text(f'SELECT COUNT(*) FROM "{table}"')).scalar() or 0)
    return counts
