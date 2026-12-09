"""Local Ollama provider adapter over HTTP /api/chat."""

import time
from typing import Any, Optional, Sequence

import httpx

from .base import BaseLLMProvider, LLMMessage, LLMProviderError, LLMResponse


class OllamaProvider(BaseLLMProvider):
    """Free local LLM adapter connecting to a running Ollama server."""

    provider_name = "ollama"

    def __init__(
        self,
        base_url: str = "http://localhost:11434",
        model: str = "qwen2.5-coder:7b",
        timeout_seconds: float = 30.0,
        client: Optional[httpx.Client] = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout_seconds = timeout_seconds
        self._client = client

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

        payload: dict[str, Any] = {
            "model": self.model,
            "messages": payload_messages,
            "stream": False,
            "options": {"temperature": temperature},
        }

        try:
            if self._client is not None:
                resp = self._client.post(f"{self.base_url}/api/chat", json=payload)
            else:
                with httpx.Client(timeout=self.timeout_seconds) as client:
                    resp = client.post(f"{self.base_url}/api/chat", json=payload)
            resp.raise_for_status()
            data = resp.json()
        except httpx.HTTPError as exc:
            raise LLMProviderError(
                f"Ollama request failed at {self.base_url}. Is `ollama serve` running? ({exc})"
            ) from exc
        except ValueError as exc:
            raise LLMProviderError(f"Ollama returned invalid JSON: {exc}") from exc

        latency_ms = (time.perf_counter() - start) * 1000.0
        text = ((data.get("message") or {}).get("content") or "").strip()
        if not text:
            raise LLMProviderError("Ollama returned an empty response.")

        prompt_tokens = int(data.get("prompt_eval_count") or 0)
        completion_tokens = int(data.get("eval_count") or 0)

        return LLMResponse(
            text=text,
            provider=self.provider_name,
            model=self.model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
            latency_ms=round(latency_ms, 2),
        )
