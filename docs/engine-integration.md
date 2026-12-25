# 엔진 연동 명세 (STT · AI 엔진 · sLLM)

WiseN 백엔드(Spring Boot)가 실제 엔진과 붙는 경계를 정리한 문서입니다. 엔진 서버가 준비되면 설정만 바꿔 연결하고, 엔진이 없거나 실패하면 백엔드 내장 규칙 엔진으로 자동 대체합니다.

| 경계 | 방향 | 방식 | 기준 문서 | 상태 |
|---|---|---|---|---|
| A. STT 실시간 스트리밍 (IF-06) | 백엔드 → STT 서버 | WebSocket (백엔드가 클라이언트) | STT 서버 WebSocket 가이드 v2.0.3 (변경 가능) | 구현, 내장 시뮬레이터·가짜 서버로 시험 |
| B. AI 엔진 (TA·추천·답변·요약·KMS 검색·AI QA 채점) | 백엔드 → AI 엔진 서버 | REST JSON | 현대이지웰 BMT Mock API 명세서 1차안 | 구현, 내장 엔진으로 시험 |
| C. sLLM 직접 호출 (AI 엔진이 없을 때 QA 채점) | 백엔드 → vLLM | OpenAI 호환 `/v1/chat/completions` | — | 대체 경로 (시간 제한·차단기) |
| E. POC 연동 서버 (상담 분석 API v1) | 백엔드 → POC 서버 | REST JSON + WebSocket, `X-API-Key` | 상담 분석 API 명세서 0.0.1 (2026-12-21) | 구현, 명세서대로 만든 모의 서버로 시험. 통합 어드민에서 주소·키 입력 |
| D. 화면 실시간 전달 (IF-10) | 백엔드 → 화면 | STOMP `/topic/call/{callId}` | 설계서 "실시간 스트리밍 설계" | 동작 |

AI 엔진 서버 안의 구성(vLLM Gemma 계열 sLLM, BGE-M3 임베딩, Qdrant 벡터 검색, LangGraph 오케스트레이션)은 엔진 쪽 구현입니다. 백엔드는 B의 계약만 알고, 엔진 내부를 바꿔도 백엔드는 바뀌지 않습니다.

계약 파일:
- [openapi/wisen-ai-engine-api.yaml](openapi/wisen-ai-engine-api.yaml): B. AI 엔진 계약 (경로·필드가 Mock API 명세서와 같음)
- [openapi/wisen-app-api.yaml](openapi/wisen-app-api.yaml): 화면 ↔ 백엔드 응용 API 전체
- [asyncapi/wisen-stt-stream.yaml](asyncapi/wisen-stt-stream.yaml): A. STT WebSocket 메시지
- 서버를 띄우면 http://localhost:8080/swagger-ui.html 에서 바로 호출해 볼 수 있습니다.

## 1. BMT 실시간 흐름과 지연 측정 지점

```
녹취 WAV 업로드 ─▶ 백엔드: WAV 해석 · 채널 분리 · 8kHz 16-bit PCM 변환
                     │  상담사 채널 ─▶ STT 세션 TX ┐  200ms 패킷을 실시간 속도로 송출   (T1 패킷 송출 시각)
                     │  고객 채널   ─▶ STT 세션 RX ┘
                     ◀─ STT 결과 TEXT (endPoint=false 자막 / true 확정)                  (T2 확정 수신)
                     ├─▶ 화면 STOMP: partial · segment                                   (T3 화면 전달)
                     ├─▶ 내장 엔진: 실시간 QA 체크 · 감정 · 마스킹 (수 ms)
                     └─▶ (고객 발화면) AI 엔진: /ta/analyze → /assist/recommend → /assist/answer
                            ├─ 분류·키워드 표시                                           (T4)
                            ├─ 출처·처리 절차 표시                                        (T5)
                            └─ 추천 답변 표시                                             (T6)
통화 종료 ─▶ /summary/consult (상담 중 추천된 KMS 번호를 kms_refs 로) ─▶ 요약 초안      (T7)
         └▶ AI QA 채점 (규칙 엔진 즉시, AI 엔진 /qa/score 또는 sLLM 으로 재채점)
```

| 지표 | 계산 | 목표 | 화면·API에서 보는 곳 |
|---|---|---|---|
| STT 확정 지연 | T2 − (결과 endTime 에 해당하는 패킷의 T1) | 1.5초 | segment 이벤트 `sttMs`, 응답 시간 표 "STT 확정 #n" |
| STT 연결 | 연결 시작 → CALLSTART result=true | 1초 | "STT 연결·CALLSTART (상담사/고객)" |
| 엔진 단계별 | 각 응답의 `elapsed_ms` | TA 1초, 추천 1.5초, 답변 2.5초 | "엔진 TA·지식 추천·답변 생성 #n", analysis 이벤트 `engine` |
| 발화 확정 → 추천 표시 | T2 → T5, T2 → T6 | 평균 3초 (RFP PER-004) | "발화 확정 → 출처·절차 표시 / 추천 답변 표시 #n" |
| 통화 종료 → 요약 | 종료 → T7 | 3초 (RFP PER-004는 5초) | "통화 종료 → 요약" |

