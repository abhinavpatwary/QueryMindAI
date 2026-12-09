"""OpenAI provider adapter using the official openai SDK."""

import time
from typing import Any, Optional, Sequence

from openai import OpenAI

from .base import BaseLLMProvider, LLMMessage, LLMProviderError, LLMResponse


class OpenAIProvider(BaseLLMProvider):
    """Adapter for OpenAI Chat Completions models."""

    provider_name = "openai"

    def __init__(
        self,
        api_key: str,
        model: str = "gpt-4o-mini",
        timeout_seconds: float = 30.0,
        client: Optional[Any] = None,
    ) -> None:
        cleaned_key = api_key.strip()
        if client is None and (not cleaned_key or cleaned_key == "your_openai_api_key_here"):
            raise LLMProviderError(
                "OPENAI_API_KEY is missing. Set a valid key in .env or switch LLM_PROVIDER."
            )
        self.model = model
        self._client = client or OpenAI(api_key=cleaned_key, timeout=timeout_seconds)

    def generate(
        self,
        prompt: str,
        system_instruction: Optional[str] = None,
        temperature: float = 0.0,
        messages: Optional[Sequence[LLMMessage]] = None,
    ) -> LLMResponse:
        start = time.perf_counter()
        payload_messages: list[dict[str, str]] = []

        if system_instruction:
            payload_messages.append({"role": "system", "content": system_instruction})

        if messages:
            for msg in messages:
                payload_messages.append({"role": msg.role, "content": msg.content})

        if prompt:
            payload_messages.append({"role": "user", "content": prompt})

        try:
            response = self._client.chat.completions.create(
                model=self.model,
                messages=payload_messages,
                temperature=temperature,
            )
        except Exception as exc:
            raise LLMProviderError(f"OpenAI request failed: {exc}") from exc

        latency_ms = (time.perf_counter() - start) * 1000.0
        choices = getattr(response, "choices", None) or []
        content = ""
        if choices:
            content = (getattr(choices[0].message, "content", None) or "").strip()

        if not content:
            raise LLMProviderError("OpenAI returned an empty response.")

        usage = getattr(response, "usage", None)
        prompt_tokens = int(getattr(usage, "prompt_tokens", 0) or 0)
        completion_tokens = int(getattr(usage, "completion_tokens", 0) or 0)
        total_tokens = int(
            getattr(usage, "total_tokens", 0) or (prompt_tokens + completion_tokens)
        )

        return LLMResponse(
            text=content,
            provider=self.provider_name,
            model=self.model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            latency_ms=round(latency_ms, 2),
        )
