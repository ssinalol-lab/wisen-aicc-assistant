from wisen_engine.clients import FakeLlm, NoLlm
from tests.conftest import wait_job

H = [{"customer": "비밀번호를 다섯 번 틀려서 잠겼어요"}, {"agent": "본인 확인 후 초기화 도와드리겠습니다"},
     {"customer": "네 생년월일은 900101 입니다"}, {"agent": "초기화되었습니다. 감사합니다"}]


def err(r, status, code):
    assert r.status_code == status, r.text
    assert r.json()["detail"]["error_code"] == code


def test_health(client):
    j = client.get("/health").json()
    assert j["status"] == "ok" and j["index"] == "ready" and j["kms_count"] == 5


def test_ta(client):
    j = client.post("/ta/analyze", json={"conversation_id": "c1", "history": H, "with_candidates": True}).json()
    assert j["category"]["code"] == "CT2000203"
    assert j["candidates"][0]["rank"] == 1 and len(j["candidates"]) == 3
    assert "비밀번호" in j["keywords"]
    err(client.post("/ta/analyze", json={"conversation_id": "c1", "history": [{"agent": "안녕하세요"}]}), 400, "CONTENT_REQUIRED")


def test_recommend_collapse_and_boost(client):
    j = client.post("/assist/recommend", json={"conversation_id": "c1", "cntnt": "비밀번호 오류 횟수 초과로 잠겼어요", "history": [], "top_k": 5}).json()
    nos = [s["kms_no"] for s in j["sources"]]
    assert 5 not in nos and 2 in nos  # 2·5 중복 묶음은 대표(2) 하나만
    assert j["steps"] and j["timing"]["llm_ms"] == 0
    q = {"conversation_id": "c1", "cntnt": "배송 반품 일정", "history": [], "top_k": 5}
    base = [s["kms_no"] for s in client.post("/assist/recommend", json=q).json()["sources"]]
    boost = [s["kms_no"] for s in client.post("/assist/recommend", json={**q, "type_code": "CT1000401"}).json()["sources"]]
    assert boost.index(4) <= base.index(4) and boost[0] in (3, 4)
    err(client.post("/assist/recommend", json={"cntnt": "x", "history": [], "top_k": 11}), 422, "VALIDATION_ERROR")
    err(client.post("/assist/recommend", json={"cntnt": "x"}), 422, "VALIDATION_ERROR")
    err(client.post("/assist/recommend", json={"cntnt": " ", "history": []}), 400, "CONTENT_REQUIRED")
    err(client.post("/assist/recommend", json={"cntnt": "가" * 2001, "history": []}), 400, "CONTENT_TOO_LONG")


def test_answer(client, make_client):
    j = client.post("/assist/answer", json={"conversation_id": "c1", "cntnt": "잠겼어요", "history": H, "kms_nos": [2, 1]}).json()
    assert j["status"] == "ok" and j["sources"] == [{"kms_no": 2, "title": "[비밀번호초기화] 비밀번호 오류 횟수 초과"}]
    err(client.post("/assist/answer", json={"cntnt": "x", "history": [], "kms_nos": [999]}), 404, "KMS_NOT_FOUND")
    err(client.post("/assist/answer", json={"cntnt": "x", "history": [], "kms_nos": []}), 400, "CONTENT_REQUIRED")
    err(client.post("/assist/answer", json={"cntnt": "x", "history": [], "kms_nos": [1, 2, 3, 4, 5, 1]}), 422, "VALIDATION_ERROR")
    j = make_client(NoLlm()).post("/assist/answer", json={"conversation_id": "c1", "cntnt": "x", "history": [], "kms_nos": [1]}).json()
    assert j["status"] == "fallback" and j["rcmd_cntnt"].startswith("추가정보")


def test_answer_masks_pii(client, fake_llm):
    client.post("/assist/answer", json={"cntnt": "제 번호 010-1234-5678 이고 카드 1234-5678-9012-3456", "history": [], "kms_nos": [1]})
    sent = fake_llm.calls[-1][1]
    assert "010-1234-5678" not in sent and "5678-9012" not in sent


