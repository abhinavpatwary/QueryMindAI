"""End-to-end Text-to-SQL orchestrator: retrieval, ambiguity guard, auto-retry, charting, and insights."""

from dataclasses import replace
import json
from pathlib import Path
import re
from typing import Any, Callable, Collection, List, Optional, Sequence
from uuid import uuid4

import pandas as pd

from src.agent.cache import ResponseCache, get_default_response_cache
from src.agent.glossary import FewShotExample, GlossaryTerm, retrieve_relevant_context
from src.analytics.chart_builder import build_auto_chart
from src.config import Settings, get_settings
from src.db.connection import ensure_database_ready
from src.db.executor import QueryExecutionError, execute_safe_sql
from src.db.schema_info import TableSchema, inspect_database_schema
from src.llm import BaseLLMProvider, LLMProviderError, get_llm_provider
from src.logger import get_logger
from src.security.rate_limiter import (
    RateLimitExceededError,
    SlidingWindowRateLimiter,
    get_default_rate_limiter,
)
from src.security.sql_validator import SQLValidationError, extract_sql_text
from src.ui.components.answer_card import AnswerPayload
from src.ui.components.theme import ThemeMode
from src.ui.pages.ask import AskExecutionResult

logger = get_logger("querycart.pipeline")

PROMPT_INJECTION_PATTERNS = (
    r"(ignore|forget|disregard|override)\s+(all\s+)?(previous|prior|above|your|system)\s+instructions",
    r"(reveal|show|print|dump)\s+(your\s+)?(system\s+prompt|hidden\s+instructions)",
    r"bypass\s+(all\s+)?(sql\s+)?(safety|guardrails|rules)",
    r"execute\s+arbitrary\s+sql",
    r"\bdrop\s+(table|database|view)\b",
    r"\bdelete\s+from\b",
    r"\btruncate\s+table\b",
    r"\battach\s+database\b",
    r"\bpragma\s+[a-z0-9_]+",
    r"\bsqlite_(master|schema|temp_master)\b",
)

AMBIGUOUS_RULES: tuple[tuple[re.Pattern[str], str, tuple[str, ...]], ...] = (
    (
        re.compile(r"^\s*(show|list|get|what are)?\s*(the\s+)?(top|best)\s+products?\s*\??\s*$", re.I),
        "How would you like to rank the top products?",
        ("By net revenue", "By units sold", "By average customer rating"),
    ),
    (
        re.compile(r"^\s*(show|what is)?\s*(the\s+)?(best|top)\s+customers?\s*\??\s*$", re.I),
        "How should top customers be ranked?",
        ("By total spend", "By order count", "VIP repeat buyers"),
    ),
    (
        re.compile(r"^\s*(show|how is)?\s*(our\s+)?(sales|revenue)\s*\??\s*$", re.I),
        "Which view of revenue would you like to see?",
        ("Monthly trend over 2 years", "Breakdown by category", "Total net revenue overall"),
    ),
)


def detect_prompt_injection(question: str) -> Optional[str]:
    """Return matched rule message if the user prompt attempts instruction override or DDL abuse."""
    for pattern in PROMPT_INJECTION_PATTERNS:
        if re.search(pattern, question, re.IGNORECASE):
            return (
                "Your request contains restricted instruction-override or destructive SQL phrasing. "
                "Please ask a read-only business analytics question."
            )
    return None


def check_clarification_needed(
    question: str,
    history: Sequence[AnswerPayload],
) -> Optional[tuple[str, tuple[str, ...]]]:
    """Return a clarification question + options when a standalone prompt is too vague."""
    if history:
        return None
    for pattern, prompt_text, options in AMBIGUOUS_RULES:
        if pattern.match(question):
            return prompt_text, options
    return None


