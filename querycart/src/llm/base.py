"""Abstract base classes and shared response contracts for LLM providers."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Literal, Optional, Sequence


class LLMProviderError(RuntimeError):
    """Raised when an LLM provider request fails or is misconfigured."""


@dataclass(frozen=True)
class LLMMessage:
    """Single message in a provider-agnostic conversation."""

    role: Literal["system", "user", "assistant"]
    content: str


@dataclass(frozen=True)
class LLMResponse:
    """Normalized LLM output with token and latency telemetry."""

    text: str
    provider: str
    model: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    latency_ms: float = 0.0


class BaseLLMProvider(ABC):
    """Uniform interface implemented by Gemini, OpenAI, and Ollama adapters."""

    provider_name: str = "base"

    @abstractmethod
    def generate(
        self,
        prompt: str,
        system_instruction: Optional[str] = None,
        temperature: float = 0.0,
        messages: Optional[Sequence[LLMMessage]] = None,
    ) -> LLMResponse:
        """Generate a text completion from a prompt or message sequence."""
