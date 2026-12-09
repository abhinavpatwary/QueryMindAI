"""Read-only SQLite queries powering the Dashboard page with real database metrics."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Dict, Optional

import pandas as pd
from sqlalchemy import text

from src.db.connection import ensure_database_ready, get_readonly_engine


@dataclass(frozen=True)
class KPIStat:
    """Single KPI metric with real period-over-period comparison."""

    label: str
    value_formatted: str
    current_value: float
    previous_value: float
    delta_pct: Optional[float]
    delta_label: str
    higher_is_better: bool = True


@dataclass
class DashboardSnapshot:
    """Complete real-data snapshot for the Dashboard page."""

    anchor_date: datetime
    window_days: int
    kpis: list[KPIStat]
    revenue_trend_df: pd.DataFrame
    top_categories_df: pd.DataFrame
    top_products_df: pd.DataFrame


WINDOW_OPTIONS: Dict[str, int] = {
    "Last 30 Days": 30,
    "Last 90 Days": 90,
    "Last 365 Days": 365,
}


def _compute_pct_delta(current: float, previous: float) -> Optional[float]:
    if previous == 0:
        return None
    return ((current - previous) / abs(previous)) * 100.0


def _format_delta_label(delta_pct: Optional[float], window_days: int) -> str:
    if delta_pct is None:
        return f"No prior {window_days}d baseline"
    sign = "+" if delta_pct >= 0 else ""
    return f"{sign}{delta_pct:.1f}% vs prior {window_days}d"


def _query_period_metrics(conn, start_dt: datetime, end_dt: datetime) -> dict[str, float]:
    """Fetch revenue, order count, AOV, and return rate for an exact window."""
    row = conn.execute(
        text(
            """
            SELECT
                COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_amount ELSE 0 END), 0.0) AS gross_revenue,
                COALESCE(COUNT(CASE WHEN status != 'cancelled' THEN 1 END), 0) AS order_count,
                COALESCE(AVG(CASE WHEN status != 'cancelled' THEN total_amount END), 0.0) AS aov,
                COALESCE(COUNT(CASE WHEN status = 'returned' THEN 1 END), 0) AS returned_count
            FROM orders
            WHERE order_date >= :start_dt AND order_date <= :end_dt
            """
        ),
        {"start_dt": start_dt.strftime("%Y-%m-%d %H:%M:%S"), "end_dt": end_dt.strftime("%Y-%m-%d %H:%M:%S")},
    ).mappings().one()

    refunds = conn.execute(
        text(
            """
            SELECT COALESCE(SUM(r.refund_amount), 0.0)
            FROM returns r
            JOIN orders o ON o.id = r.order_id
            WHERE o.order_date >= :start_dt
              AND o.order_date <= :end_dt
              AND r.status IN ('approved', 'processed')
            """
        ),
        {"start_dt": start_dt.strftime("%Y-%m-%d %H:%M:%S"), "end_dt": end_dt.strftime("%Y-%m-%d %H:%M:%S")},
    ).scalar() or 0.0

    orders = int(row["order_count"])
    returned = int(row["returned_count"])
    net_revenue = max(0.0, float(row["gross_revenue"]) - float(refunds))
    return_rate = (returned / orders * 100.0) if orders > 0 else 0.0

    return {
        "net_revenue": net_revenue,
        "orders": float(orders),
        "aov": float(row["aov"]),
        "return_rate": return_rate,
    }


def load_dashboard_snapshot(
    window_days: int = 90,
    db_path: Optional[Path] = None,
) -> DashboardSnapshot:
    """Query real KPIs, trends, categories, and top products from SQLite (?mode=ro)."""
    resolved_path = db_path or ensure_database_ready()
    engine = get_readonly_engine(resolved_path)

    with engine.connect() as conn:
        max_date_raw = conn.execute(text("SELECT MAX(order_date) FROM orders")).scalar()
        if not max_date_raw:
            raise ValueError("No orders found in the database.")

        anchor_date = datetime.fromisoformat(str(max_date_raw))
        curr_start = anchor_date - timedelta(days=window_days)
        prev_end = curr_start - timedelta(seconds=1)
        prev_start = prev_end - timedelta(days=window_days)

        curr = _query_period_metrics(conn, curr_start, anchor_date)
        prev = _query_period_metrics(conn, prev_start, prev_end)

        rev_delta = _compute_pct_delta(curr["net_revenue"], prev["net_revenue"])
        ord_delta = _compute_pct_delta(curr["orders"], prev["orders"])
        aov_delta = _compute_pct_delta(curr["aov"], prev["aov"])
        ret_delta = _compute_pct_delta(curr["return_rate"], prev["return_rate"])

        kpis = [
            KPIStat(
                label="Net Revenue",
                value_formatted=f"${curr['net_revenue']:,.0f}",
                current_value=curr["net_revenue"],
                previous_value=prev["net_revenue"],
                delta_pct=rev_delta,
                delta_label=_format_delta_label(rev_delta, window_days),
                higher_is_better=True,
            ),
            KPIStat(
                label="Orders",
                value_formatted=f"{int(curr['orders']):,}",
                current_value=curr["orders"],
                previous_value=prev["orders"],
                delta_pct=ord_delta,
                delta_label=_format_delta_label(ord_delta, window_days),
                higher_is_better=True,
            ),
            KPIStat(
                label="Avg Order Value",
                value_formatted=f"${curr['aov']:,.2f}",
                current_value=curr["aov"],
                previous_value=prev["aov"],
                delta_pct=aov_delta,
                delta_label=_format_delta_label(aov_delta, window_days),
                higher_is_better=True,
            ),
            KPIStat(
                label="Return Rate",
                value_formatted=f"{curr['return_rate']:.2f}%",
                current_value=curr["return_rate"],
                previous_value=prev["return_rate"],
                delta_pct=ret_delta,
                delta_label=_format_delta_label(ret_delta, window_days),
                higher_is_better=False,
            ),
        ]

        # Monthly revenue trend over the full available history (or window bucketed by day if <= 90d)
        if window_days <= 90:
            trend_sql = """
                SELECT
                    strftime('%Y-%m-%d', order_date) AS period,
                    ROUND(SUM(total_amount), 2) AS revenue,
                    COUNT(*) AS orders
                FROM orders
                WHERE status != 'cancelled'
                  AND order_date >= :start_dt
                GROUP BY strftime('%Y-%m-%d', order_date)
                ORDER BY period ASC
            """
            trend_params = {"start_dt": curr_start.strftime("%Y-%m-%d %H:%M:%S")}
        else:
            trend_sql = """
                SELECT
                    strftime('%Y-%m', order_date) AS period,
                    ROUND(SUM(total_amount), 2) AS revenue,
                    COUNT(*) AS orders
                FROM orders
                WHERE status != 'cancelled'
                GROUP BY strftime('%Y-%m', order_date)
                ORDER BY period ASC
            """
            trend_params = {}

        trend_rows = conn.execute(text(trend_sql), trend_params).mappings().all()
        revenue_trend_df = pd.DataFrame(trend_rows)

        cat_rows = conn.execute(
            text(
                """
                SELECT
                    c.name AS category,
                    ROUND(SUM(oi.line_total), 2) AS revenue,
                    SUM(oi.quantity) AS units_sold
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                JOIN products p ON p.id = oi.product_id
                JOIN categories c ON c.id = p.category_id
                WHERE o.status != 'cancelled'
                  AND o.order_date >= :start_dt
                GROUP BY c.id, c.name
                ORDER BY revenue DESC
                """
            ),
            {"start_dt": curr_start.strftime("%Y-%m-%d %H:%M:%S")},
        ).mappings().all()
        top_categories_df = pd.DataFrame(cat_rows)

        prod_rows = conn.execute(
            text(
                """
                SELECT
                    p.name AS product,
                    c.name AS category,
                    ROUND(SUM(oi.line_total), 2) AS revenue,
                    SUM(oi.quantity) AS units_sold
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                JOIN products p ON p.id = oi.product_id
                JOIN categories c ON c.id = p.category_id
                WHERE o.status != 'cancelled'
                  AND o.order_date >= :start_dt
                GROUP BY p.id, p.name, c.name
                ORDER BY revenue DESC
                LIMIT 10
                """
            ),
            {"start_dt": curr_start.strftime("%Y-%m-%d %H:%M:%S")},
        ).mappings().all()
        top_products_df = pd.DataFrame(prod_rows)

    return DashboardSnapshot(
        anchor_date=anchor_date,
        window_days=window_days,
        kpis=kpis,
        revenue_trend_df=revenue_trend_df,
        top_categories_df=top_categories_df,
        top_products_df=top_products_df,
    )
