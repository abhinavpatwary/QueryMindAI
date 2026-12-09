"""Page 3: Schema — Live SQLite table list, column details, and ER relationship diagram."""

from html import escape
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import pandas as pd
import plotly.graph_objects as go
import streamlit as st
from sqlalchemy import text

from src.db.connection import ensure_database_ready, get_readonly_engine, get_table_row_counts
from src.db.schema_info import ForeignKeyEdge, TableSchema, inspect_database_schema
from src.ui.components import ThemeMode, get_plotly_layout, render_error_state

# Deterministic layered coordinates for clean, readable ER diagram layout.
DEFAULT_ER_POSITIONS: Dict[str, Tuple[float, float]] = {
    "categories": (0.0, 2.2),
    "suppliers": (0.0, 1.2),
    "products": (1.5, 1.7),
    "inventory": (1.5, 0.5),
    "coupons": (1.5, 2.9),
    "customers": (3.0, 2.9),
    "orders": (3.0, 1.6),
    "order_items": (3.0, 0.4),
    "payments": (4.6, 2.5),
    "shipments": (4.6, 1.6),
    "returns": (4.6, 0.7),
    "reviews": (4.6, -0.2),
}


def build_er_diagram_figure(
    tables: List[TableSchema],
    edges: List[ForeignKeyEdge],
    row_counts: Dict[str, int],
    selected_table: str,
    theme_mode: ThemeMode = "dark",
) -> go.Figure:
    """Build an interactive Plotly ER diagram from real SQLite foreign keys."""
    layout = get_plotly_layout(theme_mode)
    is_dark = theme_mode == "dark"

    positions: Dict[str, Tuple[float, float]] = {}
    for idx, tbl in enumerate(tables):
        if tbl.name in DEFAULT_ER_POSITIONS:
            positions[tbl.name] = DEFAULT_ER_POSITIONS[tbl.name]
        else:
            positions[tbl.name] = (5.8, float(idx % 4))

    fig = go.Figure()

    # Draw baseline edges and highlighted edges for the selected table
    base_edge_x: List[Optional[float]] = []
    base_edge_y: List[Optional[float]] = []
    active_edge_x: List[Optional[float]] = []
    active_edge_y: List[Optional[float]] = []
    mid_x: List[float] = []
    mid_y: List[float] = []
    mid_hover: List[str] = []

    for edge in edges:
        if edge.from_table not in positions or edge.to_table not in positions:
            continue
        x0, y0 = positions[edge.from_table]
        x1, y1 = positions[edge.to_table]
        is_connected = edge.from_table == selected_table or edge.to_table == selected_table

        target_x = active_edge_x if is_connected else base_edge_x
        target_y = active_edge_y if is_connected else base_edge_y
        target_x.extend([x0, x1, None])
        target_y.extend([y0, y1, None])

        mid_x.append((x0 + x1) / 2.0)
        mid_y.append((y0 + y1) / 2.0)
        mid_hover.append(
            f"{edge.from_table}.{edge.from_column} -> {edge.to_table}.{edge.to_column}"
        )

    base_line_color = "rgba(148, 163, 184, 0.28)" if is_dark else "rgba(15, 23, 42, 0.20)"
    fig.add_trace(
        go.Scatter(
            x=base_edge_x,
            y=base_edge_y,
            mode="lines",
            line={"width": 1.4, "color": base_line_color},
            hoverinfo="none",
            showlegend=False,
        )
    )

    if active_edge_x:
        fig.add_trace(
            go.Scatter(
                x=active_edge_x,
                y=active_edge_y,
                mode="lines",
                line={"width": 2.4, "color": "#6366F1"},
                hoverinfo="none",
                showlegend=False,
            )
        )

    if mid_x:
        fig.add_trace(
            go.Scatter(
                x=mid_x,
                y=mid_y,
                mode="markers",
                marker={"size": 6, "color": "#6366F1", "opacity": 0.45},
                text=mid_hover,
                hovertemplate="%{text}<extra></extra>",
                showlegend=False,
            )
        )

    # Draw table nodes
    node_x: List[float] = []
    node_y: List[float] = []
    node_text: List[str] = []
    node_hover: List[str] = []
    node_colors: List[str] = []
    node_sizes: List[int] = []

    default_node = "#1E293B" if is_dark else "#E2E8F0"
    border_col = "#94A3B8" if is_dark else "#475569"

    for tbl in tables:
        x, y = positions[tbl.name]
        rows = row_counts.get(tbl.name, 0)
        is_sel = tbl.name == selected_table
        node_x.append(x)
        node_y.append(y)
        node_text.append(tbl.name)
        node_hover.append(
            f"<b>{tbl.name}</b><br>{rows:,} rows · {len(tbl.columns)} columns"
        )
        node_colors.append("#6366F1" if is_sel else default_node)
        node_sizes.append(28 if is_sel else 22)

    fig.add_trace(
        go.Scatter(
            x=node_x,
            y=node_y,
            mode="markers+text",
            text=node_text,
            textposition="top center",
            textfont={
                "family": "JetBrains Mono, monospace",
                "size": 11,
                "color": layout["font"]["color"],
            },
            marker={
                "size": node_sizes,
                "color": node_colors,
                "line": {"width": 1.5, "color": border_col},
            },
            hovertext=node_hover,
            hovertemplate="%{hovertext}<extra></extra>",
            showlegend=False,
        )
    )

    fig.update_layout(
        template=layout["template"],
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        margin={"l": 20, "r": 20, "t": 20, "b": 20},
        height=400,
        xaxis={"visible": False, "range": [-0.6, 5.3]},
        yaxis={"visible": False, "range": [-0.7, 3.5]},
    )
    return fig


