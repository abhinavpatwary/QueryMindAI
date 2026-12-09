"""Isolated SQLite sandbox for user-uploaded CSV analytics without touching core retail DB."""

from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
import re
import sqlite3
from typing import Dict, List, Optional, Tuple
from uuid import uuid4

import pandas as pd

MAX_CSV_BYTES = 25 * 1024 * 1024  # 25 MB limit
MAX_CSV_ROWS = 100_000


class CSVSandboxError(ValueError):
    """Raised when an uploaded CSV cannot be safely parsed or loaded."""


@dataclass(frozen=True)
class UploadedCSVSession:
    """Metadata for an isolated CSV-backed SQLite database."""

    session_id: str
    original_filename: str
    table_name: str
    db_path: Path
    row_count: int
    columns: Tuple[str, ...]
    numeric_columns: Tuple[str, ...]
    categorical_columns: Tuple[str, ...]
    sample_questions: Tuple[str, ...]


def sanitize_identifier(raw: str, fallback: str = "col") -> str:
    """Normalize arbitrary filenames/headers into safe snake_case SQLite identifiers."""
    stem = Path(raw).stem if "." in raw and fallback == "uploaded_data" else raw
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "_", stem).strip("_").lower()
    if not cleaned:
        cleaned = fallback
    if cleaned[0].isdigit():
        cleaned = f"t_{cleaned}"
    return cleaned[:48]


def _dedupe_columns(raw_cols: List[object]) -> List[str]:
    seen: Dict[str, int] = {}
    result: List[str] = []
    for idx, col in enumerate(raw_cols, start=1):
        base = sanitize_identifier(str(col), fallback=f"col_{idx}")
        count = seen.get(base, 0)
        seen[base] = count + 1
        result.append(base if count == 0 else f"{base}_{count}")
    return result


def _build_dynamic_samples(
    table_name: str,
    numeric_cols: Tuple[str, ...],
    cat_cols: Tuple[str, ...],
) -> Tuple[str, ...]:
    """Generate starter questions grounded in the uploaded CSV's actual column names."""
    samples: List[str] = [f"How many total rows are in {table_name}?"]
    if cat_cols and numeric_cols:
        samples.append(f"Show total {numeric_cols[0]} grouped by {cat_cols[0]}.")
        samples.append(f"Which top 10 {cat_cols[0]} values have the highest {numeric_cols[0]}?")
    elif numeric_cols:
        samples.append(f"What are the min, average, and max values of {numeric_cols[0]}?")
    elif cat_cols:
        samples.append(f"Show row counts grouped by {cat_cols[0]}.")
    return tuple(samples[:4])


def ingest_csv_to_sandbox(
    csv_bytes: bytes,
    filename: str,
    sandbox_dir: Optional[Path] = None,
) -> UploadedCSVSession:
    """Parse uploaded CSV bytes and write into a dedicated isolated SQLite database."""
    if not csv_bytes:
        raise CSVSandboxError("The uploaded CSV file is empty.")
    if len(csv_bytes) > MAX_CSV_BYTES:
        raise CSVSandboxError("CSV file exceeds the 25 MB safety limit.")

    df: Optional[pd.DataFrame] = None
    for encoding in ("utf-8", "utf-8-sig", "latin-1"):
        try:
            df = pd.read_csv(BytesIO(csv_bytes), encoding=encoding, nrows=MAX_CSV_ROWS)
            break
        except UnicodeDecodeError:
            continue
        except Exception as exc:
            raise CSVSandboxError(f"Could not parse CSV file: {exc}") from exc

    if df is None:
        raise CSVSandboxError("Unsupported CSV text encoding. Please upload UTF-8 CSV.")
    if df.empty or len(df.columns) == 0:
        raise CSVSandboxError("The CSV file has no data rows or columns.")

    df = df.copy()
    df.columns = _dedupe_columns(list(df.columns))

    table_name = sanitize_identifier(filename or "uploaded_csv", fallback="uploaded_data")
    if table_name.startswith("sqlite_"):
        table_name = f"csv_{table_name}"

    session_id = uuid4().hex[:10]
    target_dir = sandbox_dir or (Path(__file__).resolve().parents[2] / "data" / "uploads")
    target_dir.mkdir(parents=True, exist_ok=True)
    db_path = target_dir / f"csv_{session_id}.db"

    conn = sqlite3.connect(str(db_path))
    try:
        df.to_sql(table_name, conn, if_exists="replace", index=False)
        conn.commit()
    finally:
        conn.close()

    numeric_cols = tuple(
        c for c in df.columns if pd.api.types.is_numeric_dtype(df[c])
    )
    cat_cols = tuple(c for c in df.columns if c not in numeric_cols)
    samples = _build_dynamic_samples(table_name, numeric_cols, cat_cols)

    return UploadedCSVSession(
        session_id=session_id,
        original_filename=filename,
        table_name=table_name,
        db_path=db_path,
        row_count=int(len(df)),
        columns=tuple(str(c) for c in df.columns),
        numeric_columns=numeric_cols,
        categorical_columns=cat_cols,
        sample_questions=samples,
    )
