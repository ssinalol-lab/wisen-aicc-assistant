"""발화 감정 분류 (임베딩 기반, 발화마다 LLM 호출 없음).

라벨마다 대표 문장(시드)을 BGE-M3 로 한 번 임베딩해 두고, 새 발화 벡터와의 유사도(라벨별 상위 3개 평균)를
softmax 로 확률로 바꾼다. 강한 감정 단어가 있으면 그 라벨에 가산점을 준다.
통화가 끝나면 요약 단계에서 Gemma 4 가 감정 흐름을 문장으로 정리한다(engine.summary).
"""
from __future__ import annotations

import math
import re
import threading

# 고객 감정 6종: (코드, 화면 이름, 극성)
CUSTOMER = [
    ("anger", "분노", "neg"),
    ("dissatisfied", "불만", "neg"),
    ("anxious", "불안", "neg"),
    ("confused", "당황", "neg"),
    ("neutral", "중립", "neu"),
    ("satisfied", "만족", "pos"),
]
# 상담사 태도 4종
AGENT = [
    ("warm", "공감·친절", "pos"),
    ("neutral", "중립", "neu"),
    ("curt", "사무적", "neg"),
    ("irritated", "짜증·언쟁", "neg"),
]

SEEDS: dict[str, dict[str, list[str]]] = {
    "c": {
        "anger": [
            "지금 장난하세요? 몇 번을 전화해야 돼요", "진짜 화가 나서 못 참겠네요", "이게 말이 됩니까 책임자 바꿔 주세요",
            "왜 매번 이런 식이에요 정말 어이가 없네요", "당장 해결 안 해 주면 소비자원에 신고할 거예요", "열받아서 전화했어요",
            "사람을 뭘로 보는 거예요", "도대체 일을 어떻게 하는 거예요", "이거 완전 사기 치는 거 아니에요?", "돈만 받고 연락도 없잖아요",
        ],
        "dissatisfied": [
            "주문한 지 일주일이 넘었는데 아직도 안 왔어요", "포인트가 차감됐는데 결제가 안 됐다고 나와요", "답답하네요 계속 오류가 나요",
            "안내받은 거랑 다르잖아요", "환불이 왜 이렇게 오래 걸려요", "몇 번 문의했는데 아직 처리가 안 됐어요",
            "좀 불편하네요 이거", "기다리라고만 하시니까 답답해요", "앱에서 결제가 계속 안 돼요", "됐어요 그냥 제가 알아서 할게요",
            "썩 만족스럽진 않네요", "솔직히 좀 별로예요", "쿠폰이 안 먹혀요",
        ],
        "anxious": [
            "혹시 포인트가 소멸되는 건 아니죠?", "개인정보가 유출된 건 아닌지 걱정돼요", "기한 안에 처리 못 하면 불이익이 있나요",
            "결제가 두 번 된 것 같아서 불안해요", "이번 주까지 꼭 써야 하는데 괜찮을까요", "카드 정보가 털린 건 아닐까요",
            "혹시 취소가 안 되면 어떡하죠",
        ],
        "confused": [
            "어 이게 뭐지 갑자기 로그아웃됐어요", "어디서 신청하는지 도무지 모르겠어요", "처음 해 봐서 뭘 눌러야 할지 모르겠네요",
            "문자가 왔는데 이게 무슨 뜻이에요?", "화면이 바뀌었는데 메뉴를 못 찾겠어요", "제가 뭘 잘못 누른 건지 모르겠어요",
        ],
        "neutral": [
            "네", "네 맞아요", "홍길동이고 생년월일은 850101이에요", "주문번호 불러 드릴게요", "복지몰에서 상품을 주문했어요",
            "포인트 잔액 확인하려고 전화했어요", "휴양소 예약 관련해서 문의드려요", "사번은 A2037이에요", "잠시만요 확인해 볼게요",
            "더 궁금한 건 없어요", "배송은 보통 며칠 걸려요?", "포인트는 언제 들어오나요", "취소하면 환불은 어디로 되나요",
        ],
        "satisfied": [
            "감사합니다 덕분에 해결됐어요", "이제 잘 들어가지네요 고맙습니다", "친절하게 알려 주셔서 감사해요", "아 그렇게 하면 되는군요 좋네요",
            "빨리 처리해 주셔서 다행이에요", "네 알겠습니다 그렇게 할게요 감사합니다",
        ],
    },
    "a": {
        "warm": [
            "많이 불편하셨겠습니다 바로 확인해 드리겠습니다", "기다리시게 해서 정말 죄송합니다", "걱정 많으셨죠 제가 끝까지 도와드리겠습니다",
            "불편을 드려 죄송합니다 지금 바로 처리해 드릴게요", "말씀해 주셔서 감사합니다", "좋은 하루 보내세요 감사합니다",
        ],
        "neutral": [
            "본인 확인을 위해 성함과 생년월일 말씀 부탁드립니다", "주문번호 확인되었습니다", "잠시만 기다려 주세요",
            "이용일 3일 전까지 변경 가능합니다", "복지몰 로그인 후 마이페이지에서 신청하실 수 있습니다",
        ],
        "curt": [
            "규정상 안 됩니다", "그건 저희 쪽 문제가 아닙니다", "홈페이지에 다 나와 있습니다", "그건 고객님이 직접 하셔야 돼요",
            "제가 해 드릴 수 있는 건 없습니다",
        ],
        "irritated": [
            "아까 말씀드렸잖아요", "그러니까 몇 번을 말씀드려요", "고객님이 잘못 누르신 거예요", "제 말 좀 들어 보세요",
            "그렇게 소리 지르시면 상담 못 합니다",
        ],
    },
}

