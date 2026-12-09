"""Tests for the 12-table SQLite schema, fixed-seed Faker generation, and read-only access."""

from pathlib import Path

import pytest
from sqlalchemy import text

from src.db.connection import get_readonly_engine, get_table_row_counts
from src.db.models import CORE_TABLES
from src.db.schema_info import inspect_database_schema
from src.db.seed import seed_database


@pytest.fixture(scope="module")
def full_seeded_db(tmp_path_factory: pytest.TempPathFactory) -> Path:
    db_file = tmp_path_factory.mktemp("qc_db") / "test_querycart.db"
    seed_database(db_path=db_file, seed=42)
    return db_file


def test_seed_creates_all_12_tables_with_expected_volumes(full_seeded_db: Path) -> None:
    counts = get_table_row_counts(full_seeded_db)
    for table in CORE_TABLES:
        assert table in counts, f"Missing table: {table}"
        assert counts[table] > 0, f"Empty table: {table}"

    assert counts["customers"] == 1000
    assert counts["products"] == 200
    assert counts["inventory"] == 200
    assert counts["orders"] == 10000
    assert counts["order_items"] >= 10000
    assert counts["payments"] == 10000


def test_seed_is_deterministic_with_fixed_seed(tmp_path: Path) -> None:
    db_a = tmp_path / "a.db"
    db_b = tmp_path / "b.db"
    seed_database(db_path=db_a, seed=42, num_customers=100, num_products=40, num_orders=400)
    seed_database(db_path=db_b, seed=42, num_customers=100, num_products=40, num_orders=400)

    eng_a = get_readonly_engine(db_a)
    eng_b = get_readonly_engine(db_b)
    with eng_a.connect() as ca, eng_b.connect() as cb:
        rev_a = ca.execute(text("SELECT ROUND(SUM(total_amount), 2) FROM orders")).scalar()
        rev_b = cb.execute(text("SELECT ROUND(SUM(total_amount), 2) FROM orders")).scalar()
        assert rev_a == rev_b


def test_seasonal_trends_and_repeat_buyers_exist(full_seeded_db: Path) -> None:
    engine = get_readonly_engine(full_seeded_db)

    with engine.connect() as conn:
        q4_peak = conn.execute(
            text(
                "SELECT COUNT(*) FROM orders "
                "WHERE strftime('%m', order_date) IN ('11', '12')"
            )
        ).scalar()
        winter_low = conn.execute(
            text(
                "SELECT COUNT(*) FROM orders "
                "WHERE strftime('%m', order_date) IN ('01', '02')"
            )
        ).scalar()
        assert q4_peak > winter_low * 1.6

        repeat_customers = conn.execute(
            text(
                "SELECT COUNT(*) FROM ("
                "  SELECT customer_id FROM orders GROUP BY customer_id HAVING COUNT(*) >= 2"
                ")"
            )
        ).scalar()
        assert repeat_customers >= 700


def test_readonly_engine_blocks_writes(full_seeded_db: Path) -> None:
    ro_engine = get_readonly_engine(full_seeded_db)

    with ro_engine.connect() as conn:
        with pytest.raises(Exception):
            conn.execute(text("DELETE FROM categories"))


def test_schema_inspector_returns_12_tables_and_foreign_keys(full_seeded_db: Path) -> None:
    tables, edges = inspect_database_schema(full_seeded_db)
    assert len(tables) == 12
    assert len(edges) >= 10
    assert any(e.from_table == "orders" and e.to_table == "customers" for e in edges)
