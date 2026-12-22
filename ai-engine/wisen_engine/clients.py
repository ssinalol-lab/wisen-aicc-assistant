"""sLLM(vLLM OpenAI 호환)·임베딩 클라이언트와 시험용 대역.

- LlmClient.chat_json: temperature 0, response_format json_object. 응답 본문의 첫 '{' ~ 마지막 '}' 를 JSON 으로 읽는다.
  실패(연결·시간 초과·5xx·JSON 아님)는 예외 대신 LlmResult(ok=False) 로 돌려 흐름이 fallback 을 고르게 한다.
- Embedder.embed: 64건씩 나눠 /v1/embeddings 호출, L2 정규화된 벡터(내적 = 코사인).
- HashEmbedder: 임베딩 서버가 없을 때(개발·시험) 쓰는 글자 n-gram 해시 벡터.
"""
from __future__ import annotations

import hashlib
import json
import logging
import math
import re
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable

import httpx

from .config import Settings

log = logging.getLogger("wisen.engine")
# httpx 기본 keep-alive 는 5초라 통화 사이에 연결이 끊겨 첫 호출마다 TLS 재연결(약 1초)이 생긴다
LIMITS = httpx.Limits(max_connections=32, max_keepalive_connections=16, keepalive_expiry=300)


@dataclass
class LlmResult:
    ok: bool
    data: dict | None
    ms: int
    error: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0


def parse_json(text: str) -> dict | None:
    if not text:
        return None
    s, e = text.find("{"), text.rfind("}")
    if s < 0 or e <= s:
        return None
    try:
        v = json.loads(text[s:e + 1])
        return v if isinstance(v, dict) else None
    except json.JSONDecodeError:
        return None


class Breaker:
    """연속 n회 실패하면 open_ms 동안 호출을 막는다 (백엔드 Breaker 와 같은 규칙)."""

    def __init__(self, name: str, n: int = 3, open_s: float = 30):
        self.name, self.n, self.open_s = name, n, open_s
        self.fails, self.until = 0, 0.0
        self.lock = threading.Lock()

    def allow(self) -> bool:
        return time.monotonic() >= self.until

    def ok(self):
        with self.lock:
            self.fails = 0

    def fail(self):
        with self.lock:
            self.fails += 1
            if self.fails >= self.n:
                self.until = time.monotonic() + self.open_s
                self.fails = 0
                log.warning("breaker %s open %ss", self.name, self.open_s)

    def state(self) -> str:
        return "open" if not self.allow() else "closed"


class LlmClient:
    def __init__(self, s: Settings):
        self.s = s
        self.http = httpx.Client(base_url=s.llm_base_url.rstrip("/"), limits=LIMITS, headers={"Authorization": f"Bearer {s.llm_api_key}"} if s.llm_api_key else {})
        self.sem = threading.Semaphore(max(1, s.llm_concurrency))
        self.breaker = Breaker("llm")
        self.model = s.llm_model
        self._health = (0.0, "unknown")

    def chat_json(self, task: str, system: str, user: str, max_tokens: int, timeout: float, model: str | None = None) -> LlmResult:
        t0 = time.monotonic()
        if not self.breaker.allow():
            return LlmResult(False, None, 0, "breaker_open")
        msgs = [{"role": "user", "content": system + "\n\n" + user}] if self.s.llm_system_as_user else [
            {"role": "system", "content": system}, {"role": "user", "content": user}]
        body = {"model": model or self.model, "temperature": 0, "max_tokens": max_tokens,
                "response_format": {"type": "json_object"}, "messages": msgs}
        try:
            with self.sem:
                r = self.http.post("/chat/completions", json=body, timeout=httpx.Timeout(timeout, connect=min(3.0, timeout)))
            ms = int((time.monotonic() - t0) * 1000)
            if r.status_code >= 400:
                self.breaker.fail()
                log.warning("llm %s http %s %sms", task, r.status_code, ms)
                return LlmResult(False, None, ms, f"http_{r.status_code}")
            j = r.json()
            content = j["choices"][0]["message"].get("content") or ""
            u = j.get("usage") or {}
            data = parse_json(content)
            self.breaker.ok()
            log.info("llm %s %sms in=%s out=%s json=%s", task, ms, u.get("prompt_tokens"), u.get("completion_tokens"), data is not None)
            return LlmResult(data is not None, data, ms, "" if data is not None else "not_json", u.get("prompt_tokens", 0), u.get("completion_tokens", 0))
        except (httpx.HTTPError, ValueError, KeyError, IndexError) as e:
            self.breaker.fail()
            ms = int((time.monotonic() - t0) * 1000)
            log.warning("llm %s fail %s %sms", task, type(e).__name__, ms)
            return LlmResult(False, None, ms, type(e).__name__)

    def health(self) -> str:
        at, v = self._health
        if time.monotonic() - at < 10:
            return v
        url = self.s.llm_health_url or re.sub(r"/v1/?$", "", self.s.llm_base_url.rstrip("/")) + "/health"
        try:
            v = "ok" if httpx.get(url, timeout=2).status_code == 200 else "down"
        except httpx.HTTPError:
            v = "down"
        self._health = (time.monotonic(), v)
        return v