## 2. A. STT 실시간 스트리밍

백엔드가 STT 서버에 WebSocket 클라이언트로 붙습니다. 방향(direction)마다 세션을 하나씩 엽니다.

| 항목 | 값 | 설정 키 (환경 변수) |
|---|---|---|
| 접속 주소 | `wss://host:port/경로` | `wisen.engine.stt.ws-url` (`WISEN_STT_WS_URL`) |
| 접속 대상 | `wisen` + `ws-url` = 실제 STT 서버. 그 밖(`script`, 기본)은 내장 STT 시뮬레이터 `ws://127.0.0.1:{port}/stt-sim/stream` | `wisen.engine.stt.mode` (`WISEN_STT_MODE`) |
| 음성 | PCM signed 16-bit LE, mono, WAV 헤더 없음 | 고정 |
| 샘플레이트 | 8,000Hz (STT 서버 설정값) | `sample-rate` (`WISEN_STT_SAMPLE_RATE`) |
| 패킷 크기 | 3,200 bytes = 200ms, 세션 안에서 고정 (마지막 패킷은 0으로 채움) | `payload-bytes` (`WISEN_STT_PAYLOAD_BYTES`) |
| 화자 | 스테레오 녹취의 채널 분리. 상담사 채널 → TX, 고객 채널 → RX. Amazon Connect 녹취 기준 상담사 = 채널 1 | `agent-channel` |
| conId · division | `IN`, 센터명 | `con-id`, `division` (`WISEN_STT_DIVISION`) |
| CALLSTART 응답 대기 | 3초. 응답이 없거나 result=false 면 그 세션 실패 | `control-timeout-ms` |
| CALLEND 응답 대기 | 10초. 서버가 미처리 결과를 다 보낸 뒤 응답 | `final-timeout-ms` |
| 인증 | 규격에 없음. 필요하면 `Authorization: Bearer` 헤더 | `api-key` (`WISEN_STT_API_KEY`) |

메시지 순서 (자세한 필드는 AsyncAPI 파일):

1. CALLSTART `{"requestType":"CALLSTART","uid":"<통화ID>","ext":"<상담사 사번>","conId":"IN","direction":"TX","division":"…","tag1":"<사번>","tag2":"<시나리오>","tag3":"bmt-recording"}`
2. 응답 `{"responseType":"CALLSTART", …, "result":true}`
3. 음성 패킷 반복: `"PVO"` + JSON 길이 4자리 ASCII + `{"id":"<통화ID>","direction":"TX","payloadSize":3200}` + PCM 3,200 bytes
4. 결과 (병행 수신): `{"uid","direction","responseType":"TEXT","transcripts":[{"text","endPoint","startTime","endTime","words":[{"word","startTime","endTime","confidence"}]}]}`
5. CALLEND `{"requestType":"CALLEND","uid","direction"}` → 응답 `{"responseType":"CALLEND", …, "result":true}` → 연결 종료

| 상황 | 백엔드 처리 |
|---|---|
| endPoint=false | 화면 자막만 갱신 (`partial` 이벤트), 분석하지 않음 |
| endPoint=true | 통화 발화로 넣고 분석 (`segment` 이벤트에 `sttMs`, `audioMs`, `confidence`) |
| 종료 코드 1001 / 1002 / 1011 / 1013 | 무수신 타임아웃 / 전송 오류 / 제어 메시지 오류 / 동시 접속 한도·라이선스. 화면에 알림, 차단기에 실패로 기록 |
| 3번 연속 실패 | 30초 동안 새 송출을 막음 (`/api/v1/system/engines` 의 `stt.breaker`) |
| 모노 녹취 | STT 서버가 화자 분리를 하지 않으므로 RX 한 세션으로 보내고 전체를 고객 발화로 처리 (화면에 알림). BMT 녹취는 스테레오로 준비 |

백엔드 API:

| 메서드·경로 | 내용 |
|---|---|
| `POST /api/v1/calls/{id}/recording` (multipart `file`, `speed`) | 녹취 WAV(PCM·μ-law·A-law, 8k/16k, 모노·스테레오)를 받아 송출 시작. 응답: 길이, 원본 샘플레이트·채널, 세션 목록 |
| `POST /api/v1/calls/{id}/recording:stop` | 송출 중지 (CALLEND 후 종료) |
| `POST /api/v1/ingest/stt/{callId}/segments` | 운영에서 push 방식 게이트웨이를 쓸 때의 수신 경로. 헤더 `X-Engine-Token` |

