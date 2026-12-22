"""환경 변수 설정. 키 값은 코드·로그에 남기지 않는다."""
from __future__ import annotations

import os
from dataclasses import dataclass, field


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def _int(name: str, default: int) -> int:
    try:
        return int(_env(name, str(default)))
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(_env(name, str(default)))
    except ValueError:
        return default


@dataclass
class Settings:
    # sLLM (vLLM OpenAI 호환). 예: https://<host>/vllm/v1
    llm_base_url: str = field(default_factory=lambda: _env("LLM_BASE_URL"))
    llm_api_key: str = field(default_factory=lambda: _env("LLM_API_KEY"))
    llm_model: str = field(default_factory=lambda: _env("LLM_MODEL", "gemma-4-26b"))
    llm_health_url: str = field(default_factory=lambda: _env("LLM_HEALTH_URL"))  # 비우면 base_url 의 /v1 앞 + /health
    llm_system_as_user: bool = field(default_factory=lambda: _env("LLM_SYSTEM_AS_USER", "false").lower() == "true")
    llm_concurrency: int = field(default_factory=lambda: _int("LLM_CONCURRENCY", 8))
    # 임베딩 (OpenAI 호환 /v1/embeddings). 예: https://<host>/v1
    emb_base_url: str = field(default_factory=lambda: _env("EMB_BASE_URL"))
    emb_api_key: str = field(default_factory=lambda: _env("EMB_API_KEY"))
    emb_key_header: str = field(default_factory=lambda: _env("EMB_KEY_HEADER", "X-API-Key"))  # X-API-Key 또는 Authorization
    emb_model: str = field(default_factory=lambda: _env("EMB_MODEL", "bge-m3"))
    emb_dim: int = field(default_factory=lambda: _int("EMB_DIM", 1024))
    emb_batch: int = field(default_factory=lambda: _int("EMB_BATCH", 64))
    emb_max_chars: int = field(default_factory=lambda: _int("EMB_MAX_CHARS", 8000))
    # 벡터 DB. QDRANT_URL 이 있으면 서버, 없으면 QDRANT_PATH 로컬 파일, 그것도 ":memory:" 면 메모리
    qdrant_url: str = field(default_factory=lambda: _env("QDRANT_URL"))
    qdrant_api_key: str = field(default_factory=lambda: _env("QDRANT_API_KEY"))
    qdrant_path: str = field(default_factory=lambda: _env("QDRANT_PATH", "./data/qdrant"))
    collection: str = field(default_factory=lambda: _env("QDRANT_COLLECTION", "wisen_kms"))
    # 지식 원천: WiseN 백엔드 API 또는 JSON 파일
    backend_url: str = field(default_factory=lambda: _env("WISEN_BACKEND_URL", "http://localhost:8080"))
    backend_user: str = field(default_factory=lambda: _env("WISEN_BACKEND_USER", "S0001"))  # 시연 인증 X-User-Id
    backend_token: str = field(default_factory=lambda: _env("WISEN_BACKEND_TOKEN"))  # 운영 Bearer
    kms_file: str = field(default_factory=lambda: _env("KMS_FILE"))  # {"kms":[...],"types":[...],"terms":[...]}
    # 이 엔진 서버 인증 (선택). 백엔드 WISEN_AI_API_KEY 와 같은 값
    api_key: str = field(default_factory=lambda: _env("ENGINE_API_KEY"))
    # 검색
    alpha: float = field(default_factory=lambda: _float("SEARCH_ALPHA", 0.6))  # 벡터 비중 (나머지 키워드)
    # sLLM 시간 제한(초). 백엔드 제한(답변 3·요약 5·QA 30)보다 짧게
    answer_timeout: float = field(default_factory=lambda: _float("ANSWER_TIMEOUT", 2.6))
    summary_timeout: float = field(default_factory=lambda: _float("SUMMARY_TIMEOUT", 4.6))
    qa_timeout: float = field(default_factory=lambda: _float("QA_TIMEOUT", 27))
    index_timeout: float = field(default_factory=lambda: _float("INDEX_TIMEOUT", 30))
    emb_timeout: float = field(default_factory=lambda: _float("EMB_TIMEOUT", 3))
    index_llm: bool = field(default_factory=lambda: _env("INDEX_LLM", "true").lower() == "true")  # 사전 처리에 sLLM 추출 사용

    @property
    def llm_on(self) -> bool:
        return bool(self.llm_base_url)

    @property
    def emb_on(self) -> bool:
        return bool(self.emb_base_url)
