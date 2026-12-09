"""Unit tests for configuration loading and swappable LLM adapters."""

from types import SimpleNamespace

import httpx
import pytest

from src.config import Settings
from src.llm import LLMMessage, LLMProviderError, get_llm_provider
from src.llm.gemini_provider import GeminiProvider
from src.llm.ollama_provider import OllamaProvider
from src.llm.openai_provider import OpenAIProvider


def test_settings_defaults_and_path_resolution() -> None:
    settings = Settings(_env_file=None)
    assert settings.llm_provider == "gemini"
    assert settings.gemini_model == "gemini-4-hydrogen"
    assert settings.max_query_rows == 500
    assert settings.resolved_database_path.name == "querycart.db"


def test_factory_rejects_unknown_provider() -> None:
    settings = Settings(_env_file=None)
    with pytest.raises(LLMProviderError, match="Unsupported LLM_PROVIDER"):
        get_llm_provider(settings=settings, provider_override="unknown_llm")


def test_gemini_missing_key_raises_clear_error() -> None:
    settings = Settings(_env_file=None, llm_provider="gemini", gemini_api_key="")
    with pytest.raises(LLMProviderError, match="GEMINI_API_KEY is missing"):
        get_llm_provider(settings=settings)


def test_openai_missing_key_raises_clear_error() -> None:
    settings = Settings(_env_file=None, llm_provider="openai", openai_api_key="")
    with pytest.raises(LLMProviderError, match="OPENAI_API_KEY is missing"):
        get_llm_provider(settings=settings)


def test_gemini_provider_normalizes_response() -> None:
    class FakeModels:
        def generate_content(self, model, contents, config):
            assert model == "gemini-4-hydrogen"
            assert config.system_instruction == "You are a SQL assistant."
            return SimpleNamespace(
                text="SELECT COUNT(*) FROM orders;",
                usage_metadata=SimpleNamespace(
                    prompt_token_count=42,
                    candidates_token_count=10,
                    total_token_count=52,
                ),
            )

    fake_client = SimpleNamespace(models=FakeModels())
    provider = GeminiProvider(api_key="test-key", model="gemini-4-hydrogen", client=fake_client)
    res = provider.generate(
        prompt="How many orders?",
        system_instruction="You are a SQL assistant.",
    )

    assert res.provider == "gemini"
    assert res.model == "gemini-4-hydrogen"
    assert res.text == "SELECT COUNT(*) FROM orders;"
    assert res.prompt_tokens == 42
    assert res.completion_tokens == 10
    assert res.total_tokens == 52
    assert res.latency_ms >= 0.0


def test_openai_provider_normalizes_response() -> None:
    class FakeCompletions:
        def create(self, model, messages, temperature):
            assert model == "gpt-4o-mini"
            assert messages[0] == {"role": "system", "content": "Be concise."}
            assert messages[-1] == {"role": "user", "content": "Total sales?"}
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="SELECT 1;"))],
                usage=SimpleNamespace(prompt_tokens=20, completion_tokens=5, total_tokens=25),
            )

    fake_client = SimpleNamespace(chat=SimpleNamespace(completions=FakeCompletions()))
    provider = OpenAIProvider(api_key="sk-test", model="gpt-4o-mini", client=fake_client)
    res = provider.generate(prompt="Total sales?", system_instruction="Be concise.")

    assert res.provider == "openai"
    assert res.text == "SELECT 1;"
    assert res.total_tokens == 25


def test_ollama_provider_mock_http_chat() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/chat"
        return httpx.Response(
            200,
            json={
                "message": {"role": "assistant", "content": "SELECT * FROM customers LIMIT 5;"},
                "prompt_eval_count": 30,
                "eval_count": 12,
            },
        )

    transport = httpx.MockTransport(handler)
    client = httpx.Client(transport=transport)
    provider = OllamaProvider(
        base_url="http://localhost:11434",
        model="qwen2.5-coder:7b",
        client=client,
    )
    res = provider.generate(
        prompt="Show 5 customers",
        system_instruction="Return SQL only.",
        messages=[LLMMessage(role="user", content="Previous context")],
    )

    assert res.provider == "ollama"
    assert res.model == "qwen2.5-coder:7b"
    assert res.text == "SELECT * FROM customers LIMIT 5;"
    assert res.prompt_tokens == 30
    assert res.completion_tokens == 12
    assert res.total_tokens == 42


def test_factory_returns_ollama_without_api_key() -> None:
    settings = Settings(_env_file=None, llm_provider="ollama")
    provider = get_llm_provider(settings=settings)
    assert isinstance(provider, OllamaProvider)
