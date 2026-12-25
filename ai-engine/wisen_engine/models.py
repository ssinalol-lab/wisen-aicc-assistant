"""요청 모델 (AI 엔진 API 계약, snake_case). 검사 순서를 계약대로 맞추려고 대부분 선택 필드로 두고 엔진에서 검사한다."""
from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict


class _M(BaseModel):
    model_config = ConfigDict(extra="ignore")


class TaRequest(_M):
    conversation_id: Optional[str] = None
    history: Optional[list[dict]] = None
    with_candidates: Optional[bool] = False
    model: Optional[str] = None


class RecommendRequest(_M):
    conversation_id: Optional[str] = None
    cntnt: Optional[str] = None
    history: Optional[list[dict]] = None
    type_code: Optional[str] = None
    top_k: Optional[int] = 3
    model: Optional[str] = None


class AnswerRequest(_M):
    conversation_id: Optional[str] = None
    cntnt: Optional[str] = None
    history: Optional[list[dict]] = None
    kms_nos: Optional[list[int]] = None
    model: Optional[str] = None


class SummaryRequest(_M):
    conversation_id: Optional[str] = None
    history: Optional[list[dict]] = None
    kms_refs: Optional[list[int]] = None
    model: Optional[str] = None


class RubricItem(_M):
    id: Optional[str] = None
    area: Optional[str] = None
    name: Optional[str] = None
    weight: int = 0
    method: Optional[str] = None
    scope: Optional[str] = None
    scope_count: Optional[int] = None
    keywords: Optional[str] = None
    tip: Optional[str] = None
    critical: Optional[bool] = None


class Rubric(_M):
    id: Optional[str] = None
    version: Optional[int] = None
    items: Optional[list[RubricItem]] = None


class ItemScore(_M):
    id: str
    score: Optional[float] = None
    reason: Optional[str] = None
    evidence: Optional[list[int]] = None


class QaScoreRequest(_M):
    conversation_id: Optional[str] = None
    history: Optional[list[dict]] = None
    rubric: Optional[Rubric] = None
    kms_refs: Optional[list[int]] = None
    rule_scores: Optional[list[ItemScore]] = None
    model: Optional[str] = None


class DraftRequest(_M):
    conversations: Optional[list[list[dict]]] = None
    type_code: Optional[str] = None
    kms_refs: Optional[list[int]] = None
    model: Optional[str] = None


class SearchRequest(_M):
    query: Optional[str] = None
    top_k: Optional[int] = 3
    model: Optional[str] = None


class IndexRequest(_M):
    kms_nos: Optional[list[int]] = None
    force: Optional[bool] = False
    model: Optional[str] = None
