"""Google Gemini provider adapter using the official google-genai SDK."""

import time
from typing import Any, Optional, Sequence

from google import genai
from google.genai import types

from .base import BaseLLMProvider, LLMMessage, LLMProviderError, LLMResponse


class GeminiProvider(BaseLLMProvider):
    """Adapter for Google Gemini models via google-genai."""

    provider_name = "gemini"

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-4-hydrogen",
        client: Optional[Any] = None,
    ) -> None:
        cleaned_key = api_key.strip()
        if client is None and (not cleaned_key or cleaned_key == "your_gemini_api_key_here"):
            raise LLMProviderError(
                "GEMINI_API_KEY is missing. Set a valid key in .env or switch LLM_PROVIDER=ollama."
            )
        self.model = model
        self._client = client or genai.Client(
            api_key=cleaned_key,
            http_options={"headers": {"User-Agent": "aistudio-build"}},
        )

    def generate(
        self,
        prompt: str,
        system_instruction: Optional[str] = None,
        temperature: float = 0.0,
        messages: Optional[Sequence[LLMMessage]] = None,
    ) -> LLMResponse:
        start = time.perf_counter()
        contents = self._build_contents(prompt, messages)
        config_kwargs: dict[str, Any] = {}
        if system_instruction:
            config_kwargs["system_instruction"] = system_instruction

        # Gemini 4 series models manage reasoning natively without legacy sampling overrides.
        if not self.model.startswith("gemini-4"):
            config_kwargs["temperature"] = temperature

        config = types.GenerateContentConfig(**config_kwargs) if config_kwargs else None

        try:
            response = self._client.models.generate_content(
                model=self.model,
                contents=contents,
                config=config,
            )
        except Exception as exc:
            raise LLMProviderError(f"Gemini request failed: {exc}") from exc

        latency_ms = (time.perf_counter() - start) * 1000.0
        text = (getattr(response, "text", None) or "").strip()
        if not text:
            raise LLMProviderError("Gemini returned an empty response.")

        usage = getattr(response, "usage_metadata", None)
        prompt_tokens = int(getattr(usage, "prompt_token_count", 0) or 0)
        completion_tokens = int(getattr(usage, "candidates_token_count", 0) or 0)
        total_tokens = int(
            getattr(usage, "total_token_count", 0) or (prompt_tokens + completion_tokens)
        )

        return LLMResponse(
            text=text,
            provider=self.provider_name,
            model=self.model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            latency_ms=round(latency_ms, 2),
        )

    @staticmethod
    def _build_contents(
        prompt: str,
        messages: Optional[Sequence[LLMMessage]],
    ) -> Any:
        if not messages:
            return prompt

        formatted: list[dict[str, Any]] = []
        for msg in messages:
            if msg.role == "system":
                continue
            role = "model" if msg.role == "assistant" else "user"
            formatted.append({"role": role, "parts": [{"text": msg.content}]})
        if prompt:
            formatted.append({"role": "user", "parts": [{"text": prompt}]})
        return formatted
