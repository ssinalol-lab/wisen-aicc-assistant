"""텍스트 도구. 백엔드 engine/Text.java·SearchEngine.chunkify 와 같은 규칙."""
from __future__ import annotations

import re

META = re.compile(r"무엇을 도와|성함|생년월일 말씀|좋은 하루|궁금하신 점|^네[.,!]?\s*$|^네 (알겠|감사)|감사합니다\.?$")
META_ID = re.compile(r"^[가-힣]{2,3}(이고요|이요)?,?\s*\d{6}")
STEP = re.compile(r"^([0-9]+[.)]|[①-⑩]|[-▶■]|[0-9]차)")
STEP_STRIP = re.compile(r"^([0-9]+[.)]|[-▶■]|[①-⑩])\s*")
LEAD_SPLIT = re.compile(r"\[답변가이드\]|\[상담\s?TIP\]|📌", re.I)
CHUNK_SPLIT = re.compile(r"\n\s*\n|(?=\[답변가이드\])|(?=\[상담\s?TIP\])|(?=📌)", re.I)
DATE = re.compile(r"(20\d{2})[.\-/년]\s?(\d{1,2})[.\-/월]\s?(\d{1,2})")
STOP = set("네 예 아 음 그 저 이 그럼 그리고 혹시 지금 제가 고객님 고객 상담사 감사합니다 안녕하세요 부탁드립니다 확인 문의 하고 해서 있는데 없는데 어떻게 무엇을 좀 거 것 수 때 등".split())


def is_meta(t: str) -> bool:
    return bool(META.search(t) or META_ID.search(t))


def steps(a: str) -> list[str]:
    parts = a.split("[답변가이드]")
    g = parts[1] if len(parts) > 1 and parts[1] else a
    out: list[str] = []
    for s in g.split("\n"):
        s = s.strip()
        if STEP.search(s) and len(s) > 4:
            out.append(STEP_STRIP.sub("", s, count=1))
        if len(out) >= 6:
            break
    return out


def lead(a: str) -> str:
    return LEAD_SPLIT.split(a, maxsplit=1)[0].strip()


def chunkify(title: str, body: str) -> list[str]:
    parts = [p.strip() for p in CHUNK_SPLIT.split(body or "") if p and p.strip()]
    out: list[str] = []
    cur = ""
    for p in parts:
        cur = p if not cur else cur + "\n" + p
        if len(cur) >= 80:
            _push(out, cur)
            cur = ""
    if cur:
        _push(out, cur)
    return out or [title]


def _push(out: list[str], x: str) -> None:
    while len(x) > 450:
        cut = x.rfind("\n", 200, 450)
        cut = cut if cut > 0 else 450
        out.append(x[:cut].strip())
        x = x[cut:].strip()
    if x:
        out.append(x)


def tokens(t: str) -> list[str]:
    """검색용 토큰: 어절 + 한글 어절의 글자 2-gram."""
    out: list[str] = []
    for w in re.findall(r"[0-9A-Za-z가-힣]+", (t or "").lower()):
        if w in STOP:
            continue
        if len(w) > 1:
            out.append(w)
        if re.search(r"[가-힣]", w) and len(w) > 2:
            out.extend(w[i:i + 2] for i in range(len(w) - 1))
    return out


def base_date(a: str) -> str | None:
    """본문에 적힌 날짜 중 가장 늦은 것을 기준일로 (YYYY-MM-DD)."""
    best = None
    for y, m, d in DATE.findall(a or ""):
        try:
            v = f"{int(y):04d}-{int(m):02d}-{int(d):02d}"
        except ValueError:
            continue
        if 1 <= int(m) <= 12 and 1 <= int(d) <= 31 and (best is None or v > best):
            best = v
    return best


def cut(s: str | None, n: int) -> str:
    s = s or ""
    return s[:n]
