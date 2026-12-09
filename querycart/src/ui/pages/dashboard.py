"""Page 2: Dashboard — Real KPI metrics, revenue trend, top categories, and top products."""

from pathlib import Path
from typing import Optional

import plotly.express as px
import streamlit as st

from src.analytics.dashboard_queries import WINDOW_OPTIONS, load_dashboard_snapshot
from src.ui.components import (
    ThemeMode,
    get_plotly_layout,
    render_error_state,
    render_kpi_row,
)


def render_dashboard_page(
    theme_mode: ThemeMode,
    db_path: Optional[Path] = None,
) -> None:
    """Render live KPIs and sales performance charts from SQLite."""
    title_col, filter_col = st.columns([3.5, 1.5])
    with title_col:
        st.markdown(
            """
            <div class="qc-page-header" style="border-bottom: none; margin-bottom: 0; padding-bottom: 0;">
              <div>
                <h1 class="qc-page-title">Sales Dashboard</h1>
                <p class="qc-page-subtitle">Live executive metrics, revenue momentum, and product performance from SQLite.</p>
              </div>
            </div>
            """,
            unsafe_allow_html=True,
        )
    with filter_col:
        selected_label = st.selectbox(
            "Comparison Window",
            options=list(WINDOW_OPTIONS.keys()),
            index=1,
            key="dashboard_window_select",
        )

    st.markdown(
        "<hr style='border: none; border-top: 1px solid var(--qc-border); margin: 0.75rem 0 1.25rem 0;' />",
        unsafe_allow_html=True,
    )

    window_days = WINDOW_OPTIONS[selected_label]

    try:
        snapshot = load_dashboard_snapshot(window_days=window_days, db_path=db_path)
    except Exception as exc:
        render_error_state(
            user_message="Unable to load sales dashboard metrics from the database.",
            next_step="Verify that data/querycart.db exists and is readable, then refresh.",
            technical_details=repr(exc),
        )
        return

    st.caption(f"Data through {snapshot.anchor_date.strftime('%b %d, %Y')} · Read-only SQLite query")
    render_kpi_row(snapshot.kpis)

    plotly_layout = get_plotly_layout(theme_mode)

    # Revenue Trend Chart
    st.markdown('<div class="qc-section-label">Revenue Trend</div>', unsafe_allow_html=True)
    if not snapshot.revenue_trend_df.empty:
        trend_title = (
            f"Daily Revenue ({selected_label})"
            if window_days <= 90
            else "Monthly Revenue (Full 24-Month History)"
        )
        fig_trend = px.area(
            snapshot.revenue_trend_df,
            x="period",
            y="revenue",
            title=trend_title,
            labels={"period": "Period", "revenue": "Revenue ($)"},
        )
        fig_trend.update_traces(
            line={"color": "#6366F1", "width": 2.5},
            fillcolor="rgba(99, 102, 241, 0.16)",
            hovertemplate="%{x}<br>Revenue: $%{y:,.2f}<extra></extra>",
        )
        fig_trend.update_layout(**plotly_layout, height=340, showlegend=False)
        st.plotly_chart(fig_trend, use_container_width=True, key="dash_revenue_trend")
    else:
        st.info("No revenue trend data available for the selected period.")

    # Top Categories & Top Products side-by-side
    left_col, right_col = st.columns(2)

    with left_col:
        st.markdown('<div class="qc-section-label">Top Categories</div>', unsafe_allow_html=True)
        if not snapshot.top_categories_df.empty:
            cat_df = snapshot.top_categories_df.sort_values("revenue", ascending=True)
            fig_cat = px.bar(
                cat_df,
                x="revenue",
                y="category",
                orientation="h",
                labels={"revenue": "Revenue ($)", "category": ""},
            )
            fig_cat.update_traces(
                marker_color="#6366F1",
                hovertemplate="%{y}<br>Revenue: $%{x:,.2f}<extra></extra>",
            )
            fig_cat.update_layout(**plotly_layout, height=360, showlegend=False)
            st.plotly_chart(fig_cat, use_container_width=True, key="dash_top_categories")

    with right_col:
        st.markdown('<div class="qc-section-label">Top 10 Products</div>', unsafe_allow_html=True)
        if not snapshot.top_products_df.empty:
            prod_df = snapshot.top_products_df.sort_values("revenue", ascending=True)
            fig_prod = px.bar(
                prod_df,
                x="revenue",
                y="product",
                orientation="h",
                labels={"revenue": "Revenue ($)", "product": ""},
            )
            fig_prod.update_traces(
                marker_color="#38BDF8",
                hovertemplate="%{y}<br>Revenue: $%{x:,.2f}<extra></extra>",
            )
            fig_prod.update_layout(**plotly_layout, height=360, showlegend=False)
            st.plotly_chart(fig_prod, use_container_width=True, key="dash_top_products")

    if not snapshot.top_products_df.empty:
        with st.expander("View Top Products Table", expanded=False):
            display_df = snapshot.top_products_df.copy()
            display_df["revenue"] = display_df["revenue"].map(lambda v: f"${v:,.2f}")
            st.dataframe(display_df, use_container_width=True, hide_index=True)
