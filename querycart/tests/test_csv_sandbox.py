"""Tests for Module 6: Isolated CSV Upload Q&A Sandbox and Ask integration."""

import json
from pathlib import Path
from typing import List, Optional, Sequence

import pytest
from streamlit.testing.v1 import AppTest

from src.agent.pipeline import run_analyst_question
from src.db.csv_sandbox import (
    MAX_CSV_BYTES,
    CSVSandboxError,
    ingest_csv_to_sandbox,
)
from src.llm.base import BaseLLMProvider, LLMMessage, LLMResponse

PROJECT_ROOT = Path(__file__).resolve().parent.parent


class ScriptedCSVProvider(BaseLLMProvider):
    provider_name = "mock"

    def __init__(self, responses: Sequence[str]) -> None:
        self._responses = list(responses)
        self.prompts: List[str] = []

    def generate(
        self,
        prompt: str,
        system_instruction: Optional[str] = None,
        temperature: float = 0.0,
        messages: Optional[Sequence[LLMMessage]] = None,
    ) -> LLMResponse:
        self.prompts.append(prompt)
        text = self._responses.pop(0) if self._responses else ""
        return LLMResponse(
            text=text,
            provider="mock",
            model="mock-v1",
            prompt_tokens=20,
            completion_tokens=10,
            total_tokens=30,
            latency_ms=8.0,
        )


def test_ingest_csv_normalizes_identifiers_and_isolates_db(tmp_path: Path) -> None:
    csv_text = (
        "123Region,Order Date,Order Date,Total ($)\n"
        "North,2026-01-01,2026-01-02,150.50\n"
        "South,2026-01-03,2026-01-04,299.25\n"
    ).encode("utf-8")

    session = ingest_csv_to_sandbox(
        csv_bytes=csv_text,
        filename="Q1 Regional Sales!.csv",
        sandbox_dir=tmp_path,
    )
    assert session.db_path.parent == tmp_path
    assert session.table_name == "q1_regional_sales"
    assert session.row_count == 2
    assert session.columns == ("t_123region", "order_date", "order_date_1", "total")
    assert "total" in session.numeric_columns
    assert len(session.sample_questions) >= 2


def test_ingest_csv_rejects_empty_and_oversized(tmp_path: Path) -> None:
    with pytest.raises(CSVSandboxError):
        ingest_csv_to_sandbox(b"", "empty.csv", sandbox_dir=tmp_path)

    with pytest.raises(CSVSandboxError):
        ingest_csv_to_sandbox(b"col_a,col_b\n", "headers_only.csv", sandbox_dir=tmp_path)

    with pytest.raises(CSVSandboxError):
        ingest_csv_to_sandbox(b"x" * (MAX_CSV_BYTES + 1), "huge.csv", sandbox_dir=tmp_path)


def test_pipeline_queries_csv_sandbox_and_enforces_table_allowlist(tmp_path: Path) -> None:
    csv_bytes = (
        "region,spend\n"
        "West,420.0\n"
        "East,180.0\n"
        "West,80.0\n"
    ).encode("utf-8")
    session = ingest_csv_to_sandbox(csv_bytes, "campaigns.csv", sandbox_dir=tmp_path)

    # Disallowed retail table attempt must be rejected by SQL validator even in CSV mode
    bad_provider = ScriptedCSVProvider([
        json.dumps({"sql": "SELECT * FROM orders;", "explanation": "Wrong table"}),
        json.dumps({"sql": "SELECT * FROM orders;", "explanation": "Wrong table"}),
        json.dumps({"sql": "SELECT * FROM orders;", "explanation": "Wrong table"}),
    ])
    blocked = run_analyst_question(
        question="Show orders",
        history=[],
        provider=bad_provider,
        db_path=session.db_path,
        allowed_tables=(session.table_name,),
    )
    assert blocked.status == "error"
    assert "not in the allowed schema tables" in blocked.technical_details

    # Valid query against uploaded CSV table executes cleanly
    good_provider = ScriptedCSVProvider([
        json.dumps({
            "sql": f"SELECT region, SUM(spend) AS total_spend FROM {session.table_name} GROUP BY region ORDER BY total_spend DESC;",
            "explanation": "Aggregates campaign spend by region.",
        }),
        "West recorded $500.00 in spend compared to $180.00 in East.",
    ])
    ok = run_analyst_question(
        question="Total spend by region?",
        history=[],
        provider=good_provider,
        db_path=session.db_path,
        allowed_tables=(session.table_name,),
    )
    assert ok.status == "success"
    assert ok.payload is not None
    assert ok.payload.allowed_tables == (session.table_name,)
    assert ok.payload.df.iloc[0]["region"] == "West"
    assert ok.payload.df.iloc[0]["total_spend"] == 500.0
    assert "orders" not in good_provider.prompts[0].lower()


def test_ask_page_shows_active_csv_sandbox_banner(tmp_path: Path) -> None:
    csv_bytes = b"channel,clicks\nSearch,120\nSocial,85\n"
    session = ingest_csv_to_sandbox(csv_bytes, "ads.csv", sandbox_dir=tmp_path)

    def _csv_ask_app() -> None:
        from pathlib import Path
        import sys
        import streamlit as st

        root = Path.cwd() / "querycart" if (Path.cwd() / "querycart").exists() else Path.cwd()
        if str(root) not in sys.path:
            sys.path.insert(0, str(root))

        from src.ui.pages.ask import render_ask_page

        render_ask_page(theme_mode="dark")

    at = AppTest.from_function(_csv_ask_app, default_timeout=15)
    at.session_state["csv_sandbox"] = session
    at.run()
    assert not at.exception
    rendered_html = "\n".join(m.value for m in at.markdown)
    assert "Active CSV Sandbox" in rendered_html
    assert "ads.csv" in rendered_html
    assert "Use Retail DB" in [b.label for b in at.button]

    # Clicking Use Retail DB restores retail sample questions
    next(b for b in at.button if b.label == "Use Retail DB").click().run()
    assert not at.exception
    assert at.session_state["csv_sandbox"] is None