상담 화면: STT 모드가 켜져 있으면 상담 입력 카드에 "녹취 WAV → STT 실시간 송출"과 배속 선택, 송출 진행이 보입니다.

## 3. B. AI 엔진 계약 (BMT Mock API 명세서 1차안)

| 기능 | 메서드·경로 | 백엔드가 부르는 시점 | 시간 제한 (설정 키) |
|---|---|---|---|
| TA | `POST /ta/analyze` | 고객 발화가 확정될 때마다 (`with_candidates=true`, 후보는 confidence 내림차순 최소 2개. 1개만 오면 앱이 2순위를 내장 검색 분류로 채워 "보조"로 표시) | 1.5초 (`ta-ms`) |
| 지식 추천 (출처·절차) | `POST /assist/recommend` | TA 직후, `type_code` = TA 소분류. 앱이 결과를 KMS `kind` 로 업무지식(doc)과 FAQ(faq)로 나눔(고객사 12/18 답변: 같은 엔진, 대상만 구분). 스크립트·다음 할 일(NBA)은 엔진을 부르지 않고 앱의 등록 스크립트·룰로 계산 | 1.5초 (`recommend-ms`) |
| 추천 답변 | `POST /assist/answer` | 추천 직후, `kms_nos` = 추천 출처 (최대 5) | 3초 (`answer-ms`) |
| AI Summary | `POST /summary/consult` | 통화 종료 1회, `kms_refs` = 상담 중 추천된 번호 (최대 10). 응답 `follow_ups`(선택, 약속·후속 조치 문장 배열)를 주면 AI Summary 탭 "약속·후속 조치"에 먼저 표시 | 5초 (`summary-ms`) |
| AI QA 채점 | `POST /qa/score` | 통화 종료 직후 (규칙 채점 뒤 비동기), 품질관리 화면의 재채점 | 30초 (`qa-ms`) |
| KMS 검색 | `POST /kms/search` | 상담사가 검색할 때 | 3초 (`search-ms`) |
| KMS 원문 | `GET /kms/{kms_no}` | — | 2초 |
| 사전 처리 | `POST /kms/index`, `GET /kms/index/{job_id}` | 운영자 (`POST /api/v1/admin/kms-index`) | 10초 (`index-ms`) |
| 상태 | `GET /health` | 엔진 상태 화면 | 2초 |

공통: `conversation_id` = WiseN 통화 ID, `history` = `[{"customer":"…"} | {"agent":"…"}]` 시간 순, 개인정보는 마스킹한 문장을 보냅니다. 오류 본문은 `{"detail":{"error_code","message","conversation_id"}}`, sLLM 실패는 HTTP 200 + `status=fallback`.

화면 표시 순서: 내장 엔진 결과(실시간 QA·감정)를 먼저 보내고, 엔진 응답이 올 때마다 같은 analysis 이벤트를 덮어 보냅니다 (분류 → 출처·절차 → 추천 답변). 더 새 고객 발화가 들어오면 이전 발화의 엔진 호출은 건너뜁니다.

대체 규칙 (`AiEngines`):

| 원격 엔진 결과 | 백엔드 동작 |
|---|---|
| 200, status ok · partial · fallback | 그대로 사용 (fallback 이면 화면에 노란 배지) |
| 연결 실패, 시간 초과, 5xx | 내장 엔진 결과를 status=fallback 으로 사용, 차단기에 실패 기록 |
| 3번 연속 실패 | 30초 동안 원격 호출 없이 내장 엔진 사용 |
| 4xx (CONTENT_REQUIRED, KMS_NOT_FOUND 등) | 입력 문제라 대체하지 않고 화면에 알림 |

설정 스위치:

| 환경 변수 | 값 |
|---|---|
| `WISEN_AI_MODE` | `local` (기본, 내장 엔진) · `remote` (엔진 서버) |
| `WISEN_AI_BASE_URL` | 예: `http://ai-engine:36061`. 내장 엔진을 원격처럼 시험하려면 `http://localhost:8080/engine-api` |
| `WISEN_AI_API_KEY` | 엔진 서버 인증 (선택, Bearer) |
| `WISEN_AI_QA_BASE_URL` | AI QA 채점 서버(AutoQA)를 따로 둘 때 주소. 예: `http://<AutoQA 호스트>:36063`. 설정하면 `/qa/score` 만 이 서버로 보내고, 나머지 엔진은 `WISEN_AI_MODE` 를 따릅니다 (별도 차단기 `ai-qa`). 비우면 remote 모드의 `WISEN_AI_BASE_URL` 을 씁니다 |

내장 엔진은 같은 계약을 `/engine-api/...` 로 노출합니다. 엔진 서버 개발자는 같은 요청을 양쪽에 보내 응답 형식을 비교할 수 있습니다.

