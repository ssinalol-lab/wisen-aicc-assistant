# WiseN AI 엔진 서버 (ai-engine)

WiseN 백엔드가 `WISEN_AI_MODE=remote` 일 때 부르는 AI 엔진 API 서버다. 계약은 `docs/openapi/wisen-ai-engine-api.yaml`, 백엔드 `integration/ai/AiApi.java` 와 같다.

| 구성 | 내용 |
|---|---|
| API | FastAPI (Python 3.12+) |
| 흐름 | LangGraph: 답변·요약·AI QA·사전 처리 = 생성(sLLM) → 검증 → 실패 시 규칙 결과(status=fallback) |
| sLLM | vLLM OpenAI 호환 `/v1/chat/completions` (temperature 0, JSON 출력) |
| 임베딩 | BGE-M3 `/v1/embeddings` (1024차원, 64건씩 묶음 호출) |
| 벡터 DB | Qdrant (서버 `QDRANT_URL` 또는 로컬 파일 `QDRANT_PATH`) |
| 지식 원천 | 백엔드 `/api/v1/kms`·`/api/v1/consult-types`·`/api/v1/keywords/effective` |

## API

| 경로 | 처리 | sLLM |
|---|---|---|
| `POST /ta/analyze` | 상담유형 분류: 대화 임베딩 → KMS 청크 검색 → 유형 득표(65%) + 유형명 유사도(35%), 키워드는 업무용어 사전에서 | - |
| `POST /assist/recommend` | 하이브리드 검색(벡터 0.6 + BM25 0.4), 유형 가점 0.1, 중복 묶음은 대표 문서 하나 | - |
| `POST /assist/answer` | 근거 지식(kms_nos) 안에서 고객에게 읽어 줄 답변 2~4문장 | O |
| `POST /summary/consult` | 문의·처리·결과 + 상담사 후속 약속(follow_ups) | O |
| `POST /qa/score` | 평가기준 항목별 채점, 0.5점 단위·배점 상한·근거 발화 보정. 실패 시 rule_scores 를 돌려줌 | O |
| `POST /kms/search` | KMS 검색 + 기준일·중복·상충 | - |
| `GET /kms/{n}` / `DELETE /kms/{n}` | 원문 조회 / 색인에서 삭제 | - |
| `POST /kms/index` → `GET /kms/index/{job}` | 사전 처리(재임베딩, 처리 절차·기준일 추출, 같은 유형의 비슷한 문서(코사인 0.9 이상) 중복·상충 판정) | O |
| `POST /kms/sync` | 백엔드 KMS 전체를 다시 읽고 바뀐 청크만 임베딩 | - |
| `GET /health` | status, llm, index, kms_count, model | - |

sLLM 으로 보내기 전에 주민·카드·휴대폰·계좌·이메일 형식을 마스킹한다. 오류 본문은 `{"detail":{"error_code","message","conversation_id"}}`.

## 실행

```bash
python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env   # 주소·키 입력 (저장소에 올리지 않음)
set -a; . ./.env; set +a
.venv/bin/uvicorn wisen_engine.app:app --port 8000
# 백엔드
WISEN_AI_MODE=remote WISEN_AI_BASE_URL=http://localhost:8000 mvn spring-boot:run
```

Docker: `docker compose up -d --build` (Qdrant 함께 실행).

LLM_BASE_URL·EMB_BASE_URL 을 비우면 sLLM 없이(모든 생성 API 가 fallback) 글자 n-gram 임베딩으로 돈다. 개발·시험용이다.

## 시험

```bash
.venv/bin/python -m pytest -q tests   # 모의 sLLM·임베딩, 14건
```

## BMT 측정 (2026-12-22, gemma-4-26b AWQ 4bit·BGE-M3, KMS 139건·청크 354개)

| API | 엔진 응답 | 백엔드 제한 |
|---|---|---|
| 유형 분류 | 0.3~0.6초 | 1.5초 |
| 지식 추천 | 0.3~0.6초 | 1.5초 |
| 답변 생성 | 0.5~2.0초 | 3초 |
| 요약 | 0.8~1.4초 (통화 종료 → 요약 표시 0.9초) | 5초 |
| AI QA 채점 (9항목) | 2.2~3.4초 | 30초 |
| 사전 처리 | 문서당 약 1.1초 | - |
| 최초 전체 임베딩 | 약 100초 (이후 재시작은 바뀐 청크만) | - |

## 감정 분석

`/ta/analyze`·`/summary/consult` 응답의 `emotion`. 임베딩 시드 분류(발화마다, LLM 없음) + 통화 종료 때 Gemma 4 가 감정 흐름 한 문장. 시드·단어 규칙은 `wisen_engine/emotion.py`. 자세한 내용은 docs/engine-integration.md B-2.

## 운영 전 보완

- 키워드 점수는 메모리 BM25 다. 실제 KMS 7,356건 규모에서는 Qdrant sparse 벡터(BGE-M3 sparse) 로 옮긴다.
- 고객사별로 답이 다른 문서는 Qdrant payload 필터(고객사·채널)를 추가한다.
- (반영됨) 백엔드는 KMS 등록·수정·삭제·되돌리기·파일 반영 때 1.5초 동안 모아 `POST /kms/index`(kms_nos, force)·`DELETE /kms/{n}` 을 부른다(`integration/ai/KmsEngineSync`). 결과는 `GET /api/v1/system/engines` 의 `ai.kmsSync`.