def test_summary(client, make_client):
    j = client.post("/summary/consult", json={"conversation_id": "c1", "history": H}).json()
    assert j["status"] == "ok" and j["follow_ups"] == ["내일 재확인 전화"]
    err(client.post("/summary/consult", json={"history": H[:1]}), 400, "CONTENT_REQUIRED")
    err(client.post("/summary/consult", json={"history": H, "kms_refs": list(range(11))}), 422, "VALIDATION_ERROR")
    err(client.post("/summary/consult", json={"history": [{"customer": "가" * 10001}, {"agent": "나" * 10000}]}), 400, "CONTENT_TOO_LONG")
    j = make_client(NoLlm()).post("/summary/consult", json={"conversation_id": "c1", "history": H}).json()
    assert j["status"] == "fallback" and "잠겼" in j["inquiry"]


RUB = {"id": "r1", "version": 1, "items": [{"id": "greet", "area": "인사", "name": "첫인사", "weight": 5, "method": "kw_any", "keywords": "안녕하세요"},
                                           {"id": "close", "area": "인사", "name": "끝인사", "weight": 5, "method": "kw_any", "keywords": "감사합니다"}]}


def test_qa(client, make_client):
    j = client.post("/qa/score", json={"conversation_id": "c1", "history": H, "rubric": RUB, "kms_refs": [2]}).json()
    by = {x["id"]: x for x in j["items"]}
    assert by["greet"]["score"] == 4.5 and by["greet"]["evidence"] == [0]  # 0.5 단위, 범위 밖·중복 제거
    assert by["close"]["score"] == 5  # 배점 상한
    assert j["total"] == 95.0 and j["confidence"] == 88 and j["status"] == "ok"
    rule = [{"id": "greet", "score": 0, "reason": "규칙", "evidence": []}, {"id": "close", "score": 5, "reason": "규칙", "evidence": [3]}]
    j = make_client(NoLlm()).post("/qa/score", json={"conversation_id": "c1", "history": H, "rubric": RUB, "rule_scores": rule}).json()
    assert j["status"] == "fallback" and j["total"] == 50.0


def test_qa_validation_order(client):
    err(client.post("/qa/score", json={"history": H, "rubric": RUB}), 422, "VALIDATION_ERROR")
    err(client.post("/qa/score", json={"conversation_id": "c", "history": H, "rubric": {"items": [{"id": "a b", "weight": 1}]}}), 422, "VALIDATION_ERROR")
    err(client.post("/qa/score", json={"conversation_id": "c", "history": [], "rubric": {"items": []}}), 400, "CONTENT_REQUIRED")
    err(client.post("/qa/score", json={"conversation_id": "c", "history": H, "rubric": {"items": []}}), 422, "VALIDATION_ERROR")
    err(client.post("/qa/score", json={"conversation_id": "c", "history": H, "rubric": RUB, "kms_refs": [77]}), 404, "KMS_NOT_FOUND")


def test_search_and_kms(client):
    j = client.post("/kms/search", json={"query": "반품 기한", "top_k": 3}).json()
    assert j["items"][0]["kms_no"] == 4 and 0 <= j["items"][0]["score"] <= 1
    j = client.post("/kms/search", json={"query": "배송 지연 송장", "top_k": 1}).json()
    assert j["items"][0]["related"] == [{"kms_no": 4, "relation": "상충", "note": "#4 반품 기한 안내가 다름"}]
    err(client.post("/kms/search", json={"query": "x", "top_k": 21}), 422, "VALIDATION_ERROR")
    assert client.get("/kms/3").json()["kms_no"] == 3
    err(client.get("/kms/99"), 404, "KMS_NOT_FOUND")


def test_delete_kms(client):
    assert client.delete("/kms/4").json()["status"] == "deleted"
    err(client.get("/kms/4"), 404, "KMS_NOT_FOUND")
    j = client.post("/kms/search", json={"query": "단순변심 반품", "top_k": 5}).json()
    assert 4 not in [x["kms_no"] for x in j["items"]]
    err(client.delete("/kms/4"), 404, "KMS_NOT_FOUND")


