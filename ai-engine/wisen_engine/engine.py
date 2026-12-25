"""API 처리 흐름. 분류·추천·검색은 임베딩+Qdrant, 답변·요약·QA·사전 처리는 LangGraph 흐름으로 sLLM 을 부른다.

sLLM 이 실패하면 HTTP 200 + status="fallback" 으로 규칙 결과를 돌려준다 (계약 3.3).
"""
from __future__ import annotations

import datetime as dt
import logging
import math
import re
import threading
import time
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph

from . import errors as E
from . import prompts as P
from . import text as T
from .config import Settings
from .models import (AnswerRequest, IndexRequest, QaScoreRequest, RecommendRequest, SearchRequest, SummaryRequest, TaRequest)
from .emotion import EmotionClassifier, flow as emo_flow, usable as emo_ok
from .store import Doc, Hit, KnowledgeStore, doc_hash

log = logging.getLogger("wisen.engine")
OK, PARTIAL, FALLBACK = "ok", "partial", "fallback"
METHODS = {"kw_all", "kw_any", "kw_ban", "order", "kms", "cond"}
SCOPES = {"all", "first", "last"}
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,50}$")

# 개인정보 마스킹 (sLLM 으로 보내기 전). 백엔드 기본 규칙의 주요 항목
PII = [
    (re.compile(r"(?<!\d)\d{6}[\s,.-]{0,3}(?:(?:다시|대시|에|하이픈|빼기)[\s,.-]{0,2})?[1-8]\d{6}(?!\d)"), "******-*******"),
    (re.compile(r"(?<!\d)(\d{4})[\s,.-]{0,3}\d{4}[\s,.-]{0,3}\d{4}[\s,.-]{0,3}(\d{4})(?!\d)"), r"\1-****-****-\2"),
    (re.compile(r"(?<!\d)01[016789][- ]?\d{3,4}[- ]?(\d{4})(?!\d)"), r"010-****-\1"),
    (re.compile(r"(?<!\d)\d{2,6}-\d{2,6}-\d{2,8}(?!\d)"), "***-***-****"),
    (re.compile(r"(?:[공영일이삼사오육륙칠팔구][\s,.-]{0,2}){7,}(?:[공영일삼사오육륙칠팔구]|이(?!요|고|에))"), "********"),  # 한글로 받아쓴 번호
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"), "***@***"),
]


def mask(t: str) -> str:
    for p, r in PII:
        t = p.sub(r, t)
    return t


def ms(t0: float) -> int:
    return int((time.monotonic() - t0) * 1000)


def lines_of(h: list[dict] | None) -> list[tuple[str, str]]:
    out = []
    for m in h or []:
        if not isinstance(m, dict):
            continue
        if m.get("customer") is not None:
            out.append(("c", str(m["customer"])))
        elif m.get("agent") is not None:
            out.append(("a", str(m["agent"])))
    return out


def need_text(v: str | None, field: str, mx: int, cid: str | None) -> None:
    if v is None or not v.strip():
        raise E.required(field, cid)
    if len(v) > mx:
        raise E.too_long(field, mx, cid)


def need_both(L, cid) -> None:
    if not any(r == "c" for r, _ in L) or not any(r == "a" for r, _ in L):
        raise E.required("history(고객·상담사 발화)", cid)
    if sum(len(t) for _, t in L) > 20_000:
        raise E.too_long("history", 20_000, cid)


def r5(x: float) -> float:
    return round(x * 2) / 2.0


class St(TypedDict, total=False):
    sys: str
    user: str
    max_tokens: int
    timeout: float
    task: str
    model: str | None
    out: dict | None
    llm_ms: int
    ok: bool


