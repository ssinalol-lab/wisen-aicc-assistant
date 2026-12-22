"""계약 오류 본문 {"detail": {"error_code", "message", "conversation_id"}}."""
from __future__ import annotations

from fastapi import HTTPException


class EngineError(HTTPException):
    def __init__(self, status: int, code: str, message: str, cid: str | None = None):
        super().__init__(status_code=status, detail={"error_code": code, "message": message, "conversation_id": cid})


def required(field: str, cid: str | None = None) -> EngineError:
    return EngineError(400, "CONTENT_REQUIRED", f"{field}는 비어 있을 수 없습니다.", cid)


def too_long(field: str, mx: int, cid: str | None = None) -> EngineError:
    return EngineError(400, "CONTENT_TOO_LONG", f"{field}는 {mx:,}자 이하입니다.", cid)


def invalid(msg: str, cid: str | None = None) -> EngineError:
    return EngineError(422, "VALIDATION_ERROR", msg, cid)


def kms_not_found(n: int, cid: str | None = None) -> EngineError:
    return EngineError(404, "KMS_NOT_FOUND", f"KMS {n}번이 없습니다.", cid)
