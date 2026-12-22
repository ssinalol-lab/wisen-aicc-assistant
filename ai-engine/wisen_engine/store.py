"""지식 저장소: KMS 문서·상담유형·업무용어를 들고, 청크를 임베딩해 Qdrant 에 넣고, 하이브리드(벡터+키워드) 검색을 한다.

- 원천: WiseN 백엔드(/api/v1/kms, /api/v1/consult-types, /api/v1/keywords/effective) 또는 KMS_FILE(JSON).
- 청크 id = kms_no*1000 + 순번. payload 의 hash 가 같으면 다시 임베딩하지 않는다(재시작 시 재사용).
- 점수 = alpha × 벡터 코사인 + (1-alpha) × 키워드(BM25, 최고점 1 로 정규화). 문서 점수는 청크 최고점.
"""
from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import threading
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Any

import httpx
from qdrant_client import QdrantClient, models

from . import text as T
from .config import Settings

log = logging.getLogger("wisen.engine")
NO = re.compile(r"#(\d{1,4})")


@dataclass
class Doc:
    n: int
    title: str
    answer: str
    path: str = ""
    code: str = ""
    channel: str = ""
    date: str = ""
    dup: list[int] = field(default_factory=list)
    conflict: str = ""


@dataclass
class CType:
    code: str
    large: str
    middle: str
    small: str
    kms: int = 0

    @property
    def path(self) -> str:
        return f"{self.large} > {self.middle} > {self.small}"


@dataclass
class Chunk:
    id: int
    n: int
    text: str
    toks: Counter


@dataclass
class Hit:
    doc: Doc
    score: float
    vec: float
    kw: float
    chunk: str


def _hash(s: str) -> str:
    return hashlib.sha1(s.encode()).hexdigest()[:16]


def doc_hash(d: "Doc") -> str:
    """사전 처리 결과가 지금 본문 기준인지 확인용 (프로세스가 바뀌어도 같은 값)."""
    return _hash(d.title + "\u0001" + d.answer)


class Source:
    """백엔드 또는 파일에서 KMS·유형·용어를 읽는다."""

    def __init__(self, s: Settings):
        self.s = s

    def _get(self, path: str) -> Any:
        h = {"X-User-Id": self.s.backend_user}
        if self.s.backend_token:
            h["Authorization"] = f"Bearer {self.s.backend_token}"
        r = httpx.get(self.s.backend_url.rstrip("/") + path, headers=h, timeout=20)
        r.raise_for_status()
        return r.json()

    def load(self) -> tuple[list[Doc], list[CType], list[str]]:
        if self.s.kms_file:
            with open(self.s.kms_file, encoding="utf-8") as f:
                j = json.load(f)
            return [self._doc(x) for x in j.get("kms", [])], [self._type(x) for x in j.get("types", [])], list(j.get("terms", []))
        docs = [self._doc(x) for x in self._get("/api/v1/kms")]  # 업무지식(doc)·FAQ(faq) 모두
        types = [self._type(x) for x in self._get("/api/v1/consult-types")]
        try:
            terms = [t["word"] for t in self._get("/api/v1/keywords/effective").get("terms", [])]
        except (httpx.HTTPError, KeyError, ValueError):
            terms = []
        return docs, types, terms

    def one(self, n: int) -> Doc | None:
        if self.s.kms_file:
            return next((d for d in self.load()[0] if d.n == n), None)
        try:
            return self._doc(self._get(f"/api/v1/kms/{n}"))
        except httpx.HTTPStatusError as e:
            if e.response.status_code == 404:
                return None
            raise

    @staticmethod
    def _doc(x: dict) -> Doc:
        return Doc(int(x["n"]), x.get("title", ""), x.get("answer", ""), x.get("path", ""), x.get("code", ""), x.get("channel", ""),
                   x.get("date", "") or "", [int(v) for v in x.get("dup") or []], x.get("conflict", "") or "")

    @staticmethod
    def _type(x: dict) -> CType:
        return CType(x["code"], x.get("large", ""), x.get("middle", ""), x.get("small", ""), int(x.get("kmsCount", 0) or 0))


