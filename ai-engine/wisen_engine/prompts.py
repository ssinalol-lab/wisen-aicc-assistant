"""sLLM 프롬프트. 백엔드(Summarizer, QaService.qaPrompt)와 같은 형식을 쓴다."""
from __future__ import annotations

SYS_ANSWER = "당신은 현대이지웰 복지몰 고객센터 상담사를 돕는 답변 작성 도우미입니다. 주어진 근거 지식 안의 내용만 씁니다. JSON 으로만 답합니다."
SYS_SUMMARY = "당신은 콜센터 상담 이력 작성 도우미입니다."
SYS_QA = "당신은 KSQI 기준 콜센터 품질 평가자입니다. JSON 으로만 답합니다."
SYS_INDEX = "당신은 콜센터 지식(KMS) 문서 정리 도우미입니다. 문서에 적힌 내용만 씁니다. JSON 으로만 답합니다."
SYS_DRAFT = "당신은 콜센터 지식(KMS) 작성 도우미입니다. 상담 기록과 근거 지식에 있는 내용만 씁니다. JSON 으로만 답합니다."
SYS_REL = "당신은 콜센터 지식(KMS) 문서 검수자입니다. JSON 으로만 답합니다."

MN = {"kw_all": "키워드 모두 포함", "kw_any": "키워드 하나 이상", "kw_ban": "금지어", "order": "순서", "kms": "KMS 일치", "cond": "핵심 조건"}
SN = {"all": "통화 전체", "first": "처음", "last": "마지막"}


def transcript(lines: list[tuple[str, str]], numbered: bool = False) -> str:
    out = []
    for i, (r, t) in enumerate(lines):
        who = "고객: " if r == "c" else "상담사: "
        out.append((f"{i} " if numbered else "") + who + t)
    return "\n".join(out)


def answer(docs: list[tuple[int, str, str]], lines: list[tuple[str, str]], q: str) -> str:
    kb = "\n\n".join(f"KMS #{n} {t}\n{b[:1200]}" for n, t, b in docs)
    hist = transcript(lines[-8:]) or "(없음)"
    return f"""[근거 지식]
{kb[:3600]}

[최근 대화] 개인정보는 마스킹되어 있음
{hist}

[고객 질문]
{q}

[작성 규칙]
- 상담사가 고객에게 그대로 읽어 줄 수 있는 존댓말 2~4문장, 400자 이내.
- [근거 지식]에 있는 절차·조건만 쓴다. 금액·날짜·기간·연락처를 지어내지 않는다.
- ※, "처리금지", "상담사" 같은 내부 지시는 고객에게 말하지 말고 안내 내용에만 반영한다.
- 근거 지식으로 답할 수 없으면 answerable 을 false 로 하고 answer 에 "확인 후 안내" 취지의 한 문장을 쓴다.
- used 에는 실제로 쓴 KMS 번호만 넣는다.

[출력] 다른 글 없이 JSON 하나만:
{{"answer":"","used":[],"answerable":true}}"""


def summary(lines: list[tuple[str, str]], type_path: str | None, doc: tuple[int, str, str] | None, emo: list[str] | None = None) -> str:
    p = ("아래 상담 전사를 문의 내용, 처리 내용, 상담 결과로 각각 한두 문장씩 요약하세요. 개인정보는 이미 마스킹되어 있습니다. "
         "상담사가 통화 뒤에 직접 하기로 약속한 일(회신 전화·재확인·서류 발송 등)이 있으면 follow_ups 에 한 문장씩 적고, 고객이 할 일이나 일반 안내는 넣지 말고 없으면 빈 배열로 두세요. "
         "emotion_flow 에는 고객 감정이 통화 중 어떻게 바뀌었는지(처음 → 가장 격했던 때 → 끝)와 그 계기를 한 문장으로 적으세요. [발화별 감정]은 참고용 자동 판정이니 전사와 다르면 전사를 따르세요. "
         'JSON 으로만 답하세요: {"inquiry":"","action":"","result":"","follow_ups":[],"emotion_flow":""}\n\n')
    if emo:
        p += "[발화별 감정] " + " → ".join(emo) + "\n"
    if type_path:
        p += f"[상담 유형] {type_path}\n"
    if doc:
        p += f"[참고 지식] KMS #{doc[0]} {doc[1]}\n{doc[2][:800]}\n"
    return p + "\n[상담 전사]\n" + transcript(lines)