# 강한 감정 단어: 해당 라벨 확률에 가산 (임베딩이 놓치는 짧은 감탄 보완)
CUES = {
    "c": [
        ("anger", re.compile(r"화가 나|화나|열받|어이(가)? 없|장난하|책임자|신고할|미치겠|짜증")),
        ("dissatisfied", re.compile(r"답답|아직도|왜 이렇게|몇 번|불편|오류가 나|안 와요|안 돼요")),
        ("anxious", re.compile(r"걱정|불안|불이익|혹시.*(안|되)|어떡하|털린|유출")),
        ("confused", re.compile(r"모르겠|뭐지|어디서|어떻게 하는|처음이라|못 찾")),
        ("satisfied", re.compile(r"감사|고맙|다행|해결됐|좋네요|잘 되")),
    ],
    "a": [
        ("warm", re.compile(r"죄송|불편하셨|걱정 많|감사합니다|도와드리")),
        ("irritated", re.compile(r"말씀드렸잖|몇 번을|잘못 누르|소리 지르")),
        ("curt", re.compile(r"규정상 안|저희 쪽 문제가 아|직접 하셔야|해 드릴 수 있는 건 없")),
    ],
}
LABELS = {"c": CUSTOMER, "a": AGENT}
TEMP = 0.035
CUE_BONUS = 0.25


class EmotionClassifier:
    def __init__(self, embedder):
        self.emb = embedder
        self._vecs: dict[str, dict[str, list[list[float]]]] | None = None
        self._lock = threading.Lock()

    def ready(self) -> bool:
        return self._vecs is not None

    def warm(self):
        """시드 임베딩 (처음 한 번, 약 0.5초)."""
        with self._lock:
            if self._vecs is not None:
                return
            flat = [(r, lab, s) for r, d in SEEDS.items() for lab, ss in d.items() for s in ss]
            vs = self.emb.embed([s for _, _, s in flat])
            out: dict[str, dict[str, list[list[float]]]] = {"c": {}, "a": {}}
            for (r, lab, _), v in zip(flat, vs):
                out[r].setdefault(lab, []).append(v)
            self._vecs = out

    def classify(self, role: str, text: str, vec: list[float]) -> dict:
        if self._vecs is None:
            self.warm()
        labs = LABELS[role]
        sims = {}
        for code, _, _ in labs:
            ss = sorted((sum(a * b for a, b in zip(vec, sv)) for sv in self._vecs[role][code]), reverse=True)[:3]
            sims[code] = sum(ss) / len(ss)
        mx = max(sims.values())
        ex = {k: math.exp((v - mx) / TEMP) for k, v in sims.items()}
        z = sum(ex.values())
        p = {k: v / z for k, v in ex.items()}
        for code, rx in CUES[role]:
            if rx.search(text):
                # 분노를 직접 말하면(화가 나요·짜증 나요·책임자 바꿔요) 불만 단서가 같이 있어도 분노로 본다
                p[code] = max(p.values()) + CUE_BONUS if code == "anger" else p[code] + CUE_BONUS
        z = sum(p.values())
        p = {k: v / z for k, v in p.items()}
        code = max(p, key=p.get)
        name, pol = next((n, pl) for c, n, pl in labs if c == code)
        conf = p[code]
        lv = 0 if pol == "neu" else 3 if conf >= 0.7 else 2 if conf >= 0.45 else 1
        return {"label": code, "name": name, "polarity": pol, "intensity": lv, "confidence": int(round(conf * 100))}


_SKIP = re.compile(r"^\s*(네|예|아|음)?[.,!?]?\s*$|^[가-힣]{2,3}(이고요|이요)?,?\s*\d{6}")


def usable(t: str) -> bool:
    """감정 판단에 쓸 발화 (맞장구만 있는 발화·본인확인 정보는 뺀다). 끝인사(감사합니다)는 만족 신호라 남긴다."""
    return len(t.strip()) >= 2 and not _SKIP.search(t)


def flow(trend: list[dict]) -> dict:
    """고객 발화별 결과로 통화 전체 감정 요약 (LLM 없이도 남는 값)."""
    if not trend:
        return {"start": None, "end": None, "peak": None, "neg_ratio": 0, "neg": False}
    neg = [t for t in trend if t["polarity"] == "neg"]
    peak = max(neg, key=lambda t: (t["intensity"], t["confidence"])) if neg else None
    return {
        "start": trend[0]["name"], "end": trend[-1]["name"],
        "peak": peak["name"] if peak else None, "peak_intensity": peak["intensity"] if peak else 0,
        "neg_ratio": round(len(neg) / len(trend), 2), "neg": bool(neg),
    }