### B-1. WiseN AI 엔진 서버 구현 (`ai-engine/`, 2026-12-22)

B 계약 10개 API와 `DELETE /kms/{n}`·`POST /kms/sync` 를 Python FastAPI + LangGraph + Qdrant 로 구현했습니다. 실행·설정·측정값은 `ai-engine/README.md` 에 있습니다.

| 기능 | 방식 |
|---|---|
| 색인 | 백엔드 KMS 전체(업무지식·FAQ)를 읽어 청크(80~450자) → BGE-M3 임베딩 → Qdrant. 청크 내용 해시가 같으면 다시 임베딩하지 않음 |
| 분류·추천·검색 | 하이브리드 점수 = 벡터 코사인 0.6 + BM25 0.4. 분류는 상위 문서의 유형 득표 + 유형명 임베딩 유사도. 추천은 type_code 가점 0.1, 중복 묶음은 대표 문서 |
| 답변·요약·AI QA | LangGraph 흐름(생성 → 검증). sLLM 실패·JSON 형식 오류는 HTTP 200 + `status=fallback`(답변: 1순위 근거 첫 단락, 요약: 발화 추출, QA: 요청의 rule_scores) |
| 사전 처리 | 처리 절차·기준일을 sLLM 으로 추출(한 줄 이하면 규칙 추출 유지), 같은 유형에서 코사인 0.9 이상인 문서를 sLLM 이 중복·상충 판정 |
| 개인정보 | sLLM 으로 보내기 전 주민·카드·휴대폰·계좌·이메일 형식 마스킹 |

BMT 서버(gemma-4-26b AWQ 4bit, BGE-M3)로 백엔드 remote 모드 통화 시나리오를 돌린 결과: 분류 0.5초, 추천 0.3초, 답변 0.5~2초, 통화 종료 → 요약 0.9초, AI QA 2~3초. AWQ 4bit 모델은 BMT 에만 씁니다(제안서 사양과 무관).

KMS 변경 반영: remote 모드에서 KMS 등록·수정·삭제·되돌리기·파일 반영·BMT 원본 복구가 일어나면 `KmsEngineSync` 가 1.5초 동안 모아 엔진 `POST /kms/index`(바뀐 번호, force)와 `DELETE /kms/{n}` 을 부릅니다. 실패하면 30초 뒤 한 번 더 보내고, 결과는 `GET /api/v1/system/engines` 의 `ai.kmsSync` 에 보입니다. 상담유형을 추가·수정·삭제하면 엔진 `POST /kms/sync`(전체 다시 읽기, 바뀐 청크만 임베딩)로 분류 사전을 갱신합니다. 시험: 등록 8초 안에 엔진 검색 1순위(점수 0.89), 수정 본문 반영, 삭제 후 엔진 404.

BMT 원본 복구: 지식 관리·상담유형 화면의 "BMT 원본으로 복구 (n)" 버튼(두 번 누르기, 권한 km). `GET /api/v1/kms/baseline` 이 원본과 다른 지식·상담유형(추가·수정·삭제)을 알려 주고, `POST /api/v1/kms:restore-baseline` 이 원본(V7 스냅숏)으로 되돌린 뒤 엔진에 바뀐 번호만 다시 색인하게 합니다. 시험: 지식 추가·수정·삭제 1건씩 + 상담유형 추가 1개 → 복구 → 백엔드·엔진 모두 139건·135개, 수정 문서 본문 원본 일치, 추가 문서 엔진 404, 삭제 문서 엔진 200. 별도 "재학습"은 없습니다: RAG 구조라 지식을 추가·수정하면 그 문서만 다시 임베딩해 바로 검색·추천·답변에 쓰입니다.

같이 고친 백엔드 문제: 통화 종료(`CallService.end`)가 세션 잠금을 잡은 채 진행 중인 원격 추천을 최대 3초 기다려, 추천 쪽이 잠금을 못 얻고 요약이 3초 늦어졌습니다. 잠금 밖에서 기다리도록 바꿨습니다.

### B-2. 감정 분석 (2026-12-22)

- 실시간: `/ta/analyze` 응답에 `emotion` 을 더했다 (선택 필드). `customer`·`agent` 각각 `{label, name, polarity(neg·neu·pos), intensity(0~3), confidence(0~100), text}`.
  - 고객 6종: 분노 anger · 불만 dissatisfied · 불안 anxious · 당황 confused · 중립 neutral · 만족 satisfied. 상담사 4종: 공감·친절 warm · 중립 · 사무적 curt · 짜증·언쟁 irritated.
  - 방식: 라벨별 대표 문장(시드)을 BGE-M3 로 임베딩해 두고, 새 발화와의 유사도(상위 3개 평균) softmax + 강한 감정 단어 가산(분노 표현은 분노 우선). 분류용 질의와 같은 임베딩 호출에 묶어 LLM 호출·추가 지연 없음 (`ai-engine/wisen_engine/emotion.py`).
  - 시험: 시드에 없는 별도 문장 20개 중 20개 정답 (BMT BGE-M3, 12/22). 표본이 작으므로 녹취 샘플로 다시 측정 필요.