def qa(lines: list[tuple[str, str]], items: list[dict], kms: tuple[int, str, str] | None) -> str:
    p = ["당신은 현대이지웰 복지몰 고객센터의 통화 품질(QA) 평가자입니다. 아래 [평가기준]만 근거로 상담사 응대를 항목별로 채점하세요.\n\n[평가기준]"]
    for i in items:
        s = f"- id={i['id']} | 영역: {i.get('area') or ''} | 항목: {i.get('name') or ''} | 배점: {i['weight']} | 평가 방식: {MN.get(i['method'], i['method'])}"
        if i.get("keywords"):
            s += " | 기준 표현: " + i["keywords"].replace("\n", " 그리고 ")
        if i["method"] not in ("kms", "cond") and i.get("scope") and i["scope"] != "all":
            s += f" | 범위: {SN.get(i['scope'])} {i.get('scope_count') or 0}개 상담사 발화"
        if i["method"] == "order":
            s += f" | 앞쪽 {i.get('scope_count') or 0}번째 상담사 발화 안에 이행하면 만점, 늦으면 절반"
        if i.get("critical"):
            s += " | 중대 항목"
        s += " | 모범 화법: " + (i.get("tip") or "-")
        p.append(s)
    p.append("""
[채점 규칙]
- 각 항목은 0점부터 배점까지 0.5점 단위로 준다.
- 기준 표현은 예시다. 같은 뜻의 다른 표현도 인정하고, 형식만 맞고 뜻이 다르면 인정하지 않는다.
- 금지어 항목은 그런 표현이 한 번이라도 있으면 0점이다.
- KMS 일치·핵심 조건 항목은 [기준 지식]과 대조한다. 지식과 다르거나 지식에 없는 조건을 단정해 안내하면 감점한다. 기준 지식이 이 통화와 맞지 않으면 그 사실을 why에 적고 conf를 낮춘다.
- why는 상담사가 읽을 한국어 한 문장으로, 무엇이 되었고 무엇이 빠졌는지 구체적으로 쓴다.
- ev에는 근거가 된 발화 번호를 적는다(없으면 빈 배열).
- conf는 이 채점 전체에 대한 확신(0~100)이다.

[기준 지식]""")
    p.append("(추천 지식 없음)" if not kms else f"KMS #{kms[0]} {kms[1]}\n{kms[2][:1500]}")
    p.append("\n[통화 전사] 개인정보는 마스킹되어 있음")
    p.append(transcript(lines, numbered=True))
    tpl = ",".join('{"id":"%s","sc":0,"why":"","ev":[]}' % i["id"] for i in items)
    p.append('\n[출력] 다른 글 없이 JSON 하나만:\n{"items":[' + tpl + '],"conf":0,"comment":"총평 한 문장"}')
    return "\n".join(p)


def index_doc(title: str, body: str) -> str:
    return f"""아래 KMS 문서에서 상담사가 따라 할 처리 절차와 기준일을 뽑으세요.

[문서] {title}
{body[:5000]}

[규칙]
- steps: 상담사가 순서대로 할 일을 짧은 문장(각 60자 이내)으로 최대 6개. 문서에 없는 단계를 만들지 않는다.
- base_date: 문서가 언제 기준인지 적힌 날짜(YYYY-MM-DD). 없으면 null.

[출력] {{"steps":[],"base_date":null}}"""


def relation(a: tuple[int, str, str], b: tuple[int, str, str]) -> str:
    return f"""두 KMS 문서의 관계를 판정하세요.
- 중복: 같은 상황에 같은 안내를 하는 문서
- 상충: 같은 상황인데 절차·조건·금액·기간 안내가 서로 다른 문서
- 무관: 다루는 상황이 다른 문서

[문서 A] KMS #{a[0]} {a[1]}
{a[2][:1500]}

[문서 B] KMS #{b[0]} {b[1]}
{b[2][:1500]}

[출력] {{"relation":"중복|상충|무관","note":"상충이면 무엇이 다른지 한 문장, 아니면 빈 문자열"}}"""


def draft(convs: list[list[tuple[str, str]]], type_path: str | None, docs: list[tuple[int, str, str]]) -> str:
    kb = "\n\n".join(f"KMS #{n} {t}\n{b[:1200]}" for n, t, b in docs) or "(없음)"
    tx = "\n\n".join(f"<상담 {i + 1}>\n{transcript(c)[:2500]}" for i, c in enumerate(convs))
    return f"""반복해서 들어온 문의를 새 FAQ 한 건의 초안으로 정리하세요. 관리자가 검토한 뒤 등록합니다.

[상담 유형] {type_path or '(미분류)'}

[상담 기록] 개인정보는 마스킹되어 있음
{tx}

[근거 지식]
{kb}

[작성 규칙]
- title: 고객이 묻는 말 그대로의 질문 한 문장(60자 이내).
- answer: 상담사가 보고 안내할 답변. 확인할 것, 처리 절차, 고객 안내 순서로 짧은 문장 3~7줄.
- 상담 기록과 근거 지식에 없는 금액·기간·조건·연락처를 지어내지 않는다.
- 특정 고객의 이름·주문·날짜처럼 그 통화에만 해당하는 내용은 뺀다.

[출력] {{"title":"","answer":""}}"""
