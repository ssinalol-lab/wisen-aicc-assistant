import json
import os
import time

import pytest
from fastapi.testclient import TestClient

from wisen_engine.clients import FakeLlm, HashEmbedder
from wisen_engine.config import Settings

os.environ["WISEN_ENGINE_NO_APP"] = "1"
from wisen_engine.app import create_app  # noqa: E402

FIX = os.path.join(os.path.dirname(__file__), "fixture.json")


def handler(task, system, user):
    if task == "answer":
        return {"answer": "본인 확인 후 비밀번호 오류 횟수를 초기화해 드리겠습니다.", "used": [2], "answerable": True}
    if task == "summary":
        return {"inquiry": "비밀번호 잠김 문의", "action": "본인 확인 후 오류 횟수 초기화", "result": "재로그인 안내 완료", "follow_ups": ["내일 재확인 전화"]}
    if task == "qa":
        return {"items": [{"id": "greet", "sc": 4.7, "why": "인사함", "ev": [0, 0, 99]}, {"id": "close", "sc": 9, "why": "끝인사", "ev": [3]}], "conf": 88, "comment": "양호"}
    if task == "index":
        return {"steps": ["본인 확인", "초기화"], "base_date": "2026-11-01"}
    if task == "draft":
        return {"title": "비밀번호가 잠겼을 때 어떻게 하나요?", "answer": "본인 확인 후 오류 횟수를 초기화합니다."}
    if task == "relation":
        return {"relation": "중복", "note": ""}
    return None


@pytest.fixture
def fake_llm():
    return FakeLlm(handler)


@pytest.fixture
def make_client():
    def mk(llm):
        s = Settings()
        s.kms_file, s.qdrant_path, s.qdrant_url, s.api_key = FIX, ":memory:", "", ""
        app = create_app(s, llm=llm, embedder=HashEmbedder(), sync=False)
        app.state.engine.kb.sync()
        return TestClient(app)
    return mk


@pytest.fixture
def client(make_client, fake_llm):
    return make_client(fake_llm)


def wait_job(c, jid):
    for _ in range(100):
        j = c.get(f"/kms/index/{jid}").json()
        if j["status"] in ("done", "failed"):
            return j
        time.sleep(0.05)
    raise AssertionError("job timeout")