- 통화 종료: `/summary/consult` 응답에 `emotion` `{trend, start, end, peak, peak_intensity, neg_ratio, neg, summary, agent}`. 발화별 결과를 Gemma 4 요약 프롬프트에 넣어 `summary`(감정 흐름 한 문장)를 받는다. LLM 실패 시 summary 만 null.
- 백엔드: STT(Contact Lens) 극성이 있으면 극성은 그대로 두고 세부 감정만 붙인다. 엔진이 없으면 단어 규칙(neg·neu·pos). 끝인사처럼 분류·추천이 필요 없는 고객 발화는 감정만 받는다. 대시보드 '불만 감정 통화'·VOC 는 저장된 요약의 `emotion.neg` 를 먼저 쓴다.

### 녹취 파일 형식 (BMT, 2026-12-23)

녹취 열기 버튼 하나로 두 형식을 자동 구분한다.

| 형식 | 고르는 방법 | 처리 |
|---|---|---|
| 스테레오 WAV (고객·상담사 채널 분리) | WAV 1개 | 그대로 송출 |
| 화자별 분리 녹취 `년월일시분초_내선번호_tx.pcm` · `_rx.pcm` (raw PCM, signed 16-bit LE, 8kHz, 모노 × 2) | 두 파일을 함께 선택하거나 끌어다 놓기. 하나만 고르면 짝을 요청 | 일시·내선번호가 같아야 짝. tx = 상담사, rx = 고객. 서버가 지금 STT 경로가 고객으로 읽는 채널(POC `customer_channel`, 그 밖은 `agentChannel` 반대쪽)에 rx 를 넣어 스테레오로 합침. 길이가 다르면 짧은 쪽 끝을 무음으로 채움. `_tx.wav`·`_rx.wav` 모노 WAV 도 받음 |

API: `POST /api/v1/calls/{id}/recording` multipart `tx`·`rx` (또는 기존 `file`·`url`). 화면의 '상담사↔고객' 버튼은 tx·rx 를 맞바꿔 다시 연다.

## E. POC 연동 서버 (상담 분석 API v1, 명세서 0.0.1)

이번 POC 서버는 B 계약(`/ta/analyze` 등)이 아니라 **상담 분석 API v1** 을 제공합니다. 백엔드에 어댑터를 두어 같은 화면·같은 흐름으로 붙입니다. 명세서 8장의 지식 추천·추천 답변·AI QA·KMS 검색은 아직 서버에 없으므로 내장 엔진을 그대로 씁니다.

**설정 위치**: 통합 어드민 > 시스템 > **엔진 연동 설정** (`/admin/engines`, 권한 sys). 서버 주소, API Key(서버용 키), 기능별 사용 여부를 넣고 저장하면 **재시작 없이 바로 적용**됩니다. 값은 DB `engine_link` 테이블에 저장되고, 처음 값은 환경 변수 `WISEN_POC_BASE_URL`(기본 `https://hyundai-ezwell-poc.wisenstt.com`)·`WISEN_POC_API_KEY` 입니다. 화면·API 응답에는 키 끝 4자리만 보입니다. 백엔드가 대신 호출하므로 웹 전용 키가 아니라 **서버용 키**를 씁니다.

| WiseN 기능 | POC 호출 | 변환 |
|---|---|---|
| 실시간 STT (녹취 스트리밍) | `WS /v1/stt` | 통화 1건 = 세션 1개. `start{sample_rate, channels:2, lang:"ko", customer_channel, key:통화ID}` → `ready` → PCM16 LE 2채널 인터리브 100ms 패킷(8kHz = 3,200바이트)을 실시간 속도(배속)로 → 발화마다 `final{start,end,speaker,text}` → `end` → `done`. 녹취 채널 0 = L, 1 = R 그대로 보내고 고객 쪽은 `customer_channel`(기본 left = Amazon Connect 채널 0). 모노 녹취는 고객 쪽에 넣고 반대쪽은 무음. 부분(partial) 결과는 없음 |
| 상담유형 분류 | `POST /v1/classify` | 고객 발화가 확정될 때마다 마지막 고객 발화로 호출(`top_k` 기본 5). `matched=false` 면 고객 발화를 이어 붙여(끝에서 2,000자) 한 번 더, 그래도 false 면 **직전 분류 유지**. 후보 `small.code` → 상담유형 코드, `score`(0.80~0.95) × 100 → 신뢰도, 1·2순위 표시 |
| TA 키워드 | (v1 없음) | 내장 엔진 |
| AI Summary | `POST /v1/summarize` | 대화 전체를 `utterances[{speaker, text}]` 로. 고객 요약 → 문의 내용, 상담사 요약 → 처리 내용, 전체 요약 → 처리 결과 |
| 지식 추천 · 추천 답변 · AI QA · KMS 검색 | (8장 제공 예정) | 내장 엔진 |

