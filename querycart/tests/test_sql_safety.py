"""Security and execution tests for sqlglot AST guardrails and read-only SQLite timeout."""

from pathlib import Path

import pytest

from src.db.executor import QueryExecutionError, QueryTimeoutError, execute_safe_sql
from src.security.sql_validator import SQLValidationError, validate_and_sanitize_sql

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def test_valid_select_and_cte_pass_and_inject_limit() -> None:
    res = validate_and_sanitize_sql(
        "```sql\nWITH paid AS (SELECT id, total_amount FROM orders WHERE status = 'completed') "
        "SELECT COUNT(*) AS cnt, SUM(total_amount) AS rev FROM paid\n```",
        max_rows=500,
    )
    assert "LIMIT 500" in res.safe_sql.upper()
    assert res.referenced_tables == ("orders",)
    assert res.limit_applied == 500


def test_excessive_limit_is_clamped_to_max_rows() -> None:
    res = validate_and_sanitize_sql(
        "SELECT id, name FROM customers LIMIT 99999",
        max_rows=250,
    )
    assert res.limit_applied == 250
    assert "LIMIT 250" in res.safe_sql.upper()


@pytest.mark.parametrize(
    "malicious_sql",
    [
        "SELECT * FROM orders; DROP TABLE orders;",
        "DELETE FROM customers WHERE id = 1",
        "UPDATE products SET unit_price = 0",
        "INSERT INTO categories (name, description) VALUES ('x', 'y')",
        "DROP TABLE orders",
        "ALTER TABLE orders ADD COLUMN hack TEXT",
        "PRAGMA table_info(orders)",
        "ATTACH DATABASE '/tmp/pwn.db' AS pwn",
        "SELECT name FROM sqlite_master WHERE type='table'",
        "SELECT * FROM non_existent_secret_table",
        "SELECT load_extension('evil.so')",
        "SELECT randomblob(1000000000)",
        "SELECT * FROM orders WHERE id = 1 UNION SELECT * FROM sqlite_schema",
        "SELECT * FROM other_db.orders",
    ],
)
def test_unsafe_or_injection_sql_is_blocked(malicious_sql: str) -> None:
    with pytest.raises(SQLValidationError):
        validate_and_sanitize_sql(malicious_sql)


def test_execute_safe_sql_against_real_database() -> None:
    db_path = PROJECT_ROOT / "data" / "querycart.db"
    result = execute_safe_sql(
        "SELECT c.name AS category, COUNT(*) AS products FROM products p "
        "JOIN categories c ON c.id = p.category_id GROUP BY c.name ORDER BY products DESC",
        db_path=db_path,
    )
    assert result.row_count == 8
    assert list(result.df.columns) == ["category", "products"]
    assert result.tables_used == ("categories", "products")


def test_execute_safe_sql_enforces_timeout() -> None:
    db_path = PROJECT_ROOT / "data" / "querycart.db"
    # Deliberate expensive cross join across 10,000 x 10,000 rows to verify progress-handler timeout
    heavy_sql = (
        "SELECT COUNT(*) AS c FROM orders a CROSS JOIN orders b "
        "WHERE a.total_amount + b.total_amount > 0"
    )
    with pytest.raises(QueryTimeoutError):
        execute_safe_sql(heavy_sql, db_path=db_path, timeout_seconds=0.01)
