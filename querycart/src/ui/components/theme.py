"""Theme CSS injection and Plotly template helpers."""

from pathlib import Path
from typing import Any, Literal

import streamlit as st

ThemeMode = Literal["dark", "light"]

STYLES_PATH = Path(__file__).resolve().parent.parent / "styles.css"

LIGHT_OVERRIDE_CSS = """
:root {
  --qc-bg: #F8FAFC;
  --qc-surface: #FFFFFF;
  --qc-surface-hover: #F1F5F9;
  --qc-border: rgba(15, 23, 42, 0.10);
  --qc-border-strong: rgba(15, 23, 42, 0.18);
  --qc-text: #0F172A;
  --qc-text-muted: #475569;
  --qc-accent: #4F46E5;
  --qc-accent-hover: #4338CA;
  --qc-accent-soft: rgba(79, 70, 229, 0.08);
  --qc-pos: #16A34A;
  --qc-neg: #DC2626;
  --qc-code-bg: #F1F5F9;
}
[data-testid="stAppViewContainer"],
[data-testid="stSidebar"] p,
[data-testid="stSidebar"] span,
[data-testid="stSidebar"] label,
.stMarkdown, .stMarkdown p, .stMarkdown li {
  color: var(--qc-text) !important;
}
[data-testid="stCode"] pre,
[data-testid="stCode"] code {
  color: #0F172A !important;
}
"""


def inject_theme_css(theme_mode: ThemeMode = "dark") -> None:
    """Load the single custom CSS stylesheet and apply optional light-mode variables."""
    css = STYLES_PATH.read_text(encoding="utf-8")
    if theme_mode == "light":
        css = f"{css}\n{LIGHT_OVERRIDE_CSS}"
    st.markdown(f"<style>{css}</style>", unsafe_allow_html=True)


def get_plotly_layout(theme_mode: ThemeMode = "dark") -> dict[str, Any]:
    """Return consistent Plotly layout defaults matching the active theme."""
    is_dark = theme_mode == "dark"
    text_color = "#F8FAFC" if is_dark else "#0F172A"
    muted_color = "#94A3B8" if is_dark else "#475569"
    grid_color = "rgba(148, 163, 184, 0.14)" if is_dark else "rgba(15, 23, 42, 0.08)"

    return {
        "template": "plotly_dark" if is_dark else "plotly_white",
        "paper_bgcolor": "rgba(0,0,0,0)",
        "plot_bgcolor": "rgba(0,0,0,0)",
        "font": {"family": "Inter, sans-serif", "color": text_color, "size": 13},
        "colorway": ["#6366F1", "#38BDF8", "#A78BFA", "#14B8A6", "#F59E0B"],
        "margin": {"l": 24, "r": 24, "t": 40, "b": 28},
        "xaxis": {
            "gridcolor": grid_color,
            "zerolinecolor": grid_color,
            "tickfont": {"color": muted_color},
        },
        "yaxis": {
            "gridcolor": grid_color,
            "zerolinecolor": grid_color,
            "tickfont": {"color": muted_color},
        },
    }