**실패 처리**: 호출 실패·시간 초과(분류 3초, 요약 20초, 화면에서 조정)·401/403 이면 그 기능만 내장 엔진으로 대신 처리하고 상담 화면에 알림을 띄웁니다. 차단기 `poc-v1` 이 연속 3회 실패 시 30초 동안 호출을 멈추며, 상태는 `GET /api/v1/system/engines` 의 `poc` 에 보입니다. STT 종료 코드 1008(인증·파라미터), 1013(키당 동시 세션 4개 초과), 1001(30초 무입력), 1009(60분 초과)는 사유를 한글로 알립니다.

**연결 시험** (`POST /api/v1/admin/engine-link/test`): `/health` → `/v1/types`(인증, 135개 코드가 우리 상담유형표와 맞는지 대조) → `/v1/classify` → `/v1/summarize`(선택) → `WS /v1/stt` start·ready·무음 1초·end·done(선택). 저장 전 값으로도 시험할 수 있습니다.

**구현 메모**: JDK WebSocket 은 마스킹할 때 버퍼의 byte order 로 읽기 때문에 LITTLE_ENDIAN 버퍼를 그대로 보내면 4바이트 단위로 뒤집힙니다. 패킷은 LE 로 채운 뒤 버퍼 순서를 BIG_ENDIAN 으로 돌려 보냅니다 (`SttV1Session.packet`).

관련 코드: `integration/LinkSettings`(설정), `integration/EngineLinkController`(조회·저장·시험), `integration/ai/PocEngine`(분류·요약 변환), `integration/stt/SttV1Session`(실시간 STT), 화면 `pages/admin/EngineLink.tsx`.

## 4. AI QA 채점 (`/qa/score`) 과 sLLM 직접 호출

Mock API 명세서 1차안에는 QA 채점이 없어, 같은 형식(snake_case, `conversation_id`·`history`·`status`·`elapsed_ms`·`timing`, 같은 오류 본문)으로 `/qa/score` 를 추가했습니다. 엔진 팀과 확정할 제안안입니다.

요청:

```json
{
  "conversation_id": "A1021-2026-12-17-1",
  "history": [{"agent": "안녕하세요 …"}, {"customer": "포인트 내역 …"}],
  "rubric": {"id": "default", "version": 3, "items": [
    {"id": "greet", "area": "맞이인사", "name": "첫인사", "weight": 10, "method": "kw_all",
     "scope": "first", "scope_count": 1, "keywords": "안녕하세요|안녕하십니까\n상담사", "tip": "…", "critical": false}
  ]},
  "kms_refs": [138],
  "rule_scores": [{"id": "greet", "score": 10, "reason": "모두 이행", "evidence": [0]}],
  "model": null
}
```

응답:

```json
{
  "conversation_id": "A1021-2026-12-17-1",
  "items": [{"id": "greet", "score": 10, "reason": "모두 이행", "evidence": [0]}],
  "total": 100.0, "confidence": 92, "comment": "", "status": "ok",
  "elapsed_ms": 3, "timing": {"llm_ms": 0}
}
```

- `score` 는 0 ~ `weight`, `evidence` 는 `history` 순번 (0부터). 판단하지 못한 항목은 `score: null` 이고 `status=partial`.
- `keywords`: 줄바꿈으로 그룹, `|` 로 같은 그룹의 대체 표현. `method`: `kw_all`·`kw_any`·`kw_ban`·`order`·`kms`·`cond`. `scope`: `all`·`first`·`last`.
- 개인정보 노출(`pii`)·IPCC 연동 항목은 백엔드가 직접 판정하고 보내지 않습니다. 백엔드는 받은 점수를 가중치 안으로 자르고, 총점·검수 대상 판정(검수 기준점, 중대 항목, 신뢰도)은 백엔드 루브릭 기준으로 다시 계산합니다.
- 오류: 400 `CONTENT_REQUIRED`·`CONTENT_TOO_LONG` (history 20,000자), 404 `KMS_NOT_FOUND`, 422 `VALIDATION_ERROR` (항목 없음·method 오류).
- 내장 엔진(`/engine-api/qa/score`)은 규칙 채점기로 같은 응답을 만듭니다 (`timing.llm_ms=0`).

채점 경로 선택:

| 조건 | 경로 |
|---|---|
| `WISEN_AI_MODE=remote` | AI 엔진 `/qa/score`. 연결 실패·시간 초과·5xx 면 sLLM 직접 호출, 그것도 없으면 규칙 채점 유지 |
| local + `WISEN_LLM_BASE_URL` 있음 | vLLM 직접 호출 (`task=qa_score`, JSON `{"items":[{"id","sc","why","ev"}],"conf","comment"}`) |
| 둘 다 없음 | 규칙 채점만 |

