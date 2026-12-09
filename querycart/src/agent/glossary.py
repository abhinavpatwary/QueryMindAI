"""Business glossary, few-shot SQL examples, and lightweight relevant-context retriever."""

from dataclasses import dataclass
import re
from typing import Dict, List, Sequence, Set, Tuple

from src.db.schema_info import ForeignKeyEdge, TableSchema


@dataclass(frozen=True)
class GlossaryTerm:
    term: str
    definition: str
    sql_hint: str
    keywords: Tuple[str, ...]


@dataclass(frozen=True)
class FewShotExample:
    question: str
    sql: str
    tables: Tuple[str, ...]


BUSINESS_GLOSSARY: Tuple[GlossaryTerm, ...] = (
    GlossaryTerm(
        term="Net Revenue",
        definition="Total order amount from non-cancelled orders minus approved or processed return refunds.",
        sql_hint="SUM(CASE WHEN o.status != 'cancelled' THEN o.total_amount ELSE 0 END) - COALESCE((SELECT SUM(r.refund_amount) FROM returns r WHERE r.order_id = o.id AND r.status IN ('approved', 'processed')), 0)",
        keywords=("revenue", "net revenue", "sales", "income", "earnings"),
    ),
    GlossaryTerm(
        term="Gross Revenue",
        definition="Sum of total_amount (or order_items.line_total for product/category level) across non-cancelled orders.",
        sql_hint="WHERE o.status != 'cancelled'",
        keywords=("gross", "revenue", "sales", "total", "category", "product"),
    ),
    GlossaryTerm(
        term="Active Customer",
        definition="A customer who placed at least one non-cancelled order within the evaluated timeframe.",
        sql_hint="COUNT(DISTINCT CASE WHEN o.status != 'cancelled' THEN o.customer_id END)",
        keywords=("active", "customer", "customers", "buyer", "buyers", "retention"),
    ),
    GlossaryTerm(
        term="Repeat Buyer",
        definition="A customer with 2 or more non-cancelled orders.",
        sql_hint="GROUP BY customer_id HAVING COUNT(*) >= 2",
        keywords=("repeat", "loyal", "returning", "retention", "lifetime"),
    ),
    GlossaryTerm(
        term="Average Order Value (AOV)",
        definition="Average total_amount across non-cancelled orders.",
        sql_hint="AVG(o.total_amount) WHERE o.status != 'cancelled'",
        keywords=("aov", "average order", "order value", "basket"),
    ),
    GlossaryTerm(
        term="Return Rate",
        definition="Percentage of non-cancelled orders that have status = 'returned' (or a matching row in returns).",
        sql_hint="100.0 * COUNT(CASE WHEN o.status = 'returned' THEN 1 END) / NULLIF(COUNT(CASE WHEN o.status != 'cancelled' THEN 1 END), 0)",
        keywords=("return", "returns", "refund", "refunds", "return rate"),
    ),
    GlossaryTerm(
        term="Low Stock SKU",
        definition="An active product whose inventory stock_qty is at or below its reorder_level.",
        sql_hint="WHERE i.stock_qty <= i.reorder_level AND p.is_active = 1",
        keywords=("stock", "inventory", "reorder", "warehouse", "low stock"),
    ),
)

