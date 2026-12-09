"""Schema metadata, table descriptions, and foreign-key relationship inspection."""

from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional

from sqlalchemy import inspect

from src.db.connection import ensure_database_ready, get_readonly_engine

TABLE_DESCRIPTIONS: Dict[str, str] = {
    "customers": "Registered buyers with customer segment (Consumer, VIP, Small Business), city, state, and signup timestamp.",
    "categories": "Top-level product categories (Electronics, Home & Kitchen, Apparel, etc.).",
    "suppliers": "Product vendors with contact email, origin country, and lead time in days.",
    "products": "200 catalog SKUs with category_id, supplier_id, unit_cost, unit_price, and active status.",
    "inventory": "Current warehouse stock quantities, reorder thresholds, and warehouse locations per product.",
    "coupons": "Promotional discount codes (percent or fixed), minimum spend rules, and validity dates.",
    "orders": "10,000 customer orders over 2 years with order_date, status, subtotal, discount, shipping, and total_amount.",
    "order_items": "Line items linking orders to products with quantity, unit_price, and line_total.",
    "payments": "Payment transactions per order with payment_method, payment_status, amount, and paid_at.",
    "shipments": "Fulfillment tracking per order with carrier, tracking_number, shipped_at, delivered_at, and delivery_status.",
    "returns": "Customer product returns and refunds linked to orders and order_items with reason codes.",
    "reviews": "Customer product ratings (1-5 stars), review titles, and comments.",
}


@dataclass(frozen=True)
class ColumnInfo:
    name: str
    data_type: str
    nullable: bool
    primary_key: bool
    foreign_key: Optional[str] = None


@dataclass(frozen=True)
class TableSchema:
    name: str
    description: str
    columns: List[ColumnInfo]


@dataclass(frozen=True)
class ForeignKeyEdge:
    from_table: str
    from_column: str
    to_table: str
    to_column: str


def inspect_database_schema(db_path: Optional[Path] = None) -> tuple[List[TableSchema], List[ForeignKeyEdge]]:
    """Inspect real SQLite columns and foreign keys via SQLAlchemy Inspector."""
    path = db_path or ensure_database_ready()
    engine = get_readonly_engine(path)
    inspector = inspect(engine)

    tables: List[TableSchema] = []
    edges: List[ForeignKeyEdge] = []

    for table_name in sorted(inspector.get_table_names()):
        pk_cols = set(inspector.get_pk_constraint(table_name).get("constrained_columns") or [])
        fk_map: Dict[str, str] = {}
        for fk in inspector.get_foreign_keys(table_name):
            ref_table = fk["referred_table"]
            ref_cols = fk["referred_columns"]
            for col_idx, local_col in enumerate(fk["constrained_columns"]):
                target_col = ref_cols[col_idx] if col_idx < len(ref_cols) else "id"
                fk_map[local_col] = f"{ref_table}.{target_col}"
                edges.append(
                    ForeignKeyEdge(
                        from_table=table_name,
                        from_column=local_col,
                        to_table=ref_table,
                        to_column=target_col,
                    )
                )

        columns: List[ColumnInfo] = []
        for col in inspector.get_columns(table_name):
            col_name = col["name"]
            columns.append(
                ColumnInfo(
                    name=col_name,
                    data_type=str(col["type"]),
                    nullable=bool(col.get("nullable", True)),
                    primary_key=col_name in pk_cols,
                    foreign_key=fk_map.get(col_name),
                )
            )

        tables.append(
            TableSchema(
                name=table_name,
                description=TABLE_DESCRIPTIONS.get(table_name, ""),
                columns=columns,
            )
        )

    return tables, edges
