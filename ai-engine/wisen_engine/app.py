"""FastAPI 앱. 경로는 백엔드 RemoteAiEngine 이 부르는 것과 같다.

실행: uvicorn wisen_engine.app:app --host 0.0.0.0 --port 8000
"""
from __future__ import annotations

import hmac
import logging
import os
import threading
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from . import __version__
from . import errors as E
from .clients import make_embedder, make_llm
from .config import Settings
from .engine import Engine
from .models import (AnswerRequest, IndexRequest, DraftRequest, QaScoreRequest, RecommendRequest, SearchRequest, SummaryRequest, TaRequest)
from .store import KnowledgeStore

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("wisen.engine")


def create_app(settings: Settings | None = None, llm=None, embedder=None, source=None, sync: bool = True) -> FastAPI:
    s = settings or Settings()
    emb = embedder or make_embedder(s)
    kb = KnowledgeStore(s, emb, source)
    eng = Engine(s, kb, llm or make_llm(s))
    @asynccontextmanager
    async def lifespan(_app):
        if sync:
            def run():
                # 백엔드가 늦게 뜨는 경우(docker compose 동시 기동)를 위해 10초 간격으로 5분까지 다시 시도한다
                for i in range(30):
                    try:
                        kb.sync()
                        try:
                            eng.emo.warm()  # 감정 시드 임베딩 (첫 통화 지연 방지)
                        except Exception:  # noqa: BLE001
                            log.warning("감정 시드 임베딩 실패, 첫 요청 때 다시 시도")
                        return
                    except Exception as e:  # noqa: BLE001
                        if i == 29:
                            log.exception("KMS 동기화 실패 (POST /kms/sync 로 다시 시도)")
                        else:
                            log.warning("KMS 동기화 대기 (%d/30): %s", i + 1, e)
                            time.sleep(10)
            threading.Thread(target=run, daemon=True).start()
        yield

    app = FastAPI(lifespan=lifespan, title="WiseN AI 엔진 API", version=__version__,
                  description="WiseN 백엔드가 부르는 AI 엔진 서버. 분류·추천·답변·요약·AI QA·KMS 검색·사전 처리.")
    app.state.engine = eng

    @app.middleware("http")
    async def _timing(req: Request, call_next):
        t0 = time.monotonic()
        res = await call_next(req)
        log.info("%s %s %s %dms", req.method, req.url.path, res.status_code, (time.monotonic() - t0) * 1000)
        return res

    @app.exception_handler(RequestValidationError)
    async def _val(req: Request, exc: RequestValidationError):
        e = exc.errors()[0] if exc.errors() else {}
        loc = ".".join(str(x) for x in e.get("loc", []) if x != "body")
        return JSONResponse(status_code=422, content={"detail": {"error_code": "VALIDATION_ERROR", "message": f"{loc}: {e.get('msg', '형식 오류')}", "conversation_id": None}})

    def auth(req: Request):
        if not s.api_key:
            return
        h = req.headers.get("authorization", "")
        got = h[7:] if h.lower().startswith("bearer ") else req.headers.get("x-api-key", "")
        if not hmac.compare_digest(got.encode(), s.api_key.encode()):
            raise E.EngineError(401, "UNAUTHORIZED", "인증 키가 올바르지 않습니다.")

    dep = [Depends(auth)]

    @app.get("/health")
    def health():
        return eng.health()

    @app.post("/ta/analyze", dependencies=dep)
    def ta(r: TaRequest):
        return eng.ta(r)

    @app.post("/assist/recommend", dependencies=dep)
    def recommend(r: RecommendRequest):
        return eng.recommend(r)

    @app.post("/assist/answer", dependencies=dep)
    def answer(r: AnswerRequest):
        return eng.answer(r)

    @app.post("/summary/consult", dependencies=dep)
    def summary(r: SummaryRequest):
        return eng.summary(r)

    @app.post("/qa/score", dependencies=dep)
    def qa(r: QaScoreRequest):
        return eng.qa_score(r)

    @app.post("/kms/search", dependencies=dep)
    def search(r: SearchRequest):
        return eng.search(r)

    @app.post("/kms/draft", dependencies=dep)
    def draft(r: DraftRequest):
        """신규 지식 후보 초안 (배치용). 등록은 백엔드에서 관리자가 승인할 때만 한다."""
        return eng.draft(r)

    @app.post("/kms/index", dependencies=dep, status_code=202)
    def index(r: IndexRequest | None = None):
        return eng.index(r)

    @app.get("/kms/index/{job_id}", dependencies=dep)
    def index_job(job_id: str):
        return eng.index_job(job_id)

    @app.post("/kms/sync", dependencies=dep)
    def kms_sync(wait: bool = False):
        """백엔드 KMS·유형·용어 전체를 다시 읽고 바뀐 청크만 임베딩. 기본은 바로 돌려주고 뒤에서 처리(wait=true 면 끝까지 기다림)."""
        if wait:
            return kb.sync()
        threading.Thread(target=kb.sync, daemon=True).start()
        return {"status": "started"}

    @app.get("/kms/{kms_no}", dependencies=dep)
    def kms(kms_no: int):
        return eng.kms(kms_no)

    @app.delete("/kms/{kms_no}", dependencies=dep)
    def kms_delete(kms_no: int):
        return eng.delete_kms(kms_no)

    return app


app = create_app() if os.environ.get("WISEN_ENGINE_NO_APP") != "1" else None
