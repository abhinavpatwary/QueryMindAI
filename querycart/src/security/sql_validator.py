"""Strict sqlglot AST validator enforcing single read-only SELECT, table allow-list, and row limits."""

from dataclasses import dataclass
import re
from typing import Collection, Optional, Set, Tuple

import sqlglot
from sqlglot import exp

from src.db.models import CORE_TABLES


class SQLValidationError(ValueError):
    """Raised when generated or edited SQL violates read-only safety rules."""


@dataclass(frozen=True)
class ValidationResult:
    """Validated and sanitized SQL output ready for read-only execution."""

    safe_sql: str
    referenced_tables: Tuple[str, ...]
    limit_applied: int


FORBIDDEN_NODE_TYPES = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Drop,
    exp.Create,
    exp.Alter,
    exp.Command,
    exp.Pragma,
    exp.Into,
    exp.Merge,
    exp.TruncateTable,
)

FORBIDDEN_FUNCTIONS: Set[str] = {
    "load_extension",
    "randomblob",
    "zeroblob",
    "fts3_tokenizer",
    "readfile",
    "writefile",
    "edit",
}

FORBIDDEN_SYSTEM_TABLES: Set[str] = {
    "sqlite_master",
    "sqlite_schema",
    "sqlite_temp_master",
    "sqlite_temp_schema",
    "sqlite_stat1",
    "sqlite_stat4",
}

CODE_FENCE_RE = re.compile(r"```(?:sql)?\s*(.*?)```", re.IGNORECASE | re.DOTALL)


def extract_sql_text(raw_text: str) -> str:
    """Extract clean SQL text from markdown fences if present."""
    cleaned = raw_text.strip()
    match = CODE_FENCE_RE.search(cleaned)
    if match:
        cleaned = match.group(1).strip()
    return cleaned


def validate_and_sanitize_sql(
    raw_sql: str,
    allowed_tables: Optional[Collection[str]] = None,
    max_rows: int = 500,
) -> ValidationResult:
    """Parse SQL with sqlglot and enforce single SELECT, allow-list, and row cap."""
    sql_text = extract_sql_text(raw_sql)
    if not sql_text:
        raise SQLValidationError("SQL query is empty.")

    # Reject SQLite PRAGMA/ATTACH keywords upfront in case parser wraps them as Command.
    if re.search(r"\b(ATTACH|DETACH|VACUUM|REINDEX|PRAGMA)\b", sql_text, re.IGNORECASE):
        raise SQLValidationError("Administrative SQLite commands are not permitted.")

    try:
        statements = [
            stmt
            for stmt in sqlglot.parse(sql_text, read="sqlite")
            if stmt is not None
        ]
    except sqlglot.errors.ParseError as exc:
        raise SQLValidationError(f"SQL syntax error: {exc}") from exc

    if len(statements) != 1:
        raise SQLValidationError(
            "Exactly one SQL statement is allowed; multiple or stacked statements are blocked."
        )

    stmt = statements[0]
    if not isinstance(stmt, (exp.Select, exp.Union)):
        raise SQLValidationError(
            f"Only read-only SELECT queries are allowed (got {type(stmt).__name__})."
        )

    # Walk entire AST to catch nested writes, commands, or dangerous functions.
    cte_names: Set[str] = set()
    for cte in stmt.find_all(exp.CTE):
        alias = cte.alias_or_name
        if alias:
            cte_names.add(alias.lower())

    for node in stmt.walk():
        if isinstance(node, FORBIDDEN_NODE_TYPES):
            raise SQLValidationError(
                f"Forbidden SQL operation detected: {type(node).__name__}."
            )
        if isinstance(node, exp.Anonymous):
            fn_name = (node.name or "").lower()
            if fn_name in FORBIDDEN_FUNCTIONS:
                raise SQLValidationError(f"Forbidden SQL function: {fn_name}.")
        if isinstance(node, exp.Func):
            fn_name = node.sql_name().lower()
            if fn_name in FORBIDDEN_FUNCTIONS:
                raise SQLValidationError(f"Forbidden SQL function: {fn_name}.")

    # Verify table allow-list against every real table reference (ignoring CTE aliases).
    allowed_set: Set[str] = {
        t.lower() for t in (allowed_tables if allowed_tables is not None else CORE_TABLES)
    }
    referenced: Set[str] = set()
    for tbl in stmt.find_all(exp.Table):
        if tbl.db:
            raise SQLValidationError(
                f"Cross-database table reference '{tbl.db}.{tbl.name}' is not allowed."
            )
        tbl_name = (tbl.name or "").strip().lower()
        if not tbl_name:
            continue
        if tbl_name in cte_names:
            continue
        if tbl_name in FORBIDDEN_SYSTEM_TABLES:
            raise SQLValidationError(
                f"Access to internal SQLite table '{tbl_name}' is not permitted."
            )
        if tbl_name not in allowed_set:
            raise SQLValidationError(
                f"Table '{tbl_name}' is not in the allowed schema tables."
            )
        referenced.add(tbl_name)

    # Enforce row limit on the top-level query.
    effective_limit = max_rows
    existing_limit = stmt.args.get("limit")
    if existing_limit is not None and isinstance(existing_limit.expression, exp.Literal):
        try:
            requested = int(existing_limit.expression.this)
            if 1 <= requested <= max_rows:
                effective_limit = requested
            else:
                stmt.set("limit", exp.Limit(expression=exp.Literal.number(max_rows)))
        except ValueError:
            stmt.set("limit", exp.Limit(expression=exp.Literal.number(max_rows)))
    else:
        stmt.set("limit", exp.Limit(expression=exp.Literal.number(max_rows)))

    safe_sql = stmt.sql(dialect="sqlite")
    return ValidationResult(
        safe_sql=safe_sql,
        referenced_tables=tuple(sorted(referenced)),
        limit_applied=effective_limit,
    )