class Engine:
    def __init__(self, s: Settings, store: KnowledgeStore, llm):
        self.s, self.kb, self.llm = s, store, llm
        self.emo = EmotionClassifier(store.emb)
        self.jobs: dict[str, dict] = {}
        self.jobs_lock = threading.Lock()
        self.graphs = {k: self._graph(v) for k, v in {"answer": self._chk_answer, "summary": self._chk_summary, "qa": self._chk_qa, "index": self._chk_index, "draft": self._chk_draft, "relation": self._chk_rel}.items()}

    # ---------- LangGraph: generate → check ----------
    def _graph(self, check):
        g = StateGraph(St)

        def generate(st: St) -> St:
            r = self.llm.chat_json(st["task"], st["sys"], st["user"], st["max_tokens"], st["timeout"], st.get("model"))
            return {"out": r.data, "llm_ms": r.ms, "ok": r.ok}

        def validate(st: St) -> St:
            out = check(st.get("out")) if st.get("ok") else None
            return {"out": out, "ok": out is not None}

        g.add_node("generate", generate)
        g.add_node("validate", validate)
        g.add_edge(START, "generate")
        g.add_edge("generate", "validate")
        g.add_edge("validate", END)
        return g.compile()

    def _run(self, kind: str, task: str, sys: str, user: str, max_tokens: int, timeout: float, model: str | None) -> St:
        return self.graphs[kind].invoke({"task": task, "sys": sys, "user": user, "max_tokens": max_tokens, "timeout": timeout, "model": model})

    @staticmethod
    def _chk_answer(o: dict | None) -> dict | None:
        if not o or not isinstance(o.get("answer"), str) or not o["answer"].strip():
            return None
        return o

    @staticmethod
    def _chk_summary(o: dict | None) -> dict | None:
        if not o or not all(isinstance(o.get(k), str) for k in ("inquiry", "action", "result")):
            return None
        return o

    @staticmethod
    def _chk_qa(o: dict | None) -> dict | None:
        return o if o and isinstance(o.get("items"), list) else None

    @staticmethod
    def _chk_draft(o: dict | None) -> dict | None:
        return o if o and all(isinstance(o.get(k), str) and o[k].strip() for k in ("title", "answer")) else None

    @staticmethod
    def _chk_index(o: dict | None) -> dict | None:
        return o if o and isinstance(o.get("steps"), list) else None

    @staticmethod
    def _chk_rel(o: dict | None) -> dict | None:
        return o if o and o.get("relation") in ("중복", "상충", "무관") else None

    # ---------- 공통 ----------
    def _query(self, L: list[tuple[str, str]], extra: str = "") -> str:
        cs = [t for r, t in L if r == "c" and not T.is_meta(t)][-6:]
        ag = [t for r, t in L if r == "a" and not T.is_meta(t)][-3:]
        return " ".join(cs + ag + ([extra] if extra else []))[-1500:]

    def _doc(self, n: int, cid: str | None) -> Doc:
        d = self.kb.docs.get(n)
        if d is None:
            raise E.kms_not_found(n, cid)
        return d

    # ---------- 1. 유형 분류 ----------
    def ta(self, r: TaRequest) -> dict:
        t0 = time.monotonic()
        cid = r.conversation_id
        L = lines_of(r.history)
        if not any(x == "c" for x, _ in L):
            raise E.required("history(고객 발화)", cid)
        q = self._query(L)
        # 감정: 마지막 고객 발화·마지막 상담사 발화를 분류용 질의와 한 번에 임베딩 (추가 호출 없음)
        lc = next((t for x, t in reversed(L) if x == "c" and emo_ok(t)), None)
        la = next((t for x, t in reversed(L) if x == "a" and emo_ok(t)), None)
        texts = [q] + [t for t in (lc, la) if t]
        vs = self.kb.emb.embed(texts)
        qv = vs[0]
        emo = {"customer": None, "agent": None}
        try:
            k = 1
            if lc:
                emo["customer"] = {**self.emo.classify("c", lc, vs[k]), "text": T.cut(mask(lc), 80)}; k += 1
            if la:
                emo["agent"] = {**self.emo.classify("a", la, vs[k]), "text": T.cut(mask(la), 80)}
        except Exception:  # noqa: BLE001  감정 실패가 분류를 막지 않게
            log.exception("감정 분류 실패")
        hits = self.kb.search(q, 15, qv)
        cands = self._classify(qv, hits)
        cat = None
        if cands:
            t = cands[0][0]
            cat = {"code": t.code, "large": t.large, "middle": t.middle, "small": t.small}
        out = {"conversation_id": cid, "category": cat, "candidates": None, "keywords": self._keywords(L), "emotion": emo, "status": OK if cat else PARTIAL, "elapsed_ms": 0}
        if r.with_candidates:
            out["candidates"] = [{"rank": i + 1, "code": t.code, "path": t.path, "confidence": min(95, int(round(p * 100)))} for i, (t, p) in enumerate(cands[:3])]
        out["elapsed_ms"] = ms(t0)
        return out

    def _classify(self, qv: list[float], hits: list[Hit]):
        types = self.kb.types
        if not types:
            return []
        vote: dict[str, float] = {}
        for i, h in enumerate(hits[:10]):
            if h.doc.code:
                vote[h.doc.code] = vote.get(h.doc.code, 0) + max(0.0, h.score) * (0.85 ** i)
        vs = sum(vote.values()) or 1
        sims = [sum(a * b for a, b in zip(qv, tv)) for tv in self.kb.type_vecs]
        mx = max(sims, default=0)
        ex = [math.exp((s - mx) / 0.03) for s in sims]
        es = sum(ex) or 1
        scored = []
        for t, e in zip(types, ex):
            p = 0.65 * vote.get(t.code, 0) / vs + 0.35 * e / es if vote else e / es
            scored.append((t, p))
        scored.sort(key=lambda x: -x[1])
        return scored

    def _keywords(self, L) -> list[str]:
        txt = " ".join(t for _, t in L if not T.is_meta(t))
        found = []
        for w in self.kb.terms:
            i = txt.find(w)
            if i >= 0:
                found.append((i, -len(w), w))
        found.sort()
        out: list[str] = []
        for _, _, w in found:
            if not any(w in o for o in out):
                out = [o for o in out if o not in w] + [w]
            if len(out) >= 6:
                break
        return out

    # ---------- 2. 추천 ----------
    def _hits(self, L, type_code: str | None, limit: int = 20) -> list[Hit]:
        hs = self.kb.search(self._query(L), limit)
        if type_code and hs:
            mx = hs[0].score
            hs = sorted([Hit(h.doc, h.score + .1 * mx, h.vec, h.kw, h.chunk) if h.doc.code == type_code else h for h in hs], key=lambda h: -h.score)
        return self.kb.collapse(hs)

    def recommend(self, r: RecommendRequest) -> dict:
        t0 = time.monotonic()
        cid = r.conversation_id
        need_text(r.cntnt, "cntnt", 2000, cid)
        if r.history is None:
            raise E.invalid("history 필드가 없습니다 (없으면 [])", cid)
        k = 3 if r.top_k is None else r.top_k
        if not 1 <= k <= 10:
            raise E.invalid("top_k는 1~10입니다", cid)
        L = lines_of(r.history)
        if not L or L[-1][1] != r.cntnt:
            L.append(("c", r.cntnt))
        hs = self._hits(L, r.type_code)
        tr = ms(t0)
        return {"conversation_id": cid, "sources": [{"kms_no": h.doc.n, "title": h.doc.title} for h in hs[:k]],
                "steps": self.kb.steps(hs[0].doc) if hs else [], "status": OK if hs else PARTIAL, "elapsed_ms": ms(t0), "timing": {"retrieval_ms": tr, "llm_ms": 0}}

    # ---------- 3. 답변 생성 ----------
    def answer(self, r: AnswerRequest) -> dict:
        t0 = time.monotonic()
        cid = r.conversation_id
        need_text(r.cntnt, "cntnt", 2000, cid)
        if r.history is None:
            raise E.invalid("history 필드가 없습니다 (없으면 [])", cid)
        if not r.kms_nos:
            raise E.required("kms_nos", cid)
        if len(r.kms_nos) > 5:
            raise E.invalid("kms_nos는 1~5개입니다", cid)
        ds = [self._doc(n, cid) for n in r.kms_nos]
        L = [(x, mask(t)) for x, t in lines_of(r.history)]
        st = self._run("answer", "answer", P.SYS_ANSWER, P.answer([(d.n, d.title, d.answer) for d in ds], L, mask(r.cntnt)), 300, self.s.answer_timeout, r.model)
        timing = {"retrieval_ms": None, "llm_ms": st.get("llm_ms", 0)}
        if st.get("ok"):
            o = st["out"]
            used = [n for n in (o.get("used") or []) if isinstance(n, int) and n in r.kms_nos] or [ds[0].n]
            txt = re.sub(r"\s+", " ", o["answer"]).strip()[:400]
            status = OK if o.get("answerable", True) else PARTIAL
            return {"conversation_id": cid, "rcmd_cntnt": txt, "sources": [{"kms_no": n, "title": self.kb.docs[n].title} for n in used],
                    "status": status, "elapsed_ms": ms(t0), "timing": timing}
        lead = re.sub(r"\s+", " ", T.lead(ds[0].answer)).strip()[:400]
        return {"conversation_id": cid, "rcmd_cntnt": lead, "sources": [{"kms_no": ds[0].n, "title": ds[0].title}] if lead else [],
                "status": FALLBACK, "elapsed_ms": ms(t0), "timing": timing}

    # ---------- 4. 요약 ----------
    def summary(self, r: SummaryRequest) -> dict:
        t0 = time.monotonic()
        cid = r.conversation_id
        L = lines_of(r.history)
        need_both(L, cid)
        refs = r.kms_refs or []
        if len(refs) > 10:
            raise E.invalid("kms_refs는 최대 10개입니다", cid)
        for n in refs:
            self._doc(n, cid)
        hs = [self.kb.docs[n] for n in refs] or [h.doc for h in self._hits(L, None, 5)[:1]]
        doc = hs[0] if hs else None
        tp = self.kb.type_by_code(doc.code).path if doc and self.kb.type_by_code(doc.code) else (doc.path if doc else None)
        ML = [(x, mask(t)) for x, t in L]
        emo = self._emotion_trend(L)
        st = self._run("summary", "summary", P.SYS_SUMMARY, P.summary(ML, tp, (doc.n, doc.title, doc.answer) if doc else None, [e["name"] for e in emo["trend"]]), 500, self.s.summary_timeout, r.model)
        timing = {"retrieval_ms": None, "llm_ms": st.get("llm_ms", 0)}
        if st.get("ok"):
            o = st["out"]
            fu = [str(x)[:200] for x in (o.get("follow_ups") or []) if str(x).strip()][:5]
            res = {k: T.cut(o[k].strip(), n) for k, n in (("inquiry", 300), ("action", 500), ("result", 300))}
            status = OK if all(res.values()) else PARTIAL
            ef = str(o.get("emotion_flow") or "").strip()
            if ef:
                emo["summary"] = T.cut(ef, 200)
            return {"conversation_id": cid, **res, "status": status, "elapsed_ms": ms(t0), "timing": timing, "follow_ups": fu, "emotion": emo}
        cs = [t for x, t in L if x == "c" and not T.is_meta(t)]
        ag = [t for x, t in L if x == "a" and not T.is_meta(t)]
        return {"conversation_id": cid, "inquiry": T.cut(" ".join(cs[:2]), 300), "action": T.cut(" ".join(ag[:3]), 500), "result": T.cut(ag[-1] if ag else "", 300),
                "status": FALLBACK, "elapsed_ms": ms(t0), "timing": timing, "follow_ups": None, "emotion": emo}

    def _emotion_trend(self, L) -> dict:
        """통화 전체 발화별 감정 (고객·상담사 한 번에 임베딩). 실패하면 빈 흐름."""
        idx = [(x, t[:300]) for x, t in L if emo_ok(t)][-60:]  # 긴 발화(STT 반복 오인식 등)는 앞부분만
        try:
            vs = self.kb.emb.embed([t for _, t in idx], timeout=1.0, soft=True) if idx else []  # 요약(3초 목표)을 붙잡지 않게 1초만
            cs = [self.emo.classify("c", t, v) for (x, t), v in zip(idx, vs) if x == "c"]
            ag = [self.emo.classify("a", t, v) for (x, t), v in zip(idx, vs) if x == "a"]
        except Exception:  # noqa: BLE001
            log.exception("감정 흐름 계산 실패")
            cs, ag = [], []
        out = {"trend": [{k: e[k] for k in ("label", "name", "polarity", "intensity")} for e in cs], **emo_flow(cs), "summary": None}
        if ag:
            cnt: dict[str, int] = {}
            for e in ag:
                cnt[e["name"]] = cnt.get(e["name"], 0) + 1
            out["agent"] = {"main": max(cnt, key=cnt.get), "counts": cnt, "neg": sum(1 for e in ag if e["polarity"] == "neg")}
        else:
            out["agent"] = None
        return out

    # ---------- 신규 지식 후보 초안 (배치, 관리자가 승인해야 등록) ----------
    def draft(self, r) -> dict:
        t0 = time.monotonic()
        convs = [L for L in (lines_of(h) for h in (r.conversations or [])[:3]) if L]
        if not convs:
            raise E.required("conversations", None)
        docs = [self._doc(n, None) for n in (r.kms_refs or [])[:3]]
        ty = self.kb.type_by_code(r.type_code) if r.type_code else None
        st = self._run("draft", "draft", P.SYS_DRAFT, P.draft([[(x, mask(t)) for x, t in L] for L in convs], ty.path if ty else None, [(d.n, d.title, d.answer) for d in docs]), 700, self.s.qa_timeout, r.model)
        o = st.get("out") if st.get("ok") else None
        return {"title": T.cut(o["title"].strip(), 200) if o else "", "answer": T.cut(o["answer"].strip(), 4000) if o else "", "status": OK if o else FALLBACK, "elapsed_ms": ms(t0)}

    # ---------- 5. AI QA 채점 ----------
    def qa_score(self, r: QaScoreRequest) -> dict:
        t0 = time.monotonic()
        cid = r.conversation_id
        if not cid or not cid.strip():
            raise E.invalid("conversation_id는 필수 항목입니다.", None)
        if len(cid) > 100:
            raise E.invalid("conversation_id는 100자 이하입니다.", cid)
        if r.history is None:
            raise E.invalid("history는 필수 항목입니다.", cid)
        if r.rubric is None:
            raise E.invalid("rubric은 필수 항목입니다.", cid)
        ri = r.rubric.items or []
        for k, i in enumerate(ri):
            at = f"rubric.items.{k}."
            if not i.id or not ID_RE.match(i.id):
                raise E.invalid(at + "id: [A-Za-z0-9_-] 1~50자", cid)
            if not 0 <= i.weight <= 100:
                raise E.invalid(at + "weight: 0~100", cid)
            if i.method is not None and i.method not in METHODS:
                raise E.invalid(at + "method: Input should be 'kw_all', 'kw_any', 'kw_ban', 'order', 'kms' or 'cond'", cid)
            if i.scope is not None and i.scope not in SCOPES:
                raise E.invalid(at + "scope: Input should be 'all', 'first' or 'last'", cid)
            if i.scope_count is not None and i.scope_count < 0:
                raise E.invalid(at + "scope_count: 0 이상", cid)
        L = lines_of(r.history)
        need_both(L, cid)
        if not ri:
            raise E.invalid("rubric.items는 필수 항목입니다.", cid)
        for n in r.kms_refs or []:
            self._doc(n, cid)
        items = [{"id": i.id, "area": i.area, "name": i.name, "weight": i.weight, "method": i.method or "kw_any", "scope": i.scope or "all",
                  "scope_count": i.scope_count or 0, "keywords": i.keywords, "tip": i.tip, "critical": bool(i.critical)} for i in ri]
        w = {i["id"]: i["weight"] for i in items}
        kd = self.kb.docs[r.kms_refs[0]] if r.kms_refs else None
        ML = [(x, mask(t)) for x, t in L]
        st = self._run("qa", "qa", P.SYS_QA, P.qa(ML, items, (kd.n, kd.title, kd.answer) if kd else None), len(items) * 80 + 150, self.s.qa_timeout, r.model)
        timing = {"retrieval_ms": None, "llm_ms": st.get("llm_ms", 0)}
        rule = {x.id: x for x in r.rule_scores or []}

        def fix(id_, sc, why, ev):
            sc = None if sc is None else max(0.0, min(float(w.get(id_, 0)), r5(float(sc))))
            ev = sorted({int(v) for v in ev or [] if isinstance(v, (int, float)) and 0 <= int(v) < len(L)})[:8]
            return {"id": id_, "score": sc, "reason": T.cut(why, 200), "evidence": ev}

        if st.get("ok"):
            o = st["out"]
            by = {str(x.get("id")): x for x in o["items"] if isinstance(x, dict)}
            out = []
            for i in items:
                x = by.get(i["id"])
                if x is not None and isinstance(x.get("sc"), (int, float)):
                    out.append(fix(i["id"], x["sc"], str(x.get("why") or ""), x.get("ev")))
                elif i["id"] in rule:
                    y = rule[i["id"]]
                    out.append(fix(i["id"], y.score, y.reason or "", y.evidence))
                else:
                    out.append(fix(i["id"], None, "AI 채점 결과 없음", []))
            conf = o.get("conf")
            conf = int(max(0, min(100, conf))) if isinstance(conf, (int, float)) else 70
            comment = T.cut(str(o.get("comment") or ""), 200)
            status = PARTIAL if any(x["score"] is None for x in out) else OK
        else:
            out = [fix(i["id"], rule[i["id"]].score, rule[i["id"]].reason or "", rule[i["id"]].evidence) if i["id"] in rule else fix(i["id"], None, "AI 채점 실패", []) for i in items]
            conf, comment, status = 0, "AI 채점을 하지 못해 규칙 채점 결과를 돌려줍니다.", FALLBACK
        tw = max(1, sum(w.values()))
        total = round(10 * sum(x["score"] or 0 for x in out) * 100 / tw) / 10.0
        return {"conversation_id": cid, "items": out, "total": total, "confidence": conf, "comment": comment, "status": status, "elapsed_ms": ms(t0), "timing": timing}

    # ---------- 6. 검색 ----------
    def search(self, r: SearchRequest) -> dict:
        t0 = time.monotonic()
        need_text(r.query, "query", 500, None)
        k = 3 if r.top_k is None else r.top_k
        if not 1 <= k <= 20:
            raise E.invalid("top_k는 1~20입니다", None)
        hs = self.kb.collapse(self.kb.search(r.query, max(20, k * 2)))[:k]
        items = [{"kms_no": h.doc.n, "title": h.doc.title, "score": round(min(1.0, max(0.0, h.score)), 2), "base_date": self.kb.base_date(h.doc),
                  "representative": True, "related": self.kb.related(h.doc)} for h in hs]
        tr = ms(t0)
        return {"items": items, "status": OK, "elapsed_ms": tr, "timing": {"retrieval_ms": tr, "llm_ms": 0}}

    def kms(self, n: int) -> dict:
        d = self._doc(n, None)
        return {"kms_no": d.n, "title": d.title, "body": d.answer}

    def delete_kms(self, n: int) -> dict:
        if not self.kb.delete(n):
            raise E.kms_not_found(n, None)
        return {"kms_no": n, "status": "deleted"}

    # ---------- 7. 사전 처리(색인) ----------
    def index(self, r: IndexRequest | None) -> dict:
        nos = (r.kms_nos if r else None) or []
        if nos:
            for n in nos:
                if n not in self.kb.docs and self.kb.source.one(n) is None:
                    raise E.kms_not_found(n, None)
        with self.jobs_lock:
            day = dt.date.today().strftime("%Y%m%d")
            seq = sum(1 for j in self.jobs if j.startswith(f"idx_{day}_")) + 1
            jid = f"idx_{day}_{seq:02d}"
            total = len(nos) if nos else len(self.kb.docs)
            self.jobs[jid] = {"job_id": jid, "status": "queued", "total": total, "done": 0, "results": [], "elapsed_ms": 0}
        threading.Thread(target=self._index_job, args=(jid, nos, bool(r and r.force), r.model if r else None), daemon=True).start()
        return {"job_id": jid, "total": total, "status": "queued"}

    def index_job(self, jid: str) -> dict:
        j = self.jobs.get(jid)
        if j is None:
            raise E.EngineError(404, "JOB_NOT_FOUND", f"작업 {jid}이 없습니다.", None)
        return j

    def _index_job(self, jid: str, nos: list[int], force: bool, model: str | None) -> None:
        t0 = time.monotonic()
        j = self.jobs[jid]
        j["status"] = "running"
        try:
            if nos:
                for n in nos:  # 백엔드 최신본 반영
                    d = self.kb.source.one(n)
                    if d is not None:
                        self.kb.upsert(d)
                docs = [self.kb.docs[n] for n in nos if n in self.kb.docs]
            else:
                self.kb.sync()
                docs = sorted(self.kb.docs.values(), key=lambda d: d.n)
            j["total"] = len(docs)
            vecs = self.kb.doc_vectors(list(self.kb.docs))
            for d in docs:
                j["results"].append(self._index_one(d, vecs, force, model))
                j["done"] += 1
                j["elapsed_ms"] = ms(t0)
            j["status"] = "done"
        except Exception as e:  # noqa: BLE001 - 작업 상태로 알린다
            log.exception("index job %s", jid)
            j["status"] = "failed"
            j["error"] = str(e)[:200]
        j["elapsed_ms"] = ms(t0)

    def _index_one(self, d: Doc, vecs: dict[int, list[float]], force: bool, model: str | None) -> dict:
        old = self.kb.meta.get(d.n)
        h = doc_hash(d)
        if old and not force and old.get("_h") == h:
            return {k: v for k, v in old.items() if not k.startswith("_")}
        steps, bd, used_llm = T.steps(d.answer), T.base_date(d.answer), False
        if self.s.index_llm:
            st = self._run("index", "index", P.SYS_INDEX, P.index_doc(d.title, d.answer), 400, self.s.index_timeout, model)
            if st.get("ok"):
                o = st["out"]
                ls = [T.cut(str(x).strip(), 80) for x in o["steps"] if str(x).strip()][:6]
                steps = ls if len(ls) >= 2 or not steps else steps  # sLLM 이 한 줄 이하면 규칙 추출 유지
                b = o.get("base_date")
                if isinstance(b, str) and re.match(r"^\d{4}-\d{2}-\d{2}$", b):
                    bd = b
                used_llm = True
        if not bd and d.date.strip():
            bd = d.date.replace(".", "-")
        related = [{"kms_no": x["kms_no"], "relation": x["relation"], "note": x.get("note")} for x in self._base_related(d)]
        known = {x["kms_no"] for x in related}
        # 임베딩으로 같은 유형 안의 비슷한 문서를 찾아 sLLM 으로 중복·상충 판정
        v = vecs.get(d.n)
        if v and self.s.index_llm:
            cands = []
            for n, u in vecs.items():
                o = self.kb.docs.get(n)
                if n == d.n or n in known or not o or o.code != d.code:
                    continue
                c = sum(a * b for a, b in zip(v, u))
                if c >= 0.9:
                    cands.append((c, o))
            for _, o in sorted(cands, key=lambda x: -x[0])[:3]:
                st = self._run("relation", "relation", P.SYS_REL, P.relation((d.n, d.title, d.answer), (o.n, o.title, o.answer)), 120, self.s.index_timeout, model)
                if st.get("ok") and st["out"]["relation"] != "무관":
                    related.append({"kms_no": o.n, "relation": st["out"]["relation"], "note": T.cut(st["out"].get("note") or None, 200) or None})
        dups = [x["kms_no"] for x in related if x["relation"] == "중복"]
        rep = min([d.n] + [x for x in dups if x in self.kb.docs]) == d.n
        status = OK if (steps and ("[답변가이드]" in d.answer or used_llm)) else PARTIAL
        res = {"kms_no": d.n, "steps": steps, "base_date": bd, "representative": rep, "related": related, "status": status}
        self.kb.set_meta(d.n, {**res, "_h": h})
        for x in dups:  # 대표 계산이 검색 묶음에도 반영되게
            if x not in d.dup and x in self.kb.docs:
                d.dup.append(x)
        return res

    def _base_related(self, d: Doc) -> list[dict]:
        m = self.kb.meta.pop(d.n, None)
        try:
            return self.kb.related(d)
        finally:
            if m is not None:
                self.kb.meta[d.n] = m

    # ---------- 상태 ----------
    def health(self) -> dict:
        llm = self.llm.health()
        return {"status": "ok", "llm": "ok" if llm == "ok" else "down", "index": "ready" if self.kb.ready else "not_ready",
                "kms_count": len(self.kb.docs), "model": getattr(self.llm, "model", "") or "rule"}
