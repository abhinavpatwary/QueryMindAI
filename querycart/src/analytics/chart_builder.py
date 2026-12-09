"""Automatic shape-aware Plotly chart builder strictly grounded in returned DataFrames."""

from typing import Optional

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go

from src.ui.components.theme import ThemeMode, get_plotly_layout

DATE_COLUMN_HINTS = ("date", "month", "period", "day", "week", "year", "quarter")


def build_auto_chart(
    df: pd.DataFrame,
    question: str,
    theme_mode: ThemeMode = "dark",
) -> Optional[go.Figure]:
    """Select and build an appropriate Plotly chart from query results, or None if scalar."""
    if df.empty or len(df) < 2 or len(df.columns) < 2:
        return None

    numeric_cols = [
        c for c in df.columns if pd.api.types.is_numeric_dtype(df[c]) and not c.lower().endswith("_id") and c.lower() != "id"
    ]
    if not numeric_cols:
        return None

    non_numeric_cols = [c for c in df.columns if c not in numeric_cols]
    layout = get_plotly_layout(theme_mode)

    # 1. Time-series detection -> Line/Area chart
    date_col = next(
        (
            c
            for c in df.columns
            if any(hint in c.lower() for hint in DATE_COLUMN_HINTS)
        ),
        None,
    )
    if date_col is not None:
        y_col = numeric_cols[0]
        sorted_df = df.sort_values(by=date_col, ascending=True)
        fig = px.line(
            sorted_df,
            x=date_col,
            y=y_col,
            markers=True,
            title=f"{y_col.replace('_', ' ').title()} Over {date_col.replace('_', ' ').title()}",
        )
        fig.update_traces(line={"color": "#6366F1", "width": 2.5})
        fig.update_layout(**layout, height=340, showlegend=False)
        return fig

    # 2. Categorical + Numeric -> Bar chart
    if non_numeric_cols and len(df) <= 25:
        cat_col = non_numeric_cols[0]
        val_col = numeric_cols[0]
        use_horizontal = len(df) > 6 or df[cat_col].astype(str).str.len().mean() > 14

        if use_horizontal:
            plot_df = df.sort_values(by=val_col, ascending=True)
            fig = px.bar(
                plot_df,
                x=val_col,
                y=cat_col,
                orientation="h",
                title=f"{val_col.replace('_', ' ').title()} by {cat_col.replace('_', ' ').title()}",
            )
        else:
            fig = px.bar(
                df,
                x=cat_col,
                y=val_col,
                title=f"{val_col.replace('_', ' ').title()} by {cat_col.replace('_', ' ').title()}",
            )
        fig.update_traces(marker_color="#6366F1")
        fig.update_layout(**layout, height=340, showlegend=False)
        return fig

    # 3. Two numeric columns -> Scatter plot
    if len(numeric_cols) >= 2 and len(df) >= 5:
        x_col, y_col = numeric_cols[0], numeric_cols[1]
        hover_col = non_numeric_cols[0] if non_numeric_cols else None
        fig = px.scatter(
            df,
            x=x_col,
            y=y_col,
            hover_name=hover_col,
            title=f"{y_col.replace('_', ' ').title()} vs {x_col.replace('_', ' ').title()}",
        )
        fig.update_traces(marker={"color": "#6366F1", "size": 9})
        fig.update_layout(**layout, height=340, showlegend=False)
        return fig

    return None