class FakeLlm:
    """시험용: handler(task, system, user) -> dict | None."""

    def __init__(self, handler: Callable[[str, str, str], dict | None], model: str = "fake-llm"):
        self.handler, self.model, self.calls = handler, model, []
        self.breaker = Breaker("llm")

    def chat_json(self, task, system, user, max_tokens, timeout, model=None) -> LlmResult:
        self.calls.append((task, user))
        d = self.handler(task, system, user)
        return LlmResult(d is not None, d, 1, "" if d is not None else "fake_fail")

    def health(self) -> str:
        return "ok"


class NoLlm:
    model = ""
    breaker = Breaker("llm")

    def chat_json(self, *a, **k) -> LlmResult:
        return LlmResult(False, None, 0, "llm_off")

    def health(self) -> str:
        return "off"


def _norm(v: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


class Embedder:
    def __init__(self, s: Settings):
        self.s = s
        h = {}
        if s.emb_api_key:
            h = {"Authorization": f"Bearer {s.emb_api_key}"} if s.emb_key_header.lower() == "authorization" else {s.emb_key_header: s.emb_api_key}
        self.http = httpx.Client(base_url=s.emb_base_url.rstrip("/"), headers=h, limits=LIMITS)
        self.dim, self.model = s.emb_dim, s.emb_model
        self.breaker = Breaker("embedding")

    def embed(self, texts: list[str], timeout: float | None = None, soft: bool = False) -> list[list[float]]:
        """soft=True: 부가 기능(감정 흐름)용. 짧은 제한 시간 초과가 차단기를 열지 않게 한다."""
        out: list[list[float]] = []
        for i in range(0, len(texts), self.s.emb_batch):
            part = [t[: self.s.emb_max_chars] or " " for t in texts[i:i + self.s.emb_batch]]
            try:
                r = self.http.post("/embeddings", json={"model": self.model, "input": part}, timeout=timeout or max(self.s.emb_timeout, 2 + len(part) * 0.3))
                r.raise_for_status()
            except httpx.HTTPError:
                if not soft:
                    self.breaker.fail()
                raise
            self.breaker.ok()
            data = sorted(r.json()["data"], key=lambda x: x["index"])
            out.extend(_norm(d["embedding"]) for d in data)
        return out


class HashEmbedder:
    """글자 1~3-gram 해시 벡터 (임베딩 서버 없이 개발·시험할 때)."""

    def __init__(self, dim: int = 512):
        self.dim, self.model = dim, "hash-ngram"
        self.breaker = Breaker("embedding")

    def embed(self, texts: list[str], timeout: float | None = None, soft: bool = False) -> list[list[float]]:
        out = []
        for t in texts:
            v = [0.0] * self.dim
            s = re.sub(r"\s+", " ", t.lower())
            for n in (1, 2, 3):
                for k in range(len(s) - n + 1):
                    g = s[k:k + n]
                    if g.strip():
                        h = int(hashlib.md5(g.encode()).hexdigest()[:8], 16)
                        v[h % self.dim] += 1.0 if n > 1 else 0.3
            out.append(_norm(v))
        return out


def make_llm(s: Settings) -> Any:
    return LlmClient(s) if s.llm_on else NoLlm()


def make_embedder(s: Settings) -> Any:
    return Embedder(s) if s.emb_on else HashEmbedder()