class KnowledgeStore:
    def __init__(self, s: Settings, embedder, source: Source | None = None):
        self.s, self.emb = s, embedder
        self.source = source or Source(s)
        self.docs: dict[int, Doc] = {}
        self.types: list[CType] = []
        self.type_vecs: list[list[float]] = []
        self.terms: list[str] = []
        self.chunks: dict[int, Chunk] = {}
        self.df: Counter = Counter()
        self.avgdl = 1.0
        self.meta: dict[int, dict] = {}  # 사전 처리 결과 kms_no -> IndexResult dict
        self.lock = threading.RLock()
        self.ready = False
        self.last_sync = 0.0
        if s.qdrant_url:
            self.q = QdrantClient(url=s.qdrant_url, api_key=s.qdrant_api_key or None, timeout=10)
        elif s.qdrant_path == ":memory:":
            self.q = QdrantClient(location=":memory:")
        else:
            os.makedirs(s.qdrant_path, exist_ok=True)
            self.q = QdrantClient(path=s.qdrant_path)
        self.meta_file = None if s.qdrant_path == ":memory:" or s.qdrant_url else os.path.join(s.qdrant_path, "index-meta.json")
        if self.meta_file and os.path.exists(self.meta_file):
            with open(self.meta_file, encoding="utf-8") as f:
                self.meta = {int(k): v for k, v in json.load(f).items()}

    # ---------- 적재 ----------
    def _ensure(self, dim: int) -> None:
        c = self.s.collection
        if self.q.collection_exists(c):
            info = self.q.get_collection(c)
            size = info.config.params.vectors.size if hasattr(info.config.params.vectors, "size") else None
            if size == dim:
                return
            self.q.delete_collection(c)
        self.q.create_collection(c, vectors_config=models.VectorParams(size=dim, distance=models.Distance.COSINE))

    def sync(self) -> dict:
        """원천 전체를 읽어 바뀐 청크만 다시 임베딩한다."""
        t0 = time.monotonic()
        docs, types, terms = self.source.load()
        with self.lock:
            self.docs = {d.n: d for d in docs}
            self.types, self.terms = types, terms
            self.type_vecs = self.emb.embed([f"{t.path} {t.small}" for t in types]) if types else []
            n_emb = self._reindex(list(self.docs.values()), full=True)
            self.ready, self.last_sync = True, time.time()
        r = {"docs": len(self.docs), "chunks": len(self.chunks), "embedded": n_emb, "types": len(types), "terms": len(terms), "ms": int((time.monotonic() - t0) * 1000)}
        log.info("sync %s", r)
        return r

    def upsert(self, d: Doc) -> int:
        with self.lock:
            self.docs[d.n] = d
            return self._reindex([d], full=False)

    def delete(self, n: int) -> bool:
        with self.lock:
            had = self.docs.pop(n, None) is not None
            ids = [cid for cid, c in self.chunks.items() if c.n == n]
            for cid in ids:
                self._drop_chunk(cid)
            if ids:
                self.q.delete(self.s.collection, points_selector=models.PointIdsList(points=ids))
            self.meta.pop(n, None)
            self._save_meta()
            for d in self.docs.values():
                if n in d.dup:
                    d.dup.remove(n)
            return had or bool(ids)

    def _drop_chunk(self, cid: int) -> None:
        c = self.chunks.pop(cid)
        for t in c.toks:
            self.df[t] -= 1

    def _reindex(self, docs: list[Doc], full: bool) -> int:
        want: dict[int, tuple[int, str]] = {}
        for d in docs:
            for i, ch in enumerate(T.chunkify(d.title, d.answer)[:999]):
                want[d.n * 1000 + i] = (d.n, ch)
        dim = len(self.emb.embed(["차원 확인"])[0])
        self._ensure(dim)
        # 저장된 hash 비교
        old_hash: dict[int, str] = {}
        ids = list(want)
        for i in range(0, len(ids), 256):
            for p in self.q.retrieve(self.s.collection, ids=ids[i:i + 256], with_payload=True, with_vectors=False):
                old_hash[int(p.id)] = p.payload.get("hash", "")
        todo = [(cid, n, ch) for cid, (n, ch) in want.items() if old_hash.get(cid) != _hash(self._etext(n, ch))]
        if todo:
            vecs = self.emb.embed([self._etext(n, ch) for _, n, ch in todo])
            pts = [models.PointStruct(id=cid, vector=v, payload={"kms_no": n, "text": ch, "code": self.docs[n].code, "hash": _hash(self._etext(n, ch))})
                   for (cid, n, ch), v in zip(todo, vecs)]
            for i in range(0, len(pts), 128):
                self.q.upsert(self.s.collection, points=pts[i:i + 128])
        # 없어진 청크 삭제
        touched = {d.n for d in docs}
        stale = [cid for cid, c in self.chunks.items() if c.n in touched and cid not in want]
        if full:
            stale += [cid for cid, c in self.chunks.items() if c.n not in self.docs]
            stale_q = self._all_ids() - set(want)
        else:
            stale_q = set(stale)
        for cid in set(stale):
            if cid in self.chunks:
                self._drop_chunk(cid)
        if stale_q:
            self.q.delete(self.s.collection, points_selector=models.PointIdsList(points=list(stale_q)))
        # 키워드 색인
        for cid, (n, ch) in want.items():
            if cid in self.chunks:
                self._drop_chunk(cid)
            toks = Counter(T.tokens(self.docs[n].title + " " + ch))
            self.chunks[cid] = Chunk(cid, n, ch, toks)
            for t in toks:
                self.df[t] += 1
        self.avgdl = sum(sum(c.toks.values()) for c in self.chunks.values()) / max(1, len(self.chunks))
        return len(todo)

    def _all_ids(self) -> set[int]:
        out, off = set(), None
        while True:
            pts, off = self.q.scroll(self.s.collection, limit=1000, offset=off, with_payload=False, with_vectors=False)
            out.update(int(p.id) for p in pts)
            if off is None:
                return out

    def _etext(self, n: int, ch: str) -> str:
        d = self.docs[n]
        return f"{d.title}\n{ch}"

    # ---------- 검색 ----------
    def _bm25(self, q: list[str]) -> dict[int, float]:
        N = max(1, len(self.chunks))
        qs = Counter(q)
        out: dict[int, float] = {}
        for cid, c in self.chunks.items():
            dl = sum(c.toks.values()) or 1
            s = 0.0
            for t, qf in qs.items():
                f = c.toks.get(t)
                if not f:
                    continue
                idf = math.log(1 + (N - self.df[t] + .5) / (self.df[t] + .5))
                s += idf * f * 2.2 / (f + 1.2 * (.25 + .75 * dl / self.avgdl))
            if s > 0:
                out[cid] = s
        return out

    def search(self, query: str, limit: int = 10, qvec: list[float] | None = None) -> list[Hit]:
        if not self.chunks:
            return []
        qvec = qvec or self.emb.embed([query])[0]
        res = self.q.query_points(self.s.collection, query=qvec, limit=60, with_payload=False).points
        vec = {int(p.id): float(p.score) for p in res}
        kw = self._bm25(T.tokens(query))
        mx = max(kw.values(), default=0) or 1
        a = self.s.alpha
        per: dict[int, Hit] = {}
        for cid in set(vec) | set(kw):
            c = self.chunks.get(cid)
            if not c or c.n not in self.docs:
                continue
            v, k = vec.get(cid, 0.0), kw.get(cid, 0.0) / mx
            s = a * v + (1 - a) * k
            h = per.get(c.n)
            if h is None or s > h.score:
                per[c.n] = Hit(self.docs[c.n], s, v, k, c.text)
        return sorted(per.values(), key=lambda h: -h.score)[:limit]

    def rep(self, d: Doc) -> int:
        return min([d.n] + [x for x in d.dup if x in self.docs])

    def collapse(self, hits: list[Hit]) -> list[Hit]:
        out, seen = [], set()
        for h in hits:
            r = self.rep(h.doc)
            if r in seen:
                continue
            seen.add(r)
            d = self.docs.get(r, h.doc)
            out.append(h if d is h.doc else Hit(d, h.score, h.vec, h.kw, h.chunk))
        return out

    def _meta(self, d: Doc) -> dict | None:
        m = self.meta.get(d.n)
        return m if m and m.get("_h") == doc_hash(d) else None

    def related(self, d: Doc) -> list[dict]:
        m = self._meta(d)
        if m and m.get("related") is not None:
            return m["related"]
        out = [{"kms_no": x, "relation": "중복", "note": None} for x in d.dup]
        if d.conflict.strip():
            nos = [int(x) for x in NO.findall(d.conflict) if int(x) != d.n and int(x) in self.docs]
            out += [{"kms_no": x, "relation": "상충", "note": d.conflict} for x in nos] or [{"kms_no": d.n, "relation": "상충", "note": d.conflict}]
        return out

    def steps(self, d: Doc) -> list[str]:
        m = self._meta(d)
        return m["steps"] if m and m.get("steps") else T.steps(d.answer)

    def base_date(self, d: Doc) -> str | None:
        m = self._meta(d)
        if m and m.get("base_date"):
            return m["base_date"]
        return d.date.replace(".", "-") if d.date.strip() else None

    def type_by_code(self, code: str) -> CType | None:
        return next((t for t in self.types if t.code == code), None)

    def set_meta(self, n: int, m: dict) -> None:
        with self.lock:
            self.meta[n] = m
            self._save_meta()

    def _save_meta(self) -> None:
        if not self.meta_file:
            return
        tmp = self.meta_file + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.meta, f, ensure_ascii=False)
        os.replace(tmp, self.meta_file)

    def doc_vectors(self, ns: list[int]) -> dict[int, list[float]]:
        """문서 대표 벡터(첫 청크)."""
        ids = [n * 1000 for n in ns]
        out = {}
        for i in range(0, len(ids), 256):
            for p in self.q.retrieve(self.s.collection, ids=ids[i:i + 256], with_vectors=True, with_payload=False):
                out[int(p.id) // 1000] = list(p.vector)
        return out