sLLM 직접 호출 설정:

| 환경 변수 | 내용 |
|---|---|
| `WISEN_LLM_BASE_URL`, `WISEN_LLM_MODEL`, `WISEN_LLM_API_KEY` | vLLM OpenAI 호환 서버 |
| `WISEN_LLM_TIMEOUT_MS` | 읽기 제한 (기본 30초) |
| `WISEN_LLM_SYSTEM_AS_USER` | `true` 면 system 메시지를 user 메시지 앞에 붙임 (system 역할을 받지 않는 챗 템플릿용) |

### 4.x AutoQA 채점 API 명세서 v1.0.0 (2026-12-17) 정합

자체 LLM 기반 AI QA 채점 서버(AutoQA, vLLM + Gemma 4 26B-A4B) 명세서와 대조한 결과입니다. 요청·응답 필드(conversation_id, history, rubric{id, version, items[RubricItem]}, kms_refs, rule_scores, model / items[ItemScore], total, confidence, comment, status, elapsed_ms, timing.llm_ms)는 처음부터 같았고, 아래 차이를 명세서 기준으로 맞췄습니다.

| 구분 | 명세서 v1.0.0 | 이전 백엔드 | 맞춘 내용 |
|---|---|---|---|
| 서버 위치 | AutoQA 는 `/qa/score`·`/health` 만 제공하는 별도 서버 (포트 36063) | AI QA 채점도 AI 엔진 서버(`WISEN_AI_BASE_URL`) 하나로만 보냄 | `WISEN_AI_QA_BASE_URL` 추가. 채점만 AutoQA 로 보내고 TA·추천·요약은 그대로. 상태 화면 `aiQa` 에 주소·상태·차단기 표시 |
| rubric.items 없음 | 422 VALIDATION_ERROR | 400 CONTENT_REQUIRED | 422 로 변경 |
| 검사 순서 | 형식(422) → 발화(400) → 길이(400) → 평가 항목(422) → KMS(404) | 발화 → 길이 → 항목 → KMS, 형식은 항목별로 늦게 | 명세서 순서로 변경. id `[A-Za-z0-9_-]` 50자, weight 0~100, scope all·first·last, scope_count ≥ 0, conversation_id 100자 검사 추가 |
| 오류 메시지 | `history가 20,000자를 넘습니다.` | `20000자` | 천 단위 쉼표 |
| 500 | INTERNAL_ERROR | 스프링 기본 오류 본문 | `{"detail":{"error_code":"INTERNAL_ERROR",…}}` |
| status=partial (score null) | 판단 못 한 항목은 score null | null 을 0점으로 처리 | null 항목은 규칙 채점 점수를 그대로 둠 |
| evidence | 범위 안·중복 제거·오름차순·최대 8개 | 범위·중복만 | 정렬·8개 제한 추가 (백엔드 수신·내장 엔진 양쪽) |
| score·reason·comment | 0.5점 단위·0~배점, 200자 | 내장 엔진은 보정 없음 | 내장 엔진도 같은 보정 |
| rule_scores | 보낸 평가 항목의 규칙 점수 | 개인정보 항목까지 전부 보냄 | 보낸 항목만 |
| GET /health | `model` 필드 추가 | 없음 | `model` 받음 (내장 엔진은 `local-rule`) |
| 인증 | 없음 (사내망·포트 제어) | `WISEN_AI_API_KEY` 있으면 Bearer | 그대로 (비우면 헤더 없음) |
| 시간 제한 | 호출 측 30초 | qa-ms 30000 | 같음 |
| fallback | LLM 실패 시 200 + status=fallback, 백엔드는 쓰지 않음 | 같음 | 같음 (sLLM 직접 호출 → 규칙 채점 순) |

BMT 연결: `WISEN_AI_QA_BASE_URL=http://<AutoQA 호스트>:36063` 만 넣고 띄우면 통화 종료 후 비동기 채점과 품질관리 재채점이 AutoQA 로 갑니다.

화면 설정(2026-12-22): 통합 어드민 > 시스템 > 엔진 연동 설정의 "AI QA 채점 서버 (AutoQA)" 카드에서 주소·사용·시간 제한을 저장하면 재시작 없이 바로 적용됩니다(DB `engine_link` 키 `qa.base_url`·`qa.enabled`·`qa.timeout_ms`, 환경 변수보다 우선, 차단기 `autoqa`). [AutoQA 연결 시험]은 `POST /api/v1/admin/engine-link/qa-test` 로 /health 와 예시 /qa/score 를 확인합니다. 단독 HTML 데모는 같은 카드 값을 브라우저에 저장하고, 녹취·직접 입력 통화를 브라우저에서 규칙 채점(offline/qa.ts)한 뒤 브라우저가 AutoQA `/qa/score` 를 직접 부릅니다(사내망 PC, AutoQA 의 CORS 허용 필요).