FEW_SHOT_EXAMPLES: Tuple[FewShotExample, ...] = (
    FewShotExample(
        question="What was total revenue by category over the last 12 months?",
        sql=(
            "SELECT c.name AS category, ROUND(SUM(oi.line_total), 2) AS revenue, "
            "SUM(oi.quantity) AS units_sold "
            "FROM order_items oi "
            "JOIN orders o ON o.id = oi.order_id "
            "JOIN products p ON p.id = oi.product_id "
            "JOIN categories c ON c.id = p.category_id "
            "WHERE o.status != 'cancelled' "
            "AND o.order_date >= date((SELECT MAX(order_date) FROM orders), '-12 months') "
            "GROUP BY c.id, c.name ORDER BY revenue DESC;"
        ),
        tables=("order_items", "orders", "products", "categories"),
    ),
    FewShotExample(
        question="Show monthly order volume and average order value trend.",
        sql=(
            "SELECT strftime('%Y-%m', order_date) AS month, COUNT(*) AS orders, "
            "ROUND(AVG(total_amount), 2) AS avg_order_value, "
            "ROUND(SUM(total_amount), 2) AS revenue "
            "FROM orders WHERE status != 'cancelled' "
            "GROUP BY strftime('%Y-%m', order_date) ORDER BY month ASC;"
        ),
        tables=("orders",),
    ),
    FewShotExample(
        question="Which 10 products had the highest return rate?",
        sql=(
            "SELECT p.name AS product, COUNT(DISTINCT oi.order_id) AS orders_count, "
            "COUNT(DISTINCT r.id) AS returns_count, "
            "ROUND(100.0 * COUNT(DISTINCT r.id) / NULLIF(COUNT(DISTINCT oi.order_id), 0), 2) AS return_rate_pct "
            "FROM order_items oi "
            "JOIN orders o ON o.id = oi.order_id "
            "JOIN products p ON p.id = oi.product_id "
            "LEFT JOIN returns r ON r.order_item_id = oi.id "
            "WHERE o.status != 'cancelled' "
            "GROUP BY p.id, p.name HAVING orders_count >= 10 "
            "ORDER BY return_rate_pct DESC LIMIT 10;"
        ),
        tables=("order_items", "orders", "products", "returns"),
    ),
    FewShotExample(
        question="Who are our top 10 repeat customers by lifetime spend?",
        sql=(
            "SELECT c.name AS customer, c.segment, COUNT(o.id) AS order_count, "
            "ROUND(SUM(o.total_amount), 2) AS lifetime_spend "
            "FROM customers c "
            "JOIN orders o ON o.customer_id = c.id "
            "WHERE o.status != 'cancelled' "
            "GROUP BY c.id, c.name, c.segment HAVING order_count >= 2 "
            "ORDER BY lifetime_spend DESC LIMIT 10;"
        ),
        tables=("customers", "orders"),
    ),
    FewShotExample(
        question="Compare shipment delivery status and average transit time by carrier.",
        sql=(
            "SELECT carrier, COUNT(*) AS shipments, "
            "SUM(CASE WHEN delivery_status = 'delayed' THEN 1 ELSE 0 END) AS delayed_count, "
            "ROUND(AVG(julianday(delivered_at) - julianday(shipped_at)), 2) AS avg_transit_days "
            "FROM shipments WHERE shipped_at IS NOT NULL "
            "GROUP BY carrier ORDER BY shipments DESC;"
        ),
        tables=("shipments",),
    ),
    FewShotExample(
        question="Which coupons generated the highest discount and order volume?",
        sql=(
            "SELECT cp.code, cp.discount_type, COUNT(o.id) AS orders_used, "
            "ROUND(SUM(o.discount_amount), 2) AS total_discount, "
            "ROUND(SUM(o.total_amount), 2) AS net_sales "
            "FROM coupons cp JOIN orders o ON o.coupon_id = cp.id "
            "WHERE o.status != 'cancelled' "
            "GROUP BY cp.id, cp.code, cp.discount_type ORDER BY orders_used DESC;"
        ),
        tables=("coupons", "orders"),
    ),
    FewShotExample(
        question="Which products are currently low on stock below reorder level?",
        sql=(
            "SELECT p.sku, p.name, i.warehouse_location, i.stock_qty, i.reorder_level "
            "FROM inventory i JOIN products p ON p.id = i.product_id "
            "WHERE p.is_active = 1 AND i.stock_qty <= i.reorder_level "
            "ORDER BY (i.reorder_level - i.stock_qty) DESC LIMIT 25;"
        ),
        tables=("inventory", "products"),
    ),
    FewShotExample(
        question="What is the average product rating by category?",
        sql=(
            "SELECT c.name AS category, COUNT(rv.id) AS review_count, "
            "ROUND(AVG(rv.rating), 2) AS avg_rating "
            "FROM reviews rv "
            "JOIN products p ON p.id = rv.product_id "
            "JOIN categories c ON c.id = p.category_id "
            "GROUP BY c.id, c.name ORDER BY avg_rating DESC;"
        ),
        tables=("reviews", "products", "categories"),
    ),
)