def test_index_job(client):
    a = client.post("/kms/index", json={"kms_nos": [1, 3]})
    assert a.status_code == 202 and a.json()["status"] == "queued" and a.json()["job_id"].startswith("idx_")
    j = wait_job(client, a.json()["job_id"])
    assert j["status"] == "done" and j["done"] == 2
    r1 = j["results"][0]
    assert r1["steps"] == ["본인 확인", "초기화"] and r1["base_date"] == "2026-11-01" and r1["status"] == "ok"
    err(client.get("/kms/index/idx_none"), 404, "JOB_NOT_FOUND")
    err(client.post("/kms/index", json={"kms_nos": [404]}), 404, "KMS_NOT_FOUND")
    # 사전 처리 결과가 검색 응답에 반영
    s = client.post("/kms/search", json={"query": "최초 로그인 초기비밀번호", "top_k": 1}).json()
    assert s["items"][0]["base_date"] == "2026-11-01"


def test_index_fallback_rules(make_client):
    c = make_client(NoLlm())
    j = wait_job(c, c.post("/kms/index", json={}).json()["job_id"])
    assert j["done"] == 5 and all(r["status"] == "ok" for r in j["results"])
    by = {r["kms_no"]: r for r in j["results"]}
    assert by[2]["representative"] and not by[5]["representative"]


def test_auth(make_client, fake_llm):
    from wisen_engine.config import Settings
    from wisen_engine.app import create_app
    from wisen_engine.clients import HashEmbedder
    from fastapi.testclient import TestClient
    from tests.conftest import FIX
    s = Settings(); s.kms_file, s.qdrant_path, s.qdrant_url, s.api_key = FIX, ":memory:", "", "k1"
    app = create_app(s, llm=fake_llm, embedder=HashEmbedder(), sync=False); app.state.engine.kb.sync()
    c = TestClient(app)
    err(c.post("/kms/search", json={"query": "반품"}), 401, "UNAUTHORIZED")
    assert c.post("/kms/search", json={"query": "반품"}, headers={"Authorization": "Bearer k1"}).status_code == 200
    assert c.get("/health").status_code == 200


def test_llm_bad_json_falls_back(make_client):
    c = make_client(FakeLlm(lambda t, s, u: {"wrong": 1}))
    j = c.post("/assist/answer", json={"cntnt": "x", "history": [], "kms_nos": [1]}).json()
    assert j["status"] == "fallback"


def test_emotion_in_ta_and_summary(client):
    c = client
    h = [{"agent": "안녕하세요 상담사 김하늘입니다"}, {"customer": "주문한 지 일주일이 넘었는데 아직도 안 왔어요 정말 화가 나네요"}]
    r = c.post("/ta/analyze", json={"conversation_id": "e1", "history": h}).json()
    e = r["emotion"]["customer"]
    assert e["polarity"] == "neg" and e["label"] in ("anger", "dissatisfied") and 0 <= e["confidence"] <= 100
    assert r["emotion"]["agent"]["label"] in ("warm", "neutral", "curt", "irritated")
    s = c.post("/summary/consult", json={"conversation_id": "e1", "history": h + [{"agent": "불편을 드려 죄송합니다 바로 확인해 드리겠습니다"}, {"customer": "덕분에 해결됐네요 정말 감사합니다"}]}).json()
    em = s["emotion"]
    assert len(em["trend"]) == 2 and em["neg"] is True and em["end"] == "만족"


def test_kms_draft(client, make_client):
    h = [{"customer": "비밀번호가 잠겼어요"}, {"agent": "본인 확인 후 초기화해 드리겠습니다"}]
    j = client.post("/kms/draft", json={"conversations": [h, h], "kms_refs": [2]}).json()
    assert j["status"] == "ok" and j["title"].startswith("비밀번호") and j["answer"]
    assert client.post("/kms/draft", json={"conversations": []}).status_code == 400
    assert make_client(NoLlm()).post("/kms/draft", json={"conversations": [h]}).json()["status"] == "fallback"


def test_mask_spoken_numbers():
    from wisen_engine.engine import mask
    assert "1234567" not in mask("900101 다시 1234567") and "5678" not in mask("카드 1234, 5678, 9012, 3456")
    assert mask("일이삼사 오육칠팔 구공일이 삼사오육이요").startswith("********")
    assert mask("이 일이 사실이면 취소할게요") == "이 일이 사실이면 취소할게요"