## 5. 상태 확인과 시험

- `GET /api/v1/system/engines`: AI 엔진·STT·sLLM 의 모드, 주소, 상태(`/health`), 차단기, 최근 지연·오류
- 가짜 STT 서버: 규격대로 CALLSTART·패킷·CALLEND 를 처리하고 2초 분량마다 대본 문장을 돌려주는 Node 스크립트로 시험했습니다 (8kHz 스테레오 7초 녹취 → TX·RX 각 35패킷, 형식 오류 0, 확정 8건, STT 지연 약 120ms, 발화 확정 → 추천 답변 표시 약 50~150ms)
- AI 엔진: `WISEN_AI_MODE=remote`, `WISEN_AI_BASE_URL=http://localhost:8080/engine-api` 로 원격 경로 전체(TA → 추천 → 답변 → 요약)를 시험했습니다

## 6. 기준 문서와 기존 설계가 다른 점

| 항목 | 기존 설계 | 기준 문서 | 반영 |
|---|---|---|---|
| STT 연결 방향 | STT 가 WiseN 으로 전사를 보냄 | 백엔드가 STT 서버에 클라이언트로 접속, 녹취를 실시간 송출 | 문서대로. push 수신 경로는 운영 대안으로 남김 |
| STT 샘플레이트 | 16kHz | 8kHz (서버 설정) | 8kHz 기본, 설정으로 변경 |
| 화자 분리 | STT 화자 분리 가정 | 모노만 받고 방향별 세션 (TX·RX) | 스테레오 채널 분리. 모노는 고객 한 세션 |
| STT 오류 | 오류 메시지 | 오류 코드 없음, result 와 close code 만 | 응답 대기 타임아웃 + close code 해석 |
| 벡터 검색 | PostgreSQL pgvector | 엔진 서버 안 (BGE-M3 + Qdrant) | WiseN DB 에는 KMS 원본만, 벡터는 엔진 쪽 |
| 추천 흐름 | 한 번에 분류·추천·다음 할 일 | TA → 추천 → 답변 3단계 | 3단계로 나눠 화면에 순서대로 표시 |
| 다음 할 일 문구 | 규칙 엔진의 행동 지시 | `rcmd_cntnt` 고객 안내 답변 | "추천 답변"으로 표시, 답변이 비면 행동 지시 |
| AI QA 채점 | sLLM | 명세에 없음 | 같은 형식으로 `/qa/score` 제안, vLLM 직접 호출은 대체 경로 |

## 7. 정할 것

- STT: 운영 주소·포트, 인증 방식, 서버 샘플레이트·payloadSize 확정값, 녹취 채널 배치(상담사 채널 번호), 사전 배포(IF-07)·재전사(IF-08) REST 규격
- AI 엔진: 엔드포인트별 기본 모델과 시간 제한 (GPU 사양 확정 후), 마스킹 전 원문이 필요한지 (본인 확인 판단 등), `/qa/score` 제안안 확정 (필드·시간 제한·엔진이 총점까지 낼지)
- 개인정보: 엔진 서버로 보내는 문장의 마스킹 범위

## 부록. 내장 STT 시뮬레이터

STT 서버 없이 녹취 스트리밍을 시연하기 위한 서버 내장 WebSocket (`SttSimulator`, `/stt-sim/stream`). 실제 STT 서버와 같은 CALLSTART → 음성 패킷 → TEXT → CALLEND 를 주고받지만 음성을 인식하지 않습니다.

- 패킷 음량(RMS)으로 발화 구간을 나눕니다. 무음 0.6초 이상이면 구간 끝, 12초가 넘으면 강제로 끊습니다.
- 구간마다 그 통화의 시연 시나리오에서 다음 문장을 돌려줍니다. TX 세션은 상담사 문장, RX 세션은 고객 문장. 구간 중에는 부분 결과(endPoint=false)를 문장 앞부분으로 보냅니다.
- 모노 녹취는 CALLSTART `tag3` 에 `mono` 를 붙여 보내고, 시뮬레이터는 대본 순서대로 돌려주며 `transcripts[].speaker` (`agent`·`customer`, 시뮬레이터 전용 필드)로 화자를 알립니다. 실제 STT 서버에는 이 필드가 없습니다.
- 화면: 상담 지원 실시간 통화 바 안의 녹취 컨트롤. 파일 열기·끌어다 놓기·URL(서버가 받음, 100MB 이하)로 넣고 송출 시작. 정지하면 그 위치에서 멈추고(recording 이벤트 done 에 stopped=true, position=보낸 위치), 다시 시작하면 처음부터 새 통화로 보냅니다.
