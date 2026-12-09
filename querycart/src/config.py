"""Centralized, typed application configuration loaded from environment / .env."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Application settings sourced from environment variables and .env."""

    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # LLM Selection & Credentials
    llm_provider: Literal["gemini", "openai", "ollama"] = Field(default="gemini")

    gemini_api_key: str = Field(default="")
    gemini_model: str = Field(default="gemini-4-hydrogen")

    openai_api_key: str = Field(default="")
    openai_model: str = Field(default="gpt-4o-mini")

    ollama_base_url: str = Field(default="http://localhost:11434")
    ollama_model: str = Field(default="qwen2.5-coder:7b")

    # Storage & Guardrails
    database_path: str = Field(default="data/querycart.db")
    app_state_db_path: str = Field(default="data/querycart_state.db")
    max_query_rows: int = Field(default=500, ge=1, le=5000)
    query_timeout_seconds: float = Field(default=5.0, ge=0.5, le=60.0)
    max_sql_retries: int = Field(default=2, ge=0, le=5)

    # Runtime Controls
    llm_timeout_seconds: float = Field(default=30.0, ge=1.0, le=120.0)
    cache_ttl_seconds: int = Field(default=300, ge=0, le=86400)
    rate_limit_per_minute: int = Field(default=30, ge=1, le=1000)
    log_level: str = Field(default="INFO")

    def resolve_path(self, raw_path: str) -> Path:
        """Resolve relative paths against the QueryCart project root."""
        path = Path(raw_path)
        return path if path.is_absolute() else (PROJECT_ROOT / path)

    @property
    def resolved_database_path(self) -> Path:
        return self.resolve_path(self.database_path)

    @property
    def resolved_app_state_db_path(self) -> Path:
        return self.resolve_path(self.app_state_db_path)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
