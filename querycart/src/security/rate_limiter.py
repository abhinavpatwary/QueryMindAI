"""Thread-safe sliding-window rate limiter protecting LLM endpoints from burst abuse."""

from collections import defaultdict, deque
import threading
import time
from typing import Callable, Deque, Dict


class RateLimitExceededError(RuntimeError):
    """Raised when a caller exceeds the configured requests-per-minute quota."""

    def __init__(self, retry_after_seconds: float, limit: int) -> None:
        self.retry_after_seconds = max(0.1, round(retry_after_seconds, 1))
        self.limit = limit
        super().__init__(
            f"Rate limit exceeded ({limit} requests per window). Retry after {self.retry_after_seconds}s."
        )


class SlidingWindowRateLimiter:
    """In-memory sliding-window rate limiter keyed by session/client identifier."""

    def __init__(
        self,
        window_seconds: float = 60.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._window_seconds = float(window_seconds)
        self._clock = clock
        self._lock = threading.Lock()
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)

    def check_and_consume(self, key: str, limit: int) -> int:
        """Consume one slot for `key` if below `limit`, else raise RateLimitExceededError."""
        if limit <= 0:
            return 0

        now = self._clock()
        cutoff = now - self._window_seconds

        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= limit:
                retry_after = max(0.1, (bucket[0] + self._window_seconds) - now)
                raise RateLimitExceededError(retry_after_seconds=retry_after, limit=limit)

            bucket.append(now)
            return limit - len(bucket)

    def clear(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._buckets.clear()
            else:
                self._buckets.pop(key, None)


_DEFAULT_LIMITER = SlidingWindowRateLimiter()


def get_default_rate_limiter() -> SlidingWindowRateLimiter:
    """Return the shared application rate limiter."""
    return _DEFAULT_LIMITER