TABLE_KEYWORDS: Dict[str, Tuple[str, ...]] = {
    "customers": ("customer", "customers", "buyer", "segment", "vip", "state", "city", "repeat", "cohort"),
    "categories": ("category", "categories", "department", "electronics", "apparel", "books"),
    "suppliers": ("supplier", "suppliers", "vendor", "lead time", "country"),
    "products": ("product", "products", "sku", "item", "price", "cost", "margin"),
    "inventory": ("inventory", "stock", "warehouse", "reorder"),
    "coupons": ("coupon", "coupons", "promo", "discount", "code"),
    "orders": ("order", "orders", "revenue", "sales", "aov", "month", "year", "quarter", "q4", "trend", "date"),
    "order_items": ("revenue", "sales", "units", "quantity", "product", "category", "line", "sold"),
    "payments": ("payment", "payments", "paid", "paypal", "card", "apple pay", "method"),
    "shipments": ("shipment", "shipments", "carrier", "ups", "fedex", "usps", "dhl", "delivery", "transit", "delayed"),
    "returns": ("return", "returns", "returned", "refund", "refunds", "defective"),
    "reviews": ("review", "reviews", "rating", "stars", "feedback"),
}


def _tokenize(text: str) -> Set[str]:
    return set(re.findall(r"[a-z0-9_]+", text.lower()))


def retrieve_relevant_context(
    question: str,
    tables: Sequence[TableSchema],
    edges: Sequence[ForeignKeyEdge],
    max_tables: int = 6,
    max_examples: int = 3,
) -> tuple[List[TableSchema], List[GlossaryTerm], List[FewShotExample]]:
    """Select only the most relevant tables, glossary terms, and SQL examples for a question."""
    q_lower = question.lower()
    q_tokens = _tokenize(question)

    scores: Dict[str, float] = {}
    for tbl in tables:
        score = 0.0
        if tbl.name.lower() in q_lower:
            score += 5.0
        for kw in TABLE_KEYWORDS.get(tbl.name, ()):
            if kw in q_lower:
                score += 2.5
        for col in tbl.columns:
            if col.name.lower() in q_tokens:
                score += 1.5
        scores[tbl.name] = score

    # Always include orders if question mentions dates/revenue/sales and nothing scored high
    if max(scores.values(), default=0.0) == 0.0:
        for fallback in ("orders", "order_items", "products", "categories", "customers"):
            if fallback in scores:
                scores[fallback] += 1.0

    ranked = sorted(tables, key=lambda t: scores.get(t.name, 0.0), reverse=True)
    selected_names: Set[str] = {t.name for t in ranked[: max(2, min(4, max_tables))]}

    # 1-hop foreign key expansion so joins always have bridging tables
    for edge in edges:
        if len(selected_names) >= max_tables:
            break
        if edge.from_table in selected_names or edge.to_table in selected_names:
            if scores.get(edge.from_table, 0.0) > 0 or scores.get(edge.to_table, 0.0) > 0:
                selected_names.add(edge.from_table)
                if len(selected_names) < max_tables:
                    selected_names.add(edge.to_table)

    selected_tables = [t for t in tables if t.name in selected_names]

    # Match relevant glossary terms
    matched_glossary: List[GlossaryTerm] = []
    for term in BUSINESS_GLOSSARY:
        if any(kw in q_lower for kw in term.keywords):
            matched_glossary.append(term)
    if not matched_glossary:
        matched_glossary = list(BUSINESS_GLOSSARY[:2])

    # Rank few-shot examples by token + table overlap
    scored_examples: List[Tuple[float, FewShotExample]] = []
    for ex in FEW_SHOT_EXAMPLES:
        ex_tokens = _tokenize(ex.question)
        overlap = len(q_tokens & ex_tokens)
        table_bonus = sum(1.5 for tbl in ex.tables if tbl in selected_names)
        scored_examples.append((overlap * 2.0 + table_bonus, ex))

    scored_examples.sort(key=lambda item: item[0], reverse=True)
    selected_examples = [ex for _, ex in scored_examples[:max_examples]]

    return selected_tables, matched_glossary, selected_examples