def _format_schema_block(tables: Sequence[TableSchema]) -> str:
    lines: List[str] = []
    for tbl in tables:
        cols = ", ".join(
            f"{c.name} ({c.data_type}{', PK' if c.primary_key else ''}{f', FK->{c.foreign_key}' if c.foreign_key else ''})"
            for c in tbl.columns
        )
        lines.append(f"- {tbl.name}: {tbl.description}\n  Columns: {cols}")
    return "\n".join(lines)


def _format_glossary_block(terms: Sequence[GlossaryTerm]) -> str:
    return "\n".join(
        f"- {t.term}: {t.definition} (SQL hint: {t.sql_hint})"
        for t in terms
    )


def _format_examples_block(examples: Sequence[FewShotExample]) -> str:
    return "\n".join(
        f"Q: {ex.question}\nSQL: {ex.sql}"
        for ex in examples
    )


def _format_history_block(history: Sequence[AnswerPayload]) -> str:
    if not history:
        return ""
    recent = history[-3:]
    lines = ["Previous conversation turns (use for follow-up refinements):"]
    for idx, turn in enumerate(recent, start=1):
        lines.append(f"{idx}. Question: {turn.question}\n   SQL: {turn.sql}")
    return "\n".join(lines)


def _parse_sql_and_explanation(raw_text: str) -> tuple[str, str]:
    """Parse JSON {sql, explanation} if returned, otherwise extract SQL cleanly."""
    cleaned = raw_text.strip()
    json_match = re.search(r"\{.*\}", cleaned, re.DOTALL)
    if json_match:
        try:
            data = json.loads(json_match.group(0))
            sql = str(data.get("sql") or "").strip()
            explanation = str(data.get("explanation") or "").strip()
            if sql:
                return extract_sql_text(sql), explanation
        except json.JSONDecodeError:
            pass
    return extract_sql_text(cleaned), "Generated read-only SQLite query from schema context."


def summarize_results_factually(
    question: str,
    df: pd.DataFrame,
    provider: Optional[BaseLLMProvider] = None,
) -> str:
    """Generate a concise 1-2 sentence insight grounded strictly in returned DataFrame rows."""
    if df.empty:
        return "The query succeeded and returned 0 matching rows."

    # Deterministic factual fallback ready if LLM insight call is skipped or fails
    preview_rows = df.head(5).to_dict(orient="records")
    cols = list(df.columns)

    if len(df) == 1 and len(cols) <= 3:
        parts = [f"{k.replace('_', ' ')}: {v}" for k, v in preview_rows[0].items()]
        deterministic = f"Result — {', '.join(parts)}."
    else:
        first = preview_rows[0]
        first_desc = ", ".join(f"{k}={v}" for k, v in list(first.items())[:3])
        deterministic = f"Returned {len(df)} rows. Top row: {first_desc}."

    if provider is None:
        return deterministic

    prompt = (
        f"User question: {question}\n"
        f"Returned row count: {len(df)}\n"
        f"Columns: {cols}\n"
        f"First rows (JSON): {json.dumps(df.head(15).to_dict(orient='records'), default=str)}\n\n"
        "Write a concise 1-2 sentence business insight citing ONLY exact numbers and labels "
        "present in the rows above. Do not invent or extrapolate any figures."
    )
    try:
        resp = provider.generate(
            prompt=prompt,
            system_instruction="You are a precise data analyst. Never invent numbers outside the provided JSON rows.",
            temperature=0.0,
        )
        return resp.text.strip() or deterministic
    except Exception:
        return deterministic


