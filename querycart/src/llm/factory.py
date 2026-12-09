"""Factory for instantiating the configured LLM provider."""

from typing import Optional

from src.config import Settings, get_settings

from .base import BaseLLMProvider, LLMProviderError
from .gemini_provider import GeminiProvider
from .ollama_provider import OllamaProvider
from .openai_provider import OpenAIProvider


def get_llm_provider(
    settings: Optional[Settings] = None,
    provider_override: Optional[str] = None,
) -> BaseLLMProvider:
    """Instantiate Gemini, OpenAI, or Ollama based on .env settings."""
    cfg = settings or get_settings()
    chosen = (provider_override or cfg.llm_provider).strip().lower()

    if chosen == "gemini":
        return GeminiProvider(
            api_key=cfg.gemini_api_key,
            model=cfg.gemini_model,
        )
    if chosen == "openai":
        return OpenAIProvider(
            api_key=cfg.openai_api_key,
            model=cfg.openai_model,
            timeout_seconds=cfg.llm_timeout_seconds,
        )
    if chosen == "ollama":
        return OllamaProvider(
            base_url=cfg.ollama_base_url,
            model=cfg.ollama_model,
            timeout_seconds=cfg.llm_timeout_seconds,
        )

    raise LLMProviderError(
        f"Unsupported LLM_PROVIDER '{chosen}'. Expected 'gemini', 'openai', or 'ollama'."
    )