def render_schema_page(
    theme_mode: ThemeMode,
    db_path: Optional[Path] = None,
) -> None:
    """Render Schema Explorer with live SQLite table list, column grid, and ER diagram."""
    st.markdown(
        """
        <div class="qc-page-header">
          <div>
            <h1 class="qc-page-title">Database Schema</h1>
            <p class="qc-page-subtitle">Explore all 12 SQLite tables, column types, primary/foreign keys, and table relationships.</p>
          </div>
        </div>
        """,
        unsafe_allow_html=True,
    )

    try:
        resolved_path = db_path or ensure_database_ready()
        tables, edges = inspect_database_schema(resolved_path)
        row_counts = get_table_row_counts(resolved_path)
    except Exception as exc:
        render_error_state(
            user_message="Unable to inspect the SQLite database schema.",
            next_step="Verify that data/querycart.db exists and try refreshing.",
            technical_details=repr(exc),
        )
        return

    if not tables:
        st.info("No tables found in the database.")
        return

    table_names = [t.name for t in tables]
    if "schema_selected_table" not in st.session_state or st.session_state.schema_selected_table not in table_names:
        st.session_state.schema_selected_table = "orders" if "orders" in table_names else table_names[0]

    # Top real-data summary metrics
    total_rows = sum(row_counts.get(t.name, 0) for t in tables)
    m1, m2, m3 = st.columns(3)
    with m1:
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Tables</div>'
            f'<div class="qc-kpi-value">{len(tables)}</div></div>',
            unsafe_allow_html=True,
        )
    with m2:
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Foreign Key Links</div>'
            f'<div class="qc-kpi-value">{len(edges)}</div></div>',
            unsafe_allow_html=True,
        )
    with m3:
        st.markdown(
            f'<div class="qc-kpi-card"><div class="qc-kpi-label">Total Seeded Rows</div>'
            f'<div class="qc-kpi-value">{total_rows:,}</div></div>',
            unsafe_allow_html=True,
        )

    # Table selector + Column details
    list_col, detail_col = st.columns([1.3, 2.7])

    with list_col:
        st.markdown('<div class="qc-section-label">Tables</div>', unsafe_allow_html=True)
        for tbl in tables:
            count = row_counts.get(tbl.name, 0)
            is_sel = tbl.name == st.session_state.schema_selected_table
            if st.button(
                f"{tbl.name} ({count:,})",
                key=f"schema_tbl_{tbl.name}",
                type="primary" if is_sel else "secondary",
                use_container_width=True,
            ):
                st.session_state.schema_selected_table = tbl.name
                st.rerun()

    selected_name = st.session_state.schema_selected_table
    selected_table = next(t for t in tables if t.name == selected_name)

    with detail_col:
        st.markdown(
            f"""
            <div class="qc-card">
              <div class="qc-insight-label">Table Details</div>
              <h3 style="margin: 0 0 0.35rem 0; font-family: 'JetBrains Mono', monospace; font-size: 1.15rem;">
                {escape(selected_table.name)}
              </h3>
              <p class="qc-page-subtitle" style="margin: 0;">
                {escape(selected_table.description or "SQLite table")}
              </p>
            </div>
            """,
            unsafe_allow_html=True,
        )

        col_rows = []
        for col in selected_table.columns:
            key_badge = "PK" if col.primary_key else (f"FK -> {col.foreign_key}" if col.foreign_key else "—")
            col_rows.append(
                {
                    "Column": col.name,
                    "Type": col.data_type,
                    "Key": key_badge,
                    "Nullable": "Yes" if col.nullable else "No",
                }
            )
        st.dataframe(pd.DataFrame(col_rows), use_container_width=True, hide_index=True)

        # Related foreign keys for selected table
        related_edges = [
            e for e in edges if e.from_table == selected_name or e.to_table == selected_name
        ]
        if related_edges:
            links_text = " · ".join(
                f"`{e.from_table}.{e.from_column} -> {e.to_table}.{e.to_column}`"
                for e in related_edges
            )
            st.caption(f"Relationships: {links_text}")

        with st.expander(f"Preview first 5 rows from {selected_name}", expanded=False):
            engine = get_readonly_engine(resolved_path)
            with engine.connect() as conn:
                # Safe because selected_name is strictly from inspected SQLite table names
                preview_rows = conn.execute(
                    text(f'SELECT * FROM "{selected_name}" LIMIT 5')
                ).mappings().all()
            st.dataframe(pd.DataFrame(preview_rows), use_container_width=True, hide_index=True)

    # Interactive Relationship Diagram
    st.markdown('<div class="qc-section-label">Relationship Diagram</div>', unsafe_allow_html=True)
    fig_er = build_er_diagram_figure(
        tables=tables,
        edges=edges,
        row_counts=row_counts,
        selected_table=selected_name,
        theme_mode=theme_mode,
    )
    st.plotly_chart(fig_er, use_container_width=True, key="schema_er_diagram")