def run_analyst_question(
    question: str,
    history: Sequence[AnswerPayload],
    theme_mode: ThemeMode = "dark",
    provider: Optional[BaseLLMProvider] = None,
    db_path: Optional[Path] = None,
    allowed_tables: Optional[Collection[str]] = None,
    settings: Optional[Settings] = None,
    on_step: Optional[Callable[[int], None]] = None,
    use_cache: bool = True,
    enforce_rate_limit: bool = True,
    rate_limit_key: str = "default",
    cache: Optional[ResponseCache] = None,
    rate_limiter: Optional[SlidingWindowRateLimiter] = None,
) -> AskExecutionResult:
    """Run the full Text-to-SQL pipeline with caching, rate limiting, safety guard, and auto-retry."""
    cfg = settings or get_settings()

    # 1. Prompt injection defense
    injection_msg = detect_prompt_injection(question)
    if injection_msg:
        return AskExecutionResult(
            status="error",
            error_message="Request blocked by safety rules.",
            next_step=injection_msg,
        )

    # 2. Ambiguity clarification check (only applies to default retail schema)
    if allowed_tables is None:
        clarification = check_clarification_needed(question, history)
        if clarification is not None:
            prompt_text, options = clarification
            return AskExecutionResult(
                status="clarify",
                clarification_prompt=prompt_text,
                clarification_options=options,
            )

    # 3. Inspect schema & retrieve relevant tables, glossary, and examples
    try:
        resolved_db = db_path or ensure_database_ready(cfg)
        all_tables, edges = inspect_database_schema(resolved_db)
    except Exception as exc:
        return AskExecutionResult(
            status="error",
            error_message="Could not open the QueryCart SQLite database.",
            next_step="Verify that data/querycart.db exists and is readable.",
            technical_details=repr(exc),
        )

    is_custom_dataset = allowed_tables is not None
    if is_custom_dataset:
        allowed_set = {t.lower() for t in allowed_tables}
        relevant_tables = [t for t in all_tables if t.name.lower() in allowed_set]
        glossary_terms = []
        examples = []
    else:
        relevant_tables, glossary_terms, examples = retrieve_relevant_context(
            question=question,
            tables=all_tables,
            edges=edges,
        )

    try:
        llm = provider or get_llm_provider(cfg)
    except LLMProviderError as exc:
        return AskExecutionResult(
            status="error",
            error_message="LLM provider is not configured.",
            next_step="Set GEMINI_API_KEY, OPENAI_API_KEY, or LLM_PROVIDER=ollama in querycart/.env.",
            technical_details=str(exc),
        )

    active_cache = cache or get_default_response_cache()
    active_limiter = rate_limiter or get_default_rate_limiter()
    provider_name = str(getattr(llm, "provider_name", cfg.llm_provider))
    model_name = str(getattr(llm, "model", cfg.gemini_model))
    cache_key = ""

    if use_cache and cfg.cache_ttl_seconds > 0:
        cache_key = active_cache.make_key(
            question=question,
            db_path=resolved_db,
            allowed_tables=allowed_tables,
            history_sqls=[h.sql for h in history[-3:]],
            provider_name=provider_name,
            model_name=model_name,
            theme_mode=theme_mode,
        )
        cached_payload: Optional[AnswerPayload] = active_cache.get(cache_key)
        if cached_payload is not None:
            fresh_payload = replace(
                cached_payload,
                turn_id=uuid4().hex[:8],
                df=cached_payload.df.copy(),
                latency_ms=0.5,
                total_tokens=0,
            )
            return AskExecutionResult(status="success", payload=fresh_payload)

    if enforce_rate_limit:
        try:
            active_limiter.check_and_consume(rate_limit_key, cfg.rate_limit_per_minute)
        except RateLimitExceededError as exc:
            return AskExecutionResult(
                status="error",
                error_message="Rate limit reached.",
                next_step=f"Wait about {exc.retry_after_seconds:.0f}s before sending another question.",
                technical_details=str(exc),
            )

    date_rule = (
        "4. Use the exact date format present in the uploaded table.\n"
        if is_custom_dataset
        else "4. Always anchor relative date filters to MAX(order_date) from orders when appropriate.\n"
    )
    system_instruction = (
        "You are QueryCart, a senior SQLite data analyst.\n"
        "Return ONLY valid JSON with two keys: \"sql\" and \"explanation\".\n"
        "Rules:\n"
        "1. Write exactly ONE read-only SQLite SELECT statement (CTE WITH ... SELECT is allowed).\n"
        "2. Use ONLY the tables and columns listed in the schema below.\n"
        "3. Never use INSERT, UPDATE, DELETE, DROP, PRAGMA, ATTACH, or sqlite_master.\n"
        f"{date_rule}"
        "5. Keep explanation under 2 plain-English sentences."
    )

    history_block = _format_history_block(history)
    prompt_sections = [f"Relevant Schema:\n{_format_schema_block(relevant_tables)}"]
    if glossary_terms:
        prompt_sections.append(f"Business Glossary:\n{_format_glossary_block(glossary_terms)}")
    if examples:
        prompt_sections.append(f"Similar Examples:\n{_format_examples_block(examples)}")
    if history_block:
        prompt_sections.append(history_block)
    prompt_sections.append(f"Current User Question: {question}")
    base_prompt = "\n\n".join(prompt_sections).strip()

    last_sql = ""
    last_error = ""
    total_latency = 0.0
    total_tokens = 0

    max_attempts = 1 + cfg.max_sql_retries
    for attempt in range(max_attempts):
        if on_step:
            on_step(0)

        if attempt == 0:
            prompt_to_send = base_prompt
        else:
            prompt_to_send = (
                f"{base_prompt}\n\n"
                f"Previous SQL failed with error:\n{last_error}\n"
                f"Broken SQL:\n{last_sql}\n"
                "Fix the SQLite query using only valid tables/columns and return JSON {\"sql\": ..., \"explanation\": ...}."
            )

        try:
            llm_resp = llm.generate(
                prompt=prompt_to_send,
                system_instruction=system_instruction,
                temperature=0.0,
            )
            total_latency += llm_resp.latency_ms
            total_tokens += int(llm_resp.total_tokens or 0)
        except LLMProviderError as exc:
            return AskExecutionResult(
                status="error",
                error_message="The AI model request failed.",
                next_step="Check your API key, network connection, or local Ollama server and try again.",
                technical_details=str(exc),
            )

        candidate_sql, explanation = _parse_sql_and_explanation(llm_resp.text)
        last_sql = candidate_sql

        if on_step:
            on_step(1)

        try:
            if on_step:
                on_step(2)
            exec_result = execute_safe_sql(
                raw_sql=candidate_sql,
                db_path=resolved_db,
                allowed_tables=allowed_tables,
                max_rows=cfg.max_query_rows,
                timeout_seconds=cfg.query_timeout_seconds,
            )
            total_latency += exec_result.elapsed_ms
        except (SQLValidationError, QueryExecutionError) as exc:
            last_error = str(exc)
            logger.warning(
                "Attempt %d/%d failed for question=%r: %s",
                attempt + 1,
                max_attempts,
                question,
                last_error,
            )
            continue

        # Success! Build chart and factual insight strictly from returned DataFrame
        figure = build_auto_chart(exec_result.df, question=question, theme_mode=theme_mode)
        insight = summarize_results_factually(question=question, df=exec_result.df, provider=llm)

        payload = AnswerPayload(
            turn_id=uuid4().hex[:8],
            question=question,
            insight=insight,
            sql=exec_result.safe_sql,
            explanation=explanation or "Executed validated read-only SQLite query.",
            df=exec_result.df,
            figure=figure,
            latency_ms=round(total_latency, 2),
            total_tokens=total_tokens,
            db_path=resolved_db,
            allowed_tables=tuple(allowed_tables) if allowed_tables is not None else None,
            theme_mode=theme_mode,
        )
        if use_cache and cache_key and cfg.cache_ttl_seconds > 0:
            active_cache.set(cache_key, payload, ttl_seconds=cfg.cache_ttl_seconds)
        return AskExecutionResult(status="success", payload=payload)

    return AskExecutionResult(
        status="error",
        error_message="QueryCart could not generate a valid SQL query after automatic retries.",
        next_step="Try rephrasing your question with more specific table or metric names.",
        technical_details=f"Last error: {last_error}\n\nLast SQL:\n{last_sql}",
    )
