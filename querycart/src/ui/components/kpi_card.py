"""Reusable KPI card row component."""

from html import escape
from typing import Sequence

import streamlit as st

from src.analytics.dashboard_queries import KPIStat


def render_kpi_row(kpis: Sequence[KPIStat]) -> None:
    """Render 4 KPI cards with strictly green/red period-over-period delta indicators."""
    cols = st.columns(len(kpis))
    for col, kpi in zip(cols, kpis):
        with col:
            delta_cls = ""
            if kpi.delta_pct is not None and kpi.delta_pct != 0:
                is_good = (
                    kpi.delta_pct > 0 if kpi.higher_is_better else kpi.delta_pct < 0
                )
                delta_cls = "qc-delta-pos" if is_good else "qc-delta-neg"

            st.markdown(
                f"""
                <div class="qc-kpi-card">
                  <div class="qc-kpi-label">{escape(kpi.label)}</div>
                  <div class="qc-kpi-value">{escape(kpi.value_formatted)}</div>
                  <div class="qc-kpi-delta {delta_cls}">{escape(kpi.delta_label)}</div>
                </div>
                """,
                unsafe_allow_html=True,
            )
