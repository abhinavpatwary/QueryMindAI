"""Thread-safe TTL + bounded LRU cache for repeated analyst queries."""

from collections import OrderedDict
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import threading
import time
from typing import Any, Callable, Collection, Optional, Sequence


@dataclass
class _CacheEntry:
    value: Any
    expires_at: float


class ResponseCache:
    """Bounded TTL response cache keyed by normalized question, schema, and provider."""

    def __init__(
        self,
        max_entries: int = 128,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._max_entries = max(1, max_entries)
        self._clock = clock
        self._lock = threading.Lock()
        self._store: OrderedDict[str, _CacheEntry] = OrderedDict()

    @staticmethod
    def make_key(
        question: str,
        db_path: Path,
        allowed_tables: Optional[Collection[str]],
        history_sqls: Sequence[str],
        provider_name: str,
        model_name: str,
        theme_mode: str,
    ) -> str:
        db_stat = db_path.stat().st_mtime_ns if db_path.exists() else 0
        payload = {
            "q": " ".join(question.strip().lower().split()),
            "db": str(db_path.resolve()),
            "db_mtime": db_stat,
            "tables": sorted(t.lower() for t in allowed_tables) if allowed_tables else None,
            "history": list(history_sqls[-3:]),
            "provider": provider_name,
            "model": model_name,
            "theme": theme_mode,
        }
        raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(raw).hexdigest()

    def get(self, key: str) -> Optional[Any]:
        now = self._clock()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            if now >= entry.expires_at:
                del self._store[key]
                return None
            self._store.move_to_end(key)
            return entry.value

    def set(self, key: str, value: Any, ttl_seconds: int) -> None:
        if ttl_seconds <= 0:
            return
        expires_at = self._clock() + float(ttl_seconds)
        with self._lock:
            self._store[key] = _CacheEntry(value=value, expires_at=expires_at)
            self._store.move_to_end(key)
            while len(self._store) > self._max_entries:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._store)


_DEFAULT_CACHE = ResponseCache()


def get_default_response_cache() -> ResponseCache:
    """Return shared TTL response cache."""
    return _DEFAULT_CACHE
