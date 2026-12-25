# WiseN AICC 어시스턴트 API 명세서

기준: main `cb53cb6` · 2026-12-22 · 예시는 PC 데모 서버에 실제로 보낸 요청과 받은 응답입니다 (긴 배열은 앞 2건만, 긴 문장은 160자에서 자름).

**2026-12-22 판 변경점 (2026-12-19 판 대비)**

| 구분 | 변경 |
|---|---|
| 엔진 연동 설정 (POC 연동 서버) | `GET·PUT /api/v1/admin/engine-link`, `POST /api/v1/admin/engine-link/test` 추가. POC 서버(상담 분석 API v1: WS /v1/stt, /v1/classify, /v1/summarize) 주소·API Key·기능별 사용 여부를 화면에서 저장하면 재시작 없이 적용. 키는 끝 4자리만 보여 줌 |
| AI QA 채점 서버 (AutoQA) | 같은 설정에 `qaBaseUrl`·`qa`·`qaMs` (DB `qa.base_url`·`qa.enabled`·`qa.timeout_ms`, 환경 변수보다 우선, 차단기 `autoqa`). `POST /api/v1/admin/engine-link/qa-test` 로 /health 와 예시 /qa/score 확인 |
| Agent Assist 추천 (고객사 12/18 답변, SFR-029) | `/assist/scripts`·`/assist/nba-rules` 등록·수정·삭제, `/assist/preview`, 추천 이력 `/calls/{id}/recommend-events`·`/calls/{id}/recommend-logs`·`/assist/recommend-logs`, 통계 `/assist/recommend-stats`. analysis 이벤트에 `faq`·`scripts`·`nba`, 추천마다 근거 문서·단락 |
| KMS 종류 | kms 응답에 `kind`(faq 질문·답변 쌍 · doc 업무지식), `GET /api/v1/kms?kind=` |
| AI Assist 창 SSO | `POST /api/v1/auth/sso-ticket` (60초·1회용) → `POST /api/v1/auth/sso`. iFrame 대신 별도 창 |
| `:step` | 상담 지원 화면의 [한 줄] 버튼을 없앰. API 는 시험·자동화용으로 남김 |
| 키워드 관리 | `/keywords`(목록·추가·수정·삭제), `/keywords:bulk`, `/keywords/effective`(출처별 적용 업무용어·제외된 후보), `/keywords/stt-vocabulary`(Contact Lens 커스텀 어휘 txt). 업무용어는 `search_setting.terms` 대신 DB `keyword` |
| BMT 원본 복구 | `GET /api/v1/kms/baseline`(원본과 다른 지식·상담유형 번호), `POST /api/v1/kms:restore-baseline`(지식 139건·상담유형 135개 원본으로 복구, AI 엔진 재색인). DB `kms_baseline`·`consult_type_baseline`(V7) |
| AI 엔진 계약 | `DELETE /kms/{kmsNo}`(엔진 색인에서 삭제) 추가. 백엔드가 KMS 등록·수정·삭제·복구 때 엔진 `/kms/index`·`DELETE /kms/{n}`, 상담유형 변경 때 `/kms/sync` 를 부름 |
| 개인정보 마스킹 | `/admin/mask-rules`(목록·추가·수정·삭제, 수정은 sys), `/admin/mask-rules/test`. 전사 마스킹과 AI QA 개인정보 판정이 DB `mask_rule` 규칙을 씀(고객사 Q23 대상 포함 10개) |

**2026-12-25 추가분**

| 구분 | 변경 |
|---|---|
| 민원 위험도 | `GET·PUT /api/v1/admin/risk-setting`, `POST /api/v1/admin/risk-setting/test`(예시 대화 점수 계산), 위험 감지 규칙에 `weight`. analysis 이벤트 `ta.risk`, 상담사 요약과 모니터링 목록에 `risk`(점수·단계·이유) |
| 유사 상담 사례 | `GET /api/v1/calls/{id}/similar-cases`. 마스킹한 문의·처리·결과를 돌려주고 QA 점수는 넣지 않음 |
| 신규 지식 후보 | `GET /api/v1/admin/kms-candidates`, `POST .../run`, `PUT .../{id}`, `POST .../{id}/approve`, `POST .../{id}/reject` |
| AI 엔진 계약 | `POST /kms/draft`(지식 후보 초안) 추가. 실패하면 백엔드가 규칙 초안을 만듦 |

**2026-12-19 판 변경점 (2026-12-16 판 대비)**

| 구분 | 변경 |
|---|---|
| 상담유형 상담사 지정 | `PUT /api/v1/calls/{id}/classification` 추가 (code, null 이면 AI 자동). analysis.classification 에 `candidates`(AI 후보 1·2순위, 최대 2개)·`selected`(상담사 확정) 추가. 통화 종료 후 바꿔도 analysis 이벤트와 요약·CCAP `consultType`(by = agent·ai)을 함께 갱신 |
| 상담유형 후보 (엔진) | `/ta/analyze` `with_candidates=true` 면 후보 최소 2개(confidence 내림차순). 1개만 오면 2순위를 내장 분류로 채우고 `aux: true` |
| 시연 응대 품질 | `POST /api/v1/calls` 에 `variants` (noGreet·noVerify·noEmpathy·ban·pii·noClose·dropCond·vague). snapshot `ops`, 통화 기록에 저장 |
| AI QA 결과 | snapshot `qa` 에 `rubric`(id·name·version·기준점·항목별 방식·기준 문구)·`llm`(AI 채점 여부). KMS 일치 사유 문구를 쉬운 문장으로 |
| AI Summary | summary 에 `followUps`(약속·후속 조치)·`durationSec`·`kmsDocs`(참조 KMS). 엔진 `/summary/consult` 응답에 선택 필드 `follow_ups` |
| CCAP 연동 AI Assist | `/embed` 화면(CCAP 에서 SSO 로 여는 별도 창, iFrame 미사용), `/wisen-dock.js` 창 열기·자석 스크립트, SSO 티켓 `POST /auth/sso-ticket` → `POST /auth/sso`. CSP `frame-ancestors 'self'`. postMessage 계약은 설계서 4.2.1 |
| AI QA 채점 `/qa/score` | AutoQA 채점 API 명세서 v1.0.0 과 정합. 검사 순서 형식(422) → 발화(400) → 길이(400) → 평가 항목(422) → KMS(404). id·weight·scope·scope_count·conversation_id 형식 검사, 500 INTERNAL_ERROR 오류 본문 |
| AI QA 결과 보정 | score 0.5점 단위·0~weight, evidence 범위 안·중복 제거·오름차순·최대 8개, reason·comment 200자. score null(status=partial) 항목은 규칙 채점 점수 유지 |
| AI QA 채점 서버 주소 | `WISEN_AI_QA_BASE_URL` (채점만 별도 서버로). `GET /api/v1/system/engines` 에 `aiQa` |
| `GET /health` | `model` 필드 추가 |
| STOMP `recording`·`partial` | `done` 에 `stopped`, 정지 시 `position` = 실제 보낸 위치. partial 은 화자별 표시, 그 화자의 `segment` 가 오면 지움 |

기계가 읽는 계약은 같은 내용의 OpenAPI·AsyncAPI 파일입니다: `docs/openapi/wisen-app-api.yaml` (응용 REST), `docs/openapi/wisen-ai-engine-api.yaml` (AI 엔진), `docs/asyncapi/wisen-stt-stream.yaml` (STT 스트리밍). 서버 실행 중에는 `/swagger-ui.html` 에서 바로 호출해 볼 수 있습니다. 이 문서는 `tools/apidoc/gen.py` 로 다시 만듭니다.

## 1. 경계와 공통 규칙

| 경계 | 방향 | 방식 | 이 문서 |
|---|---|---|---|
| 응용 REST | 화면 → WiseN 백엔드 | HTTPS JSON, `/api/v1` | 2장 |
| 실시간 이벤트 (IF-10) | 백엔드 → 화면 | STOMP over WebSocket `/ws`, `/topic/call/{callId}` | 3장 |
| STT 스트리밍 (IF-06) | 백엔드 → STT 서버 | WebSocket (백엔드가 클라이언트) | 4장 |
| STT 결과 수신 (push 대안) | STT 게이트웨이 → 백엔드 | REST `POST /api/v1/ingest/stt/{callId}/segments` | 4장 |
| AI 엔진 (TA·Assist·Summary·QA·KMS) | 백엔드 → AI 엔진 서버 | REST JSON (Mock API 명세서 1차안) | 5장 |
| sLLM 직접 호출 (대체 경로) | 백엔드 → vLLM | OpenAI 호환 `/v1/chat/completions` | 6장 |

**인증.** 시연은 `X-User-Id` 헤더에 계정 ID(상담사 `A1021`, QA 담당자 `M0101` 등, `GET /api/v1/accounts`)를 넣습니다. 운영은 발주사 SSO 액세스 토큰을 `Authorization: Bearer` 로 보내고 서버가 같은 계정·역할로 바꿉니다.

**권한.** 역할마다 기능 키 묶음이 있고(통합 어드민 > 사용자·권한에서 바꿈), API 는 아래 키로 검사합니다. 각 API 의 "권한" 은 필요한 키입니다. "로그인" 은 활성 계정이면 됨, 조회 범위는 역할별로 서버가 줄입니다 (상담사는 본인, 팀장은 팀).

| 기능 키 | 뜻 | 기본 역할 |
|---|---|---|
| `console` | 상담 지원 사용 | 상담사·팀장·QA·관리자 |
| `allqa` | 전체 AI QA 결과·재채점 | QA·관리자 |
| `review` | 2차 검수 | QA·관리자 |
| `rubric` | 평가기준 편집·재채점 | QA·관리자 |
| `coach` | 코칭 과제 관리 | 팀장·QA·관리자 |
| `km` | 지식 관리·시연 시나리오 | QA·관리자 |
| `sys` | 시스템 관리 | 관리자 |
| `users` | 사용자·권한 | 관리자 |

**오류.** 응용 API 오류 본문은 `{code, message, traceId}` 입니다. 400 `bad_request` 입력 오류, 403 `forbidden` 권한 없음, 404 `not_found` 대상 없음.

HTTP 400
```json
{"message": "발화를 입력하세요", "traceId": "81605662", "code": "bad_request"}
```

HTTP 403
```json
{"message": "권한이 없습니다", "traceId": "403053fd", "code": "forbidden"}
```

HTTP 404
```json
{"message": "통화 NOPE을(를) 찾을 수 없습니다", "traceId": "139fe763", "code": "not_found"}
```

**형식.** 시각은 Asia/Seoul ISO-8601, 통화 ID 는 `C{yyyyMMdd}-{6자리}`, 평가 통화 ID 는 `{상담사}-{날짜}-{순번}`. 동작 API 는 `:play` 처럼 경로 끝에 동사를 붙입니다.

## 2. 응용 REST API

응답에는 데모에서 옮겨 온 짧은 필드 이름이 남아 있습니다. 자주 나오는 것은 다음과 같습니다.

| 필드 | 뜻 | 필드 | 뜻 |
|---|---|---|---|
| `r` | 화자 (c 고객 · a 상담사) | `t` | 발화 문장 (마스킹본) |
| `n` | KMS 번호 또는 항목 이름 | `a` | 평가 영역 |
| `w` | 배점 | `sc` | 점수 (null = 판정 대기) |
| `why` | 판정 사유 | `ev` | 근거 발화 순번 (segments idx) |
| `crit` | 중대 항목 (감점 시 2차 검수) | `pend` | 통화 중이라 아직 판정 전 |
| `m` | 평가 방식 (kw_all·kw_any·kw_ban·order·kms·cond·pii·ipcc) | `s · k` | 범위 (all·first·last) · 범위 발화 수 |
| `kw` | 키워드 (줄바꿈 = 그룹, | = 대체 표현) | `tip` | 모범 화법 |
| `th` | 판정 기준 {pass 합격, review 검수 기준, conf 신뢰도 하한, S·A·B·C 등급 하한} | `conf` | AI 판단 신뢰도 (%) |

| 분류 | 메서드 · 경로 | 용도 | 권한 |
|---|---|---|---|
| 계정·권한 | `GET /api/v1/accounts` | 로그인 창의 시연 계정 목록 (활성 계정) | 없음 |
| 계정·권한 | `GET /api/v1/admin/roles` | 역할별 기능 권한표 | users |
| 계정·권한 | `PUT /api/v1/admin/roles/{role}` | 역할의 기능 권한 저장 | users |
| 계정·권한 | `GET /api/v1/admin/users` | 사용자 목록 (비활성 포함) | users |
| 계정·권한 | `POST /api/v1/admin/users` | 사용자 추가 | users |
| 계정·권한 | `PUT /api/v1/admin/users/{id}` | 사용자 수정 (이름·팀·역할·사용 여부) | users |
| 계정·권한 | `POST /api/v1/auth/sso` | SSO 티켓을 사용자로 교환 (AI Assist 창이 재로그인 없이 시작) | 없음 (티켓 서명·만료·1회 사용 확인) |
| 계정·권한 | `POST /api/v1/auth/sso-ticket` | AI Assist 창용 일회용 SSO 티켓 발급 (60초, 1회) | 로그인 |
| 계정·권한 | `GET /api/v1/me` | 현재 사용자와 기능 권한 | 로그인 |
| 상담 지원 | `POST /api/v1/calls` | 통화 세션 만들기 (시나리오 지정) | console |
| 상담 지원 | `GET /api/v1/calls/{id}/ccap-preview` | CCAP 저장 데이터 미리보기 | console |
| 상담 지원 | `PUT /api/v1/calls/{id}/classification` | 상담유형 상담사 지정 (code=null 이면 AI 자동으로 되돌림) | console |
| 상담 지원 | `POST /api/v1/calls/{id}/feedback` | 추천 지식 적합(+1)·부적합(-1) 피드백 | console |
| 상담 지원 | `POST /api/v1/calls/{id}/segments:import` | 전사 텍스트·Contact Lens JSON 붙여넣기 적재 | console |
| 상담 지원 | `GET /api/v1/calls/{id}/snapshot` | 통화 상태 전체 (재연결 복구용) | 로그인 |
| 상담 지원 | `PUT /api/v1/calls/{id}/summary` | AI Summary 확정 (상담사 수정본) | console |
| 상담 지원 | `POST /api/v1/calls/{id}/utterance` | 발화 직접 입력 (r = c 고객 · a 상담사) | console |
| 상담 지원 | `POST /api/v1/calls/{id}:end` | 통화 종료 (요약·AI QA 채점 시작, 녹취 송출 중지) | console |
| 상담 지원 | `POST /api/v1/calls/{id}:pause` | 재생 일시정지 | console |
| 상담 지원 | `POST /api/v1/calls/{id}:play` | 시나리오 재생 시작 (speed 1·2·4·0=즉시) | console |
| 상담 지원 | `POST /api/v1/calls/{id}:step` | 한 발화씩 진행 (화면 버튼 없음, 시험·자동화용) | console |
| 상담 지원 | `GET /api/v1/scenarios` | 시연 시나리오 목록 (상담 화면 선택용) | 로그인 |
| STT 연동 | `POST /api/v1/calls/{id}/recording` | 녹취 파일을 STT 로 실시간 송출 시작 | console |
| STT 연동 | `POST /api/v1/calls/{id}/recording:stop` | 녹취 송출 중지 |  |
| STT 연동 | `POST /api/v1/ingest/stt/{callId}/segments` | (엔진 → WiseN) STT 전사 결과 수신 |  |
| 지식 관리 | `GET /api/v1/consult-types` | 상담유형 목록 (유형별 지식 수) | 로그인 |
| 지식 관리 | `POST /api/v1/consult-types` | 상담유형 추가 | km |
| 지식 관리 | `PUT /api/v1/consult-types/{code}` | 상담유형 수정 | km |
| 지식 관리 | `DELETE /api/v1/consult-types/{code}` | 상담유형 삭제 | km |
| 지식 관리 | `POST /api/v1/import/{id}:apply` | 미리보기 반영 후 재색인 | km |
| 지식 관리 | `POST /api/v1/import:preview` | 파일 반영 미리보기 (kind = kms·type, 신규·변경·삭제) | km |
| 지식 관리 | `GET /api/v1/kms` | KMS 목록 (q 검색어, code 상담유형, kind faq·doc) | 로그인 |
| 지식 관리 | `POST /api/v1/kms` | KMS 신규 등록 | km |
| 지식 관리 | `GET /api/v1/kms/baseline` | BMT 원본과 현재 KMS·상담유형 비교 (추가·수정·삭제) | km |
| 지식 관리 | `GET /api/v1/kms/search` | KMS 검색 (원격 AI 엔진이면 엔진 /kms/search) | 로그인 |
| 지식 관리 | `GET /api/v1/kms/{n}` | KMS 한 건 | 로그인 |
| 지식 관리 | `PUT /api/v1/kms/{n}` | KMS 수정 | km |
| 지식 관리 | `DELETE /api/v1/kms/{n}` | KMS 삭제 | km |
| 지식 관리 | `POST /api/v1/kms/{n}:revert` | KMS 원본으로 되돌리기 | km |
| 지식 관리 | `GET /api/v1/kms:export` | KMS 내보내기 (xlsx) | km |
| 지식 관리 | `POST /api/v1/kms:restore-baseline` | KMS·상담유형 전체를 BMT 원본으로 복구 (추가분 삭제·수정분·삭제분 복구, AI 엔진 재색인) | km |
| 지식 관리 | `GET /api/v1/search/feedback` | 추천 피드백 누적 | 로그인 |
| 지식 관리 | `DELETE /api/v1/search/feedback` | 추천 피드백 초기화 | km |
| 지식 관리 | `GET /api/v1/search/index` | 색인 상태 (문서·조각 수) | 로그인 |
| 지식 관리 | `POST /api/v1/search/index:rebuild` | 다시 학습 (재색인) | km |
| 지식 관리 | `GET /api/v1/search/settings` | 검색·학습 설정 (키워드↔의미 비율, 추천 개수, 최소 적합도, 동의어, 업무용어) | 로그인 |
| 지식 관리 | `PUT /api/v1/search/settings` | 검색·학습 설정 저장 | km |
| 키워드·마스킹 | `GET /api/v1/admin/mask-rules` | 개인정보 마스킹 규칙 목록 (적용 순서대로) | 로그인 |
| 키워드·마스킹 | `POST /api/v1/admin/mask-rules` | 마스킹 규칙 추가 | sys |
| 키워드·마스킹 | `POST /api/v1/admin/mask-rules/test` | 마스킹 시험: 문장을 넣으면 마스킹 결과·규칙별 건수 (rule 을 주면 저장 전 규칙 하나만) | 로그인 |
| 키워드·마스킹 | `PUT /api/v1/admin/mask-rules/{id}` | 마스킹 규칙 수정 | sys |
| 키워드·마스킹 | `DELETE /api/v1/admin/mask-rules/{id}` | 마스킹 규칙 삭제 | sys |
| 키워드·마스킹 | `GET /api/v1/keywords` | 키워드 목록 (kind: term 업무용어 · stop 자동 추출 제외어) | km |
| 키워드·마스킹 | `POST /api/v1/keywords` | 키워드 추가 | km |
| 키워드·마스킹 | `GET /api/v1/keywords/effective` | 지금 적용 중인 업무용어 (출처: type 상담유형 · kms KMS 말머리 · user 등록)와 제외어로 빠진 자동 후보 | 로그인 |
| 키워드·마스킹 | `GET /api/v1/keywords/stt-vocabulary` | STT 커스텀 어휘 (Amazon Connect·Contact Lens 형식 Phrase·IPA·SoundsLike·DisplayAs) | km |
| 키워드·마스킹 | `PUT /api/v1/keywords/{id}` | 키워드 수정 | km |
| 키워드·마스킹 | `DELETE /api/v1/keywords/{id}` | 키워드 삭제 | km |
| 키워드·마스킹 | `POST /api/v1/keywords:bulk` | 키워드 여러 개 추가 (쉼표·줄바꿈 구분, 이미 있는 것은 건너뜀) | km |
| 품질 관리 | `GET /api/v1/dashboards/me` | 내 대시보드 요약 | 로그인 |
| 품질 관리 | `GET /api/v1/qa/results` | AI QA 결과 목록 (역할별 기본 범위, full=true 면 항목 포함) | 로그인 |
| 품질 관리 | `GET /api/v1/qa/results/{id}` | QA 결과 상세 (항목별 점수·사유·근거 발화, 전사, AI 원본) | 로그인 |
| 품질 관리 | `POST /api/v1/qa/results/{id}/alt-score` | 다른 루브릭으로 채점 (저장 안 함) | allqa |
| 품질 관리 | `POST /api/v1/qa/results/{id}/appeal` | 이의제기 등록(상담사)·처리 완료(QA) | 로그인 |
| 품질 관리 | `POST /api/v1/qa/results/{id}/llm` | AI 재채점 (AI 엔진 /qa/score 또는 sLLM) | allqa |
| 품질 관리 | `POST /api/v1/qa/results/{id}/review` | 2차 검수 확정·항목 점수 조정 | review |
| 품질 관리 | `POST /api/v1/qa/results/{id}/review:undo` | AI 판정으로 되돌리기 | review |
| 품질 관리 | `GET /api/v1/qa/stats` | 대시보드 집계용 통화별 행 (점수·항목·유형·키워드·감정) | 로그인 |
| 품질 관리 | `GET /api/v1/qa/weak-items` | 상담사 취약 항목 (이행률 낮은 순) | 로그인 |
| 평가기준 | `GET /api/v1/rubrics` | 루브릭 세트 목록과 적용 팀 | 로그인 |
| 평가기준 | `POST /api/v1/rubrics` | 새 루브릭 (현재 기준 복사) | rubric |
| 평가기준 | `GET /api/v1/rubrics/default` | 기본 루브릭과 채점 엔진 상태 | 로그인 |
| 평가기준 | `GET /api/v1/rubrics/defaults` | 기본 루브릭 (KSQI 8항목) | 로그인 |
| 평가기준 | `GET /api/v1/rubrics/mine` | 상담사에게 적용되는 루브릭 | 로그인 |
| 평가기준 | `POST /api/v1/rubrics/rescore` | 전체 재채점 | rubric |
| 평가기준 | `POST /api/v1/rubrics/test` | 시험 채점 (시나리오·응대 변형) 과 평가 프롬프트 | rubric |
| 평가기준 | `PUT /api/v1/rubrics/{id}` | 루브릭 저장 (새 버전, 재채점) | rubric |
| 평가기준 | `DELETE /api/v1/rubrics/{id}` | 루브릭 삭제 (기본 루브릭은 불가) | rubric |
| 평가기준 | `POST /api/v1/rubrics/{id}/default` | 기본 루브릭 지정 | rubric |
| 평가기준 | `PUT /api/v1/rubrics/{id}/meta` | 루브릭 이름·설명 변경 | rubric |
| 평가기준 | `PUT /api/v1/rubrics/{id}/teams` | 적용 팀 지정 (바뀐 팀 재채점) | rubric |
| 평가기준 | `GET /api/v1/rubrics/{id}/versions` | 버전 이력 | 로그인 |
| 평가기준 | `GET /api/v1/rubrics/{id}/versions/{v}` | 지난 버전 내용 | 로그인 |
| 코칭 | `GET /api/v1/coachings` | 코칭 과제 목록 (agentId, status) | 로그인 |
| 코칭 | `POST /api/v1/coachings` | 코칭 과제 등록 | coach |
| 코칭 | `GET /api/v1/coachings/acks` | 오늘의 코칭 확인 시각 (상담사별) | 로그인 |
| 코칭 | `POST /api/v1/coachings/acks` | 오늘의 코칭 확인 | 로그인 |
| 코칭 | `POST /api/v1/coachings/{id}:ack` | 코칭 과제 확인 (상담사) | 로그인 |
| 코칭 | `POST /api/v1/coachings/{id}:done` | 코칭 과제 완료 | coach |
| 시연 시나리오 | `GET /api/v1/admin/scenarios` | 시연 시나리오 목록 (줄 수 포함) | km |
| 시연 시나리오 | `POST /api/v1/admin/scenarios` | 시연 시나리오 추가 | km |
| 시연 시나리오 | `POST /api/v1/admin/scenarios/parse` | 붙여넣은 전사를 대본 줄로 나누기 (저장 안 함) | km |
| 시연 시나리오 | `GET /api/v1/admin/scenarios/{id}` | 시연 시나리오 한 건 (대본 줄) | km |
| 시연 시나리오 | `PUT /api/v1/admin/scenarios/{id}` | 시연 시나리오 수정 | km |
| 시연 시나리오 | `DELETE /api/v1/admin/scenarios/{id}` | 시연 시나리오 삭제 | km |
| 시스템 | `GET /api/v1/audit-logs` | 변경 이력 (target 필터) | 로그인 |
| 시스템 | `GET /api/v1/system/interfaces` | 연동 인터페이스 목록 (IF-01~21) | 로그인 |
| 시스템 | `GET /api/v1/system/status` | 구성 요소 상태 (KMS·색인·sLLM) | 로그인 |
| 엔진 상태 | `GET /api/v1/admin/engine-link` | 엔진 연동 설정 조회 | sys |
| 엔진 상태 | `PUT /api/v1/admin/engine-link` | 엔진 연동 설정 저장 | sys |
| 엔진 상태 | `POST /api/v1/admin/engine-link/qa-test` | AI QA 채점 서버(AutoQA) 연결 시험 | sys |
| 엔진 상태 | `POST /api/v1/admin/engine-link/test` | POC 연동 서버 연결 시험 | sys |
| 엔진 상태 | `POST /api/v1/admin/kms-index` | KMS 사전 처리 시작 (엔진 /kms/index) |  |
| 엔진 상태 | `GET /api/v1/admin/kms-index/{jobId}` | KMS 사전 처리 진행 확인 |  |
| 엔진 상태 | `GET /api/v1/system/engines` | 엔진 연결 상태 |  |
| Agent Assist 추천 | `GET /api/v1/assist/nba-rules` | Next Best Action 룰 목록 (조건: always 유형 일치 · keyword 고객 발화 키워드 · neg 부정 감정) | 로그인 |
| Agent Assist 추천 | `POST /api/v1/assist/nba-rules` | NBA 룰 추가 | km |
| Agent Assist 추천 | `PUT /api/v1/assist/nba-rules/{id}` | NBA 룰 수정 | km |
| Agent Assist 추천 | `DELETE /api/v1/assist/nba-rules/{id}` | NBA 룰 삭제 | km |
| Agent Assist 추천 | `POST /api/v1/assist/preview` | 룰 미리보기: 상담유형·고객 발화를 넣으면 추천될 스크립트·다음 할 일 | km |
| Agent Assist 추천 | `GET /api/v1/assist/recommend-logs` | 추천 이력 조회 (최근 300건 안에서 상담사·종류·유형·채택 여부 필터) | km |
| Agent Assist 추천 | `GET /api/v1/assist/recommend-stats` | 추천 통계: 추천 건수, 클릭률·채택률, 종류별·상담유형별·지식별·일자별, 보완 대상 지식 | km |
| Agent Assist 추천 | `GET /api/v1/assist/scripts` | 스크립트 목록 (단계: open·verify·empathy·guide·hold·close) | 로그인 |
| Agent Assist 추천 | `POST /api/v1/assist/scripts` | 스크립트 추가 | km |
| Agent Assist 추천 | `PUT /api/v1/assist/scripts/{id}` | 스크립트 수정 | km |
| Agent Assist 추천 | `DELETE /api/v1/assist/scripts/{id}` | 스크립트 삭제 | km |
| Agent Assist 추천 | `POST /api/v1/calls/{id}/recommend-events` | 상담사 활용 기록 (action: open 원문·근거 열기 · adopt 상담에 활용·복사·처리 완료 · unadopt · vote ±1) | 로그인 |
| Agent Assist 추천 | `GET /api/v1/calls/{id}/recommend-logs` | 통화 한 건의 추천 이력 (추천 결과·근거 문서·클릭·채택) | 로그인 |

### 2.1 계정·권한

#### `GET /api/v1/accounts`

로그인 창의 시연 계정 목록 (활성 계정). 권한: 없음

요청: `GET /api/v1/accounts`

응답 200
```json
[
  {
    "id": "A1021",
    "name": "김하늘",
    "team": "복지몰 1팀",
    "role": "agent",
    "roleName": "상담사",
    "active": true,
    "features": ["console"]
  },
  {
    "id": "A1034",
    "name": "박서준",
    "team": "복지몰 1팀",
    "role": "agent",
    "roleName": "상담사",
    "active": true,
    "features": ["console"]
  },
  "… 외 17건"
]
```

#### `GET /api/v1/admin/roles`

역할별 기능 권한표. 권한: users

요청: `GET /api/v1/admin/roles`

응답 200
```json
{
  "roles": [{"name": "상담사", "users": 14, "role": "agent", "features": ["console"]}, "… 외 3건"],
  "features": [{"code": "console", "name": "상담 화면"}, "… 외 7건"]
}
```

#### `PUT /api/v1/admin/roles/{role}`

역할의 기능 권한 저장. 권한: users

요청: `PUT /api/v1/admin/roles/lead`

```json
{"features": ["console", "coach"]}
```

응답 200
```json
{"features": ["console", "coach"], "role": "lead"}
```

#### `GET /api/v1/admin/users`

사용자 목록 (비활성 포함). 권한: users

요청: `GET /api/v1/admin/users`

응답 200
```json
[
  {
    "id": "A1021",
    "name": "김하늘",
    "team": "복지몰 1팀",
    "role": "agent",
    "roleName": "상담사",
    "active": true,
    "features": ["console"]
  },
  {
    "id": "A1034",
    "name": "박서준",
    "team": "복지몰 1팀",
    "role": "agent",
    "roleName": "상담사",
    "active": true,
    "features": ["console"]
  },
  "… 외 17건"
]
```

#### `POST /api/v1/admin/users`

사용자 추가. 권한: users

참고: 시연 데이터에 사용자가 남으므로 예시는 실행하지 않음

요청: `POST /api/v1/admin/users`

```json
{"id": "A1099", "name": "홍상담", "team": "복지몰 1팀", "role": "agent", "active": true}
```

응답: 응답은 PUT /admin/users/{id} 와 같은 사용자 한 건

#### `PUT /api/v1/admin/users/{id}`

사용자 수정 (이름·팀·역할·사용 여부). 권한: users

요청: `PUT /api/v1/admin/users/A1021`

```json
{"name": "김하늘", "team": "복지몰 1팀", "role": "agent", "active": true}
```

응답 200
```json
{
  "id": "A1021",
  "name": "김하늘",
  "team": "복지몰 1팀",
  "role": "agent",
  "roleName": "상담사",
  "active": true,
  "features": ["console"]
}
```

#### `POST /api/v1/auth/sso`

SSO 티켓을 사용자로 교환 (AI Assist 창이 재로그인 없이 시작). 권한: 없음 (티켓 서명·만료·1회 사용 확인)

참고: AI Assist 창(/embed?sso=…)이 티켓을 사용자로 바꾼다. 다시 쓰거나 만료되면 400

요청: `POST /api/v1/auth/sso`

```json
{
  "ticket": "QTEwMjEuMTc5NzkyOTQ2Nzk5OS4xMTEwMGYwZThlYmFiNTQ.XTSNq53XS_4TFh80W2nHh6i52HVEDCf7p2rZaZoXGgE"
}
```

응답 200
```json
{"name": "김하늘", "role": "agent", "userId": "A1021", "team": "복지몰 1팀"}
```

#### `POST /api/v1/auth/sso-ticket`

AI Assist 창용 일회용 SSO 티켓 발급 (60초, 1회). 권한: 로그인

참고: 통합 어드민·CCAP 가 AI Assist 새 창을 열기 직전에 받는다. 60초·1회용. 운영은 SAML 2.0 + AD SSO 와 연결

요청: `POST /api/v1/auth/sso-ticket`

응답 200
```json
{
  "userId": "A1021",
  "expiresInSec": 60,
  "ticket": "QTEwMjEuMTc5NzkyOTQ2Nzk5OS4xMTEwMGYwZThlYmFiNTQ.XTSNq53XS_4TFh80W2nHh6i52HVEDCf7p2rZaZoXGgE"
}
```

#### `GET /api/v1/me`

현재 사용자와 기능 권한. 권한: 로그인

요청: `GET /api/v1/me`

응답 200
```json
{
  "id": "A1021",
  "name": "김하늘",
  "team": "복지몰 1팀",
  "role": "agent",
  "roleName": "상담사",
  "active": true,
  "features": ["console"]
}
```

### 2.2 상담 지원

#### `POST /api/v1/calls`

통화 세션 만들기 (시나리오 지정). 권한: console

참고: variants: 시연 응대 품질. 비우거나 생략하면 모범 응대. noGreet(첫인사 생략)·noVerify(본인 확인 생략)·noEmpathy(공감 표현 생략)·ban(금칙어)·pii(개인정보 낭독)·noClose(끝인사 생략)·dropCond(조건 안내 누락)·vague(모호한 안내). 고른 값은 snapshot.ops 와 통화 기록에 남고, AI QA 감점으로 이어진다

요청: `POST /api/v1/calls`

```json
{"scenarioId": "S01", "variants": []}
```

응답 200
```json
{
  "callId": "C20261222-3B74B4",
  "agentId": "A1021",
  "agentName": "김하늘",
  "scenarioId": "S01",
  "title": "모바일 앱 로그인 실패",
  "ops": [],
  "status": "대기",
  "playing": false,
  "ended": false,
  "customer": "-",
  "source": "시연 대본",
  "speed": 2,
  "seq": 0,
  "scriptLength": 11,
  "position": 0,
  "startedAt": 0,
  "segments": [],
  "analysis": null,
  "summary": null,
  "qa": null,
  "timings": []
}
```

#### `GET /api/v1/calls/{id}/ccap-preview`

CCAP 저장 데이터 미리보기. 권한: console

요청: `GET /api/v1/calls/C20261222-3B74B4/ccap-preview`

응답 200
```json
{
  "callId": "C20261222-3B74B4",
  "consultType": {"large": "시스템문의", "small": "로그인방법문의", "middle": "사이트 로그인", "code": "CT2000201", "by": "agent"},
  "summary": {
    "result": "고객이 재설정 후 로그인 확인",
    "inquiry": "앱 로그인 실패 (비밀번호 오류 횟수 초과)",
    "action": "본인 확인 후 비밀번호 초기화 안내"
  },
  "keywords": ["로그인", "… 외 3건"],
  "recommendedKms": [58, "… 외 2건"],
  "agentEdited": true,
  "maskedCount": 0
}
```

#### `PUT /api/v1/calls/{id}/classification`

상담유형 상담사 지정 (code=null 이면 AI 자동으로 되돌림). 권한: console. 추천 지식·다음 할 일을 그 유형으로 다시 계산하고, 통화 종료 후면 요약·CCAP 의 상담유형을 바꾼다

참고: code 를 null 로 보내면 AI 자동 분류로 되돌림. 이후 analysis.classification.selected 에 반영되고, 통화 종료 시 요약·CCAP consultType(by=agent)이 이 유형을 따름

요청: `PUT /api/v1/calls/C20261222-3B74B4/classification`

```json
{"code": "CT2000201"}
```

응답 200
```json
{
  "large": "시스템문의",
  "code": "CT2000201",
  "small": "로그인방법문의",
  "middle": "사이트 로그인",
  "by": "agent",
  "at": "17:50:05"
}
```

#### `POST /api/v1/calls/{id}/feedback`

추천 지식 적합(+1)·부적합(-1) 피드백. 권한: console

요청: `POST /api/v1/calls/C20261222-3B74B4/feedback`

```json
{"kmsNo": 54, "vote": 1}
```

응답 200
```json
{"54": 1}
```

#### `POST /api/v1/calls/{id}/segments:import`

전사 텍스트·Contact Lens JSON 붙여넣기 적재. 권한: console

요청: `POST /api/v1/calls/C20261222-865B42/segments:import`

```json
{"text": "고객: 주문한 지 4일 됐는데 아직 출고가 안 됐어요\n상담사: 불편을 드려 죄송합니다. 주문 내역 확인해 드리겠습니다."}
```

응답 200
```json
{"count": 2}
```

#### `GET /api/v1/calls/{id}/snapshot`

통화 상태 전체 (재연결 복구용). 권한: 로그인

요청: `GET /api/v1/calls/C20261222-3B74B4/snapshot`

응답 200
```json
{
  "callId": "C20261222-3B74B4",
  "agentId": "A1021",
  "agentName": "김하늘",
  "scenarioId": "S01",
  "title": "모바일 앱 로그인 실패",
  "ops": [],
  "status": "통화 종료",
  "playing": false,
  "ended": true,
  "customer": "-",
  "source": "시연 대본",
  "speed": 0,
  "seq": 40,
  "scriptLength": 11,
  "position": 1,
  "startedAt": 1797929404992,
  "segments": [
    {
      "idx": 0,
      "r": "c",
      "t": "앱 로그인이 안 되는데 비밀번호를 여러 번 틀렸어요",
      "maskCount": 0,
      "terms": ["로그인", "… 외 3건"],
      "at": "00:00",
      "src": "직접 입력",
      "sent": "neg"
    }
  ],
  "analysis": {
    "classification": {
      "large": "시스템문의",
      "code": "CT2000203",
      "confidence": 74,
      "small": "ID/PW문의",
      "middle": "사이트 로그인",
      "alt": {
        "large": "시스템문의",
        "code": "CT2000201",
        "confidence": 15,
        "small": "로그인방법문의",
        "middle": "사이트 로그인"
      },
      "candidates": [
        {
          "large": "시스템문의",
          "code": "CT2000203",
          "confidence": 74,
          "small": "ID/PW문의",
          "middle": "사이트 로그인"
        },
        {
          "large": "시스템문의",
          "code": "CT2000201",
          "confidence": 15,
          "small": "로그인방법문의",
          "middle": "사이트 로그인"
        }
      ],
      "selected": {
        "large": "시스템문의",
        "code": "CT2000201",
        "small": "로그인방법문의",
        "middle": "사이트 로그인",
        "by": "agent",
        "at": "17:50:05"
      }
    },
    "similar": [{"title": "[비밀번호초기화] 최초 로그인 고객 처리방법(미인증 고객)", "n": 1}, "… 외 4건"],
    "keywords": ["로그인", "… 외 3건"],
    "recommendations": [
      {
        "n": 54,
        "title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
        "answer": "본인인증 완료 고객은 아래 내용에 따라 업무를 처리합니다.\n1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도 안내\n2. 비밀번호를 분실한 경우 :…",
        "path": "시스템문의 > 사이트 로그인 > ID/PW문의",
        "code": "CT2000203",
        "channel": "복지몰",
        "conflict": "",
        "date": "",
        "dup": [],
        "source": "원본",
        "kind": "doc",
        "score": 100,
        "raw": 1.0,
        "keywordScore": 0.0,
        "vectorScore": 0.0,
        "evidence": "1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도 안내",
        "lead": "본인인증 완료 고객은 아래 내용에 따라 업무를 처리합니다.\n1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도 안내\n2. 비밀번호를 분실한 경우 :…"
      },
      {
        "n": 53,
        "title": "[복지몰] 비밀번호 초기화 > 본인인증 미운영",
        "answer": "본인인증을 운영하지 않는 근무처는 미인증 상태로 이용하므로 아래 내용에 따라 업무를 처리합니다.\n1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도…",
        "path": "시스템문의 > 사이트 로그인 > ID/PW문의",
        "code": "CT2000203",
        "channel": "복지몰",
        "conflict": "",
        "date": "",
        "dup": [],
        "source": "원본",
        "kind": "doc",
        "score": 80,
        "raw": 0.8,
        "keywordScore": 0.0,
        "vectorScore": 0.0,
        "evidence": "1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도 안내",
        "lead": "본인인증을 운영하지 않는 근무처는 미인증 상태로 이용하므로 아래 내용에 따라 업무를 처리합니다.\n1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도…"
      }
    ],
    "faq": [
      {
        "n": 58,
        "title": "[복지몰] PC에서 로그인은 어떻게 하나요?",
        "answer": "복지몰 접속 후 아래 단계로 로그인 가능합니다. \n1. 복지몰 홈페이지 접속 \n2. 그룹사을 선택합니다. (생략되는 고객사 있음)\n3. 아이디(사번)와 비밀번호를 입력하여 로그인합니다.\n* 아이디나 비밀번호를 분실하…",
        "path": "시스템문의 > 사이트 로그인 > 로그인방법문의",
        "code": "CT2000201",
        "channel": "복지몰",
        "conflict": "",
        "date": "",
        "dup": [],
        "source": "원본",
        "kind": "faq",
        "score": 90,
        "raw": 0.9,
        "keywordScore": 0.0,
        "vectorScore": 0.0,
        "evidence": "* 아이디나 비밀번호를 분실하신 경우, 로그인 화면 하단의 [사번/아이디 찾기] 또는 [비밀번호 재설정]을 이용하도록 안내 필요",
        "lead": "복지몰 접속 후 아래 단계로 로그인 가능합니다. \n1. 복지몰 홈페이지 접속 \n2. 그룹사을 선택합니다. (생략되는 고객사 있음)\n3. 아이디(사번)와 비밀번호를 입력하여 로그인합니다.\n* 아이디나 비밀번호를 분실하…"
      }
    ],
    "nextAction": {
      "steps": ["초기비밀번호 정책 언급가능 / 실제 초기비밀번호 언급 불가", "… 외 3건"],
      "sourceKmsNo": 54,
      "text": "본인인증 완료 고객은 아래 내용에 따라 업무를 처리합니다. 1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도 안내 2. 비밀번호를 분실한 경우 :…",
      "answer": "본인인증 완료 고객은 아래 내용에 따라 업무를 처리합니다. 1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도 안내 2. 비밀번호를 분실한 경우 :…",
      "answerSources": [{"kms_no": 54, "title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객"}]
    },
    "checks": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": null,
        "why": "통화 종료 후 채점",
        "ev": [],
        "flag": false,
        "crit": false,
        "pend": true
      },
      "… 외 7건"
    ],
    "ta": {"emotion": "neg", "trend": ["neg"], "negCount": 1, "fromStt": false, "intents": []},
    "maskTotal": 0,
    "timing": {"assistMs": 1.755318, "taMs": 1.836718},
    "engine": {
      "mode": "remote",
      "ta": {"ms": 1, "status": "ok", "matched": true},
      "recommend": {"ms": 1, "status": "ok"},
      "answer": {"ms": 0, "status": "ok"}
    },
    "scripts": [
      {
        "id": 1,
        "stage": "open",
        "stageName": "첫인사",
        "title": "첫인사",
        "body": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?",
        "why": "단계: 첫인사"
      },
      "… 외 2건"
    ],
    "nba": [
      {"id": 91, "action": "고객 불만 감지: 공감 표현 후 처리 예상 시간부터 안내", "category": "안내", "why": "고객 부정 감정"},
      "… 외 3건"
    ]
  },
  "summary": {
    "action": "",
    "by": "rule",
    "recommendedKms": [58, "… 외 2건"],
    "result": " (후속 조치 없음)",
    "ms": 13.663894,
    "keywords": ["로그인", "… 외 3건"],
    "edited": false,
    "inquiry": "사이트 로그인 · 로그인방법문의 — 고객: \"앱 로그인이 안 되는데 비밀번호를 여러 번 틀렸어요\"",
    "confirmed": false,
    "consultType": {"large": "시스템문의", "small": "로그인방법문의", "middle": "사이트 로그인", "code": "CT2000201", "by": "agent"},
    "followUps": [],
    "durationSec": 0,
    "kmsDocs": [{"title": "[복지몰] PC에서 로그인은 어떻게 하나요?", "n": 58}, "… 외 2건"]
  },
  "qa": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 0.0,
        "why": "상담사 발화 없음",
        "ev": [],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 35.0,
    "conf": 77,
    "notes": ["상담유형 판단 확신도 낮음"],
    "reasons": ["총점 35점 < 검수 기준 85점", "… 외 2건"],
    "status": "review",
    "doc": 58,
    "docTitle": "[복지몰] PC에서 로그인은 어떻게 하나요?",
    "code": "CT2000201",
    "type": "로그인방법문의",
    "path": "시스템문의 › 사이트 로그인 › 로그인방법문의",
    "grade": "D",
    "pass": false,
    "engine": "rule",
    "ms": 0.549502,
    "rubric": {
      "id": "ksqi",
      "name": "KSQI 기본안",
      "version": 1,
      "std": "KSQI",
      "th": {"conf": 60, "pass": 91.0, "review": 85.0},
      "items": {
        "ivr": {
          "m": "ipcc",
          "tip": "통화 전사가 아니라 WiseN IPCC 통계(응답률·대기시간·포기호)로 따로 산출하는 KSQI 차원입니다.",
          "kw": ""
        },
        "greet": {
          "m": "kw_all",
          "tip": "“감사합니다. 이지웰 고객센터 상담사 ○○○입니다. 무엇을 도와드릴까요?”처럼 밝은 인사와 소속·이름을 함께 전합니다.",
          "kw": "감사합니다|안녕하세요|안녕하십니까\n이지웰|고객센터\n상담사"
        },
        "empathy": {
          "m": "kw_any",
          "tip": "고객 상황을 들은 직후 “많이 불편하셨겠습니다. 바로 확인해 드리겠습니다.”처럼 공감과 처리 의지를 함께 전합니다.",
          "kw": "죄송|불편|걱정|그러셨군요|당황|양해|드리겠습니다|해 드리고"
        },
        "ban": {
          "m": "kw_ban",
          "tip": "“담당이 아니다”, “모르겠다” 대신 “정확히 확인해서 안내해 드리겠습니다.”로 바꿔 말합니다.",
          "kw": "모르겠습니다|제 담당이 아니|규정상 안 됩니다|알아서 하세요|그건 불가능|저도 몰라요"
        },
        "verify": {
          "m": "order",
          "tip": "계정·주문 정보를 보기 전에 “본인 확인을 위해 성함과 생년월일 말씀 부탁드립니다.”로 먼저 확인합니다.",
          "kw": "본인 확인|성함|생년월일"
        },
        "acc": {
          "m": "kms",
          "tip": "추천 지식의 근거 문단대로 안내하고, 확실하지 않으면 추측하지 말고 “확인 후 정확히 안내해 드리겠습니다.”로 시간을 확보합니다.",
          "kw": ""
        },
        "cond": {
          "m": "cond",
          "tip": "기간·금액·횟수 같은 조건은 숫자로 정확히 말합니다. 예: “주문완료 후 14일 이내 신청하시면 됩니다.”",
          "kw": ""
        },
        "pii": {"m": "pii", "tip": "전화번호·생년월일은 전체를 다시 읽지 말고 “끝자리 6789 맞으실까요?”처럼 일부만 확인합니다.", "kw": ""},
        "close": {
          "m": "kw_all",
          "tip": "마무리 전에 “더 궁금하신 점 없으신가요?”로 추가 문의를 확인하고 끝인사로 맺습니다.",
          "kw": "궁금하신|다른 문의|추가로\n감사합니다|좋은 하루"
        }
      }
    },
    "llm": true
  },
  "timings": [{"g": 3000, "k": "발화 #1 분류", "v": 0.935788}, "… 외 15건"]
}
```

#### `PUT /api/v1/calls/{id}/summary`

AI Summary 확정 (상담사 수정본). 권한: console

요청: `PUT /api/v1/calls/C20261222-3B74B4/summary`

```json
{
  "inquiry": "앱 로그인 실패 (비밀번호 오류 횟수 초과)",
  "action": "본인 확인 후 비밀번호 초기화 안내",
  "result": "고객이 재설정 후 로그인 확인"
}
```

응답 200
```json
{
  "callId": "C20261222-3B74B4",
  "consultType": {"large": "시스템문의", "small": "로그인방법문의", "middle": "사이트 로그인", "code": "CT2000201", "by": "agent"},
  "summary": {
    "result": "고객이 재설정 후 로그인 확인",
    "inquiry": "앱 로그인 실패 (비밀번호 오류 횟수 초과)",
    "action": "본인 확인 후 비밀번호 초기화 안내"
  },
  "keywords": ["로그인", "… 외 3건"],
  "recommendedKms": [58, "… 외 2건"],
  "agentEdited": true,
  "maskedCount": 0
}
```

#### `POST /api/v1/calls/{id}/utterance`

발화 직접 입력 (r = c 고객 · a 상담사). 권한: console

요청: `POST /api/v1/calls/C20261222-3B74B4/utterance`

```json
{"r": "c", "t": "앱 로그인이 안 되는데 비밀번호를 여러 번 틀렸어요"}
```

응답 200
```json
{"ok": true}
```

#### `POST /api/v1/calls/{id}:end`

통화 종료 (요약·AI QA 채점 시작, 녹취 송출 중지). 권한: console

요청: `POST /api/v1/calls/C20261222-3B74B4:end`

응답 200
```json
{"ok": true}
```

#### `POST /api/v1/calls/{id}:pause`

재생 일시정지. 권한: console

요청: `POST /api/v1/calls/C20261222-3B74B4:pause`

응답 200
```json
{"ok": true}
```

#### `POST /api/v1/calls/{id}:play`

시나리오 재생 시작 (speed 1·2·4·0=즉시). 권한: console

요청: `POST /api/v1/calls/C20261222-3B74B4:play`

```json
{"speed": 0}
```

응답 200
```json
{"ok": true}
```

#### `POST /api/v1/calls/{id}:step`

한 발화씩 진행 (화면 버튼 없음, 시험·자동화용). 권한: console

요청: `POST /api/v1/calls/C20261222-3B74B4:step`

응답 200
```json
{"ok": true}
```

#### `GET /api/v1/scenarios`

시연 시나리오 목록 (상담 화면 선택용). 권한: 로그인

요청: `GET /api/v1/scenarios`

응답 200
```json
[
  {"id": "S01", "title": "모바일 앱 로그인 실패", "lines": 11},
  {"id": "S02", "title": "출고지연보상 신청", "lines": 11},
  "… 외 11건"
]
```

### 2.3 STT 연동

#### `POST /api/v1/calls/{id}/recording`

녹취 파일을 STT 로 실시간 송출 시작. 권한: console. file(multipart, WAV: PCM 16-bit·μ-law·A-law) 또는 url(http·https 로 받을 WAV) 중 하나. 스테레오는 채널별(상담사·고객) WebSocket 2개, 모노는 1개. speed 는 0.5~4배. STT 서버가 설정되지 않으면 내장 STT 시뮬레이터로 보낸다.

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `url` | string |  |
| `speed` | number |  |

요청: `POST /api/v1/calls/C20261222-E382D8/recording`

multipart: `speed=4`, `file=@call.wav`

응답 200
```json
{
  "seconds": 24.0,
  "sourceRate": 16000,
  "channels": 2,
  "stt": "내장 STT 시뮬레이터",
  "sendRate": 8000,
  "payloadBytes": 3200,
  "chunkMs": 200,
  "speed": 4.0,
  "sessions": [
    {"speaker": "상담사", "direction": "TX", "channel": 1},
    {"speaker": "고객", "direction": "RX", "channel": 0}
  ]
}
```

#### `POST /api/v1/calls/{id}/recording:stop`

녹취 송출 중지

요청: `POST /api/v1/calls/C20261222-E382D8/recording:stop`

응답 200
```json
{"ok": true}
```

#### `POST /api/v1/ingest/stt/{callId}/segments`

(엔진 → WiseN) STT 전사 결과 수신. push 방식 STT 게이트웨이용. 헤더 X-Engine-Token. is_final=false 는 화면 자막만 갱신.

요청: `POST /api/v1/ingest/stt/C20261222-865B42/segments`

```json
{
  "speaker": "customer",
  "text": "네 그럼 보상 신청은 어떻게 하나요",
  "is_final": true,
  "start_ms": 12400,
  "end_ms": 14100,
  "confidence": 0.91,
  "sentiment": "NEUTRAL"
}
```

응답 200
```json
{"ok": true, "final": true}
```

### 2.4 지식 관리

#### `GET /api/v1/consult-types`

상담유형 목록 (유형별 지식 수). 권한: 로그인

요청: `GET /api/v1/consult-types`

응답 200
```json
[
  {
    "small": "상품문의",
    "kmsCount": 16,
    "middle": "상품문의",
    "source": "원본",
    "code": "CT1000101",
    "large": "주문/결제"
  },
  {
    "small": "상품제안",
    "kmsCount": 1,
    "middle": "상품문의",
    "source": "원본",
    "code": "CT1000102",
    "large": "주문/결제"
  },
  "… 외 133건"
]
```

#### `POST /api/v1/consult-types`

상담유형 추가. 권한: km

요청: `POST /api/v1/consult-types`

```json
{"code": "CT9999901", "large": "예시", "middle": "예시", "small": "예시 유형"}
```

응답 200
```json
{"c": "CT9999901", "l": "예시", "m": "예시", "s": "예시 유형"}
```

#### `PUT /api/v1/consult-types/{code}`

상담유형 수정. 권한: km

요청: `PUT /api/v1/consult-types/CT9999901`

```json
{"large": "예시", "middle": "예시", "small": "예시 유형 (수정)"}
```

응답 200
```json
{"c": "CT9999901", "l": "예시", "m": "예시", "s": "예시 유형 (수정)"}
```

#### `DELETE /api/v1/consult-types/{code}`

상담유형 삭제. 권한: km

요청: `DELETE /api/v1/consult-types/CT9999901`

응답 200: 본문 없음

#### `POST /api/v1/import/{id}:apply`

미리보기 반영 후 재색인. 권한: km

요청: `POST /api/v1/import/15773cd2-b9fe-4910-b566-a5ce18afadfd:apply`

응답 200
```json
{
  "applied": 0,
  "index": {
    "docs": 139,
    "chunks": 354,
    "vocab": 3578,
    "dims": 4096,
    "used": 3227,
    "builtAtMillis": 1797929409023,
    "buildMs": 114
  }
}
```

#### `POST /api/v1/import:preview`

파일 반영 미리보기 (kind = kms·type, 신규·변경·삭제). 권한: km

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `kind` | string | 예 |

요청: `POST /api/v1/import:preview`

multipart: `kind=kms`, `file=@kms.csv`

응답 200
```json
{
  "id": "15773cd2-b9fe-4910-b566-a5ce18afadfd",
  "kind": "kms",
  "fileName": "kms.csv",
  "add": [],
  "chg": [],
  "same": 139,
  "at": 1797929408886
}
```

#### `GET /api/v1/kms`

KMS 목록 (q 검색어, code 상담유형, kind faq·doc). 권한: 로그인

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `q` | string |  |
| `code` | string |  |
| `kind` | string |  |

요청: `GET /api/v1/kms?code=CT1300401`

응답 200
```json
[
  {
    "n": 48,
    "title": "[주문] 휴대폰 결제 환불대기 내역 문의",
    "answer": "휴대폰 결제 후 당월내가 아닌 익월 취소/반품이 진행될 경우 계좌로 환불되며, 환불받을 계좌정보를 입력해 주셔야 합니다.\n취소/반품 완료일 기준 1개월 이내에 환불계좌정보를 미등록하거나 오등록하는 경우 적립금으로 자…",
    "path": "취소/환불 > 환불 > 환불문의",
    "code": "CT1300401",
    "channel": "복지몰",
    "conflict": "",
    "date": "",
    "dup": [92],
    "source": "원본",
    "kind": "doc"
  },
  {
    "n": 65,
    "title": "[환불] 결제수단별 환불기준",
    "answer": "주문취소 또는 반품 완료 후 환불은 결제수단으로 환불되며 포인트/적립금은 취소 시점 즉시 환불되고 \n개인결제 수단은 승인취소 후 반영까지 3~5영업일 소요 될 수 있습니다.\n\n[답변가이드]\n1. 환불 처리 기준\n(1…",
    "path": "취소/환불 > 환불 > 환불문의",
    "code": "CT1300401",
    "channel": "복지몰",
    "conflict": "",
    "date": "",
    "dup": [],
    "source": "원본",
    "kind": "doc"
  },
  {
    "n": 92,
    "title": "[주문] 휴대폰 결제 환불대기 내역 문의",
    "answer": "휴대폰 결제 후 당월내가 아닌 익월 취소/반품이 진행될 경우 계좌로 환불되며, 환불받을 계좌정보를 입력해 주셔야 합니다.\n취소/반품 완료일 기준 1개월 이내에 환불계좌정보를 미등록하거나 오등록하는 경우 적립금으로 자…",
    "path": "취소/환불 > 환불 > 환불문의",
    "code": "CT1300401",
    "channel": "복지몰",
    "conflict": "",
    "date": "",
    "dup": [48],
    "source": "원본",
    "kind": "doc"
  }
]
```

#### `POST /api/v1/kms`

KMS 신규 등록. 권한: km

요청: `POST /api/v1/kms`

```json
{
  "title": "[예시] 문서 등록 시험",
  "answer": "예시 답변입니다.",
  "code": "CT1300401",
  "channel": "복지몰",
  "conflict": ""
}
```

응답 200
```json
{
  "n": 140,
  "title": "[예시] 문서 등록 시험",
  "answer": "예시 답변입니다.",
  "path": "취소/환불 > 환불 > 환불문의",
  "code": "CT1300401",
  "channel": "복지몰",
  "conflict": "",
  "date": "",
  "dup": [],
  "source": "신규",
  "kind": "doc"
}
```

#### `GET /api/v1/kms/baseline`

BMT 원본과 현재 KMS·상담유형 비교 (추가·수정·삭제). 권한: km

요청: `GET /api/v1/kms/baseline`

응답 200
```json
{
  "capturedAt": "2026-12-22T08:49:48.609720Z",
  "types": {"removed": [], "same": true, "changed": [], "added": [], "current": 135, "baseline": 135},
  "kms": {"removed": [], "same": true, "changed": [], "added": [], "current": 139, "baseline": 139},
  "same": true
}
```

#### `GET /api/v1/kms/search`

KMS 검색 (원격 AI 엔진이면 엔진 /kms/search). 권한: 로그인

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `q` | string | 예 |
| `topK` | integer |  |

요청: `GET /api/v1/kms/search?q=출고지연 보상&topK=3`

응답 200
```json
{
  "engine": {"ms": 1, "status": "ok"},
  "tokens": ["출고", "… 외 3건"],
  "items": [
    {
      "n": 17,
      "title": "[복지SHOP] 출고지연보상 신청 결과 확인 방법 문의",
      "answer": "출고지연 보상 결과는 복지몰 홈페이지 [주문내역조회] > [보상신청/조회] > [출고지연보상신청] 직접 확인 가능\n\n\n[답변가이드]\n1. 상담APP에서 출고지연 보상 결과 조회 후 안내 \n- 경로 : \n1. CCAP…",
      "path": "혜택/보상 > 보상 > 배송지연보상",
      "code": "CT1700401",
      "channel": "복지몰",
      "conflict": "",
      "date": "",
      "dup": [],
      "source": "원본",
      "kind": "doc",
      "score": 75,
      "raw": 0.75,
      "keywordScore": 0.0,
      "vectorScore": 0.0,
      "evidence": "출고지연 보상 결과는 복지몰 홈페이지 [주문내역조회] > [보상신청/조회] > [출고지연보상신청] 직접 확인 가능",
      "lead": "출고지연 보상 결과는 복지몰 홈페이지 [주문내역조회] > [보상신청/조회] > [출고지연보상신청] 직접 확인 가능",
      "related": [],
      "representative": true
    },
    "… 외 2건"
  ],
  "ms": 27.787347
}
```

#### `GET /api/v1/kms/{n}`

KMS 한 건. 권한: 로그인

요청: `GET /api/v1/kms/10`

응답 200
```json
{
  "n": 10,
  "title": "[복지SHOP] 출고지연보상 신청 방법 문의",
  "answer": "주문완료일 + 영업일 2일 이후에도 출고가 지연될 경우 14일 이내 보상 신청이 가능합니다. : PC/MO(모바일)\n- 경로 : 복지몰 > 주문내역조회 > 보상신청/조회 > 출고지연 보상신청\n\n[답변가이드]\n1. 신…",
  "path": "혜택/보상 > 보상 > 배송지연보상",
  "code": "CT1700401",
  "channel": "복지몰",
  "conflict": "15번 문서와 출고지연 기준이 다름(2영업일 vs 3영업일)",
  "date": "",
  "dup": [18],
  "source": "원본",
  "kind": "doc"
}
```

#### `PUT /api/v1/kms/{n}`

KMS 수정. 권한: km

요청: `PUT /api/v1/kms/140`

```json
{
  "title": "[예시] 문서 수정 시험",
  "answer": "수정한 답변입니다.",
  "code": "CT1300401",
  "channel": "복지몰",
  "conflict": ""
}
```

응답 200
```json
{
  "n": 140,
  "title": "[예시] 문서 수정 시험",
  "answer": "수정한 답변입니다.",
  "path": "취소/환불 > 환불 > 환불문의",
  "code": "CT1300401",
  "channel": "복지몰",
  "conflict": "",
  "date": "",
  "dup": [],
  "source": "신규",
  "kind": "doc"
}
```

#### `DELETE /api/v1/kms/{n}`

KMS 삭제. 권한: km

요청: `DELETE /api/v1/kms/140`

응답 200: 본문 없음

#### `POST /api/v1/kms/{n}:revert`

KMS 원본으로 되돌리기. 권한: km

요청: `POST /api/v1/kms/10:revert`

응답 200
```json
{
  "n": 10,
  "title": "[복지SHOP] 출고지연보상 신청 방법 문의",
  "answer": "주문완료일 + 영업일 2일 이후에도 출고가 지연될 경우 14일 이내 보상 신청이 가능합니다. : PC/MO(모바일)\n- 경로 : 복지몰 > 주문내역조회 > 보상신청/조회 > 출고지연 보상신청\n\n[답변가이드]\n1. 신…",
  "path": "혜택/보상 > 보상 > 배송지연보상",
  "code": "CT1700401",
  "channel": "복지몰",
  "conflict": "15번 문서와 출고지연 기준이 다름(2영업일 vs 3영업일)",
  "date": "",
  "dup": [18],
  "source": "원본",
  "kind": "doc"
}
```

#### `GET /api/v1/kms:export`

KMS 내보내기 (xlsx). 권한: km

요청: `GET /api/v1/kms:export`

응답: (파일) text/csv;charset=utf-8, 161,573 bytes. Content-Disposition: attachment; filename=kms.csv. 첫 줄 머리글 다음 KMS 한 건이 한 줄

#### `POST /api/v1/kms:restore-baseline`

KMS·상담유형 전체를 BMT 원본으로 복구 (추가분 삭제·수정분·삭제분 복구, AI 엔진 재색인). 권한: km

요청: `POST /api/v1/kms:restore-baseline`

응답 200
```json
{
  "types": {"removed": [], "same": true, "changed": [], "added": [], "current": 135, "baseline": 135},
  "kms": {"removed": [], "same": true, "changed": [], "added": [], "current": 139, "baseline": 139},
  "restored": false
}
```

#### `GET /api/v1/search/feedback`

추천 피드백 누적. 권한: 로그인

요청: `GET /api/v1/search/feedback`

응답 200
```json
[{"n": 54, "score": 1, "title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객"}]
```

#### `DELETE /api/v1/search/feedback`

추천 피드백 초기화. 권한: km

참고: 본문 없음 (200). 예시는 실행하지 않음

요청: `DELETE /api/v1/search/feedback`

응답 200: 본문 없음

#### `GET /api/v1/search/index`

색인 상태 (문서·조각 수). 권한: 로그인

요청: `GET /api/v1/search/index`

응답 200
```json
{
  "docs": 139,
  "chunks": 354,
  "vocab": 3578,
  "dims": 4096,
  "used": 3227,
  "builtAtMillis": 1797929409678,
  "buildMs": 141
}
```

#### `POST /api/v1/search/index:rebuild`

다시 학습 (재색인). 권한: km

요청: `POST /api/v1/search/index:rebuild`

응답 200
```json
{
  "docs": 139,
  "chunks": 354,
  "vocab": 3578,
  "dims": 4096,
  "used": 3227,
  "builtAtMillis": 1797929409846,
  "buildMs": 128
}
```

#### `GET /api/v1/search/settings`

검색·학습 설정 (키워드↔의미 비율, 추천 개수, 최소 적합도, 동의어, 업무용어). 권한: 로그인

요청: `GET /api/v1/search/settings`

응답 200
```json
{"alpha": 0.5, "id": 1, "minScore": 0.12, "synonyms": "", "terms": "", "topk": 3}
```

#### `PUT /api/v1/search/settings`

검색·학습 설정 저장. 권한: km

요청: `PUT /api/v1/search/settings`

```json
{"alpha": 0.5, "topk": 3, "minScore": 0.12, "synonyms": "", "terms": ""}
```

응답 200
```json
{"alpha": 0.5, "id": 1, "minScore": 0.12, "synonyms": "", "terms": "", "topk": 3}
```

### 2.5 키워드·마스킹

#### `GET /api/v1/admin/mask-rules`

개인정보 마스킹 규칙 목록 (적용 순서대로). 권한: 로그인

요청: `GET /api/v1/admin/mask-rules`

응답 200
```json
[
  {
    "active": true,
    "id": 1,
    "memo": "고객사 Q23. 16자리, 하이픈·공백 허용",
    "name": "카드번호",
    "pattern": "(?<!\\d)(\\d{4})[- ]?(\\d{4})[- ]?(\\d{4})[- ]?(\\d{4})(?!\\d)",
    "qaPii": true,
    "replacement": "$1-****-****-$4",
    "sample": "카드번호는 1234-5678-9012-3456 입니다",
    "sortNo": 10,
    "updatedAt": null,
    "updatedBy": null
  },
  {
    "active": true,
    "id": 2,
    "memo": "고객사 Q23. 생년월일 6자리도 함께 마스킹",
    "name": "주민등록번호",
    "pattern": "(?<!\\d)(\\d{2})\\d{4}[- ]?([1-4])\\d{6}(?!\\d)",
    "qaPii": true,
    "replacement": "$1****-$2******",
    "sample": "주민번호 900101-1234567 이요",
    "sortNo": 20,
    "updatedAt": null,
    "updatedBy": null
  },
  "… 외 8건"
]
```

#### `POST /api/v1/admin/mask-rules`

마스킹 규칙 추가. 권한: sys. 정규식·마스킹 형식을 검사하고 예시 문장이 실제로 마스킹되는지 확인한 뒤 저장, 바로 적용

요청: `POST /api/v1/admin/mask-rules`

```json
{
  "name": "회원번호",
  "pattern": "(EZ)\\d{8}",
  "replacement": "$1********",
  "sample": "회원번호 EZ12345678",
  "sortNo": 5,
  "qaPii": true,
  "active": true,
  "memo": "예시"
}
```

응답 200
```json
{
  "active": true,
  "id": 11,
  "memo": "예시",
  "name": "회원번호",
  "pattern": "(EZ)\\d{8}",
  "qaPii": true,
  "replacement": "$1********",
  "sample": "회원번호 EZ12345678",
  "sortNo": 5,
  "updatedAt": "2026-12-22T08:50:12.134533349Z",
  "updatedBy": "S0001"
}
```

#### `POST /api/v1/admin/mask-rules/test`

마스킹 시험: 문장을 넣으면 마스킹 결과·규칙별 건수 (rule 을 주면 저장 전 규칙 하나만). 권한: 로그인

요청: `POST /api/v1/admin/mask-rules/test`

```json
{"text": "주민번호 900101-1234567, 카드 1234-5678-9012-3456, 연락처 010-1234-5678 입니다"}
```

응답 200
```json
{
  "masked": "주민번호 90****-1******, 카드 1234-****-****-3456, 연락처 010-****-5678 입니다",
  "count": 3,
  "hits": [{"count": 1, "id": 1, "name": "카드번호"}, "… 외 2건"],
  "qaPii": true
}
```

#### `PUT /api/v1/admin/mask-rules/{id}`

마스킹 규칙 수정. 권한: sys

요청: `PUT /api/v1/admin/mask-rules/11`

```json
{
  "active": true,
  "id": 11,
  "memo": "예시(수정)",
  "name": "회원번호",
  "pattern": "(EZ)\\d{8}",
  "qaPii": true,
  "replacement": "$1********",
  "sample": "회원번호 EZ12345678",
  "sortNo": 5,
  "updatedAt": "2026-12-22T08:50:12.134533349Z",
  "updatedBy": "S0001"
}
```

응답 200
```json
{
  "active": true,
  "id": 11,
  "memo": "예시(수정)",
  "name": "회원번호",
  "pattern": "(EZ)\\d{8}",
  "qaPii": true,
  "replacement": "$1********",
  "sample": "회원번호 EZ12345678",
  "sortNo": 5,
  "updatedAt": "2026-12-22T08:50:12.148133735Z",
  "updatedBy": "S0001"
}
```

#### `DELETE /api/v1/admin/mask-rules/{id}`

마스킹 규칙 삭제. 권한: sys

요청: `DELETE /api/v1/admin/mask-rules/11`

응답 200: 본문 없음

#### `GET /api/v1/keywords`

키워드 목록 (kind: term 업무용어 · stop 자동 추출 제외어). 권한: km

요청: `GET /api/v1/keywords`

응답 200
```json
[
  {
    "active": true,
    "category": "기본",
    "display": null,
    "id": 1,
    "kind": "term",
    "memo": null,
    "stt": true,
    "updatedAt": null,
    "updatedBy": null,
    "word": "오류"
  },
  {
    "active": true,
    "category": "결제·포인트",
    "display": null,
    "id": 2,
    "kind": "term",
    "memo": null,
    "stt": true,
    "updatedAt": null,
    "updatedBy": null,
    "word": "소멸"
  },
  "… 외 86건"
]
```

#### `POST /api/v1/keywords`

키워드 추가. 권한: km. 저장하면 재색인하고 다음 발화부터 대화록 밑줄·TA 키워드에 반영

요청: `POST /api/v1/keywords`

```json
{
  "word": "이지체크",
  "kind": "term",
  "category": "복지 서비스",
  "display": "",
  "stt": true,
  "active": true,
  "memo": "예시"
}
```

응답 200
```json
{
  "active": true,
  "category": "복지 서비스",
  "display": "",
  "id": 139,
  "kind": "term",
  "memo": "예시",
  "stt": true,
  "updatedAt": "2026-12-22T08:50:11.223655582Z",
  "updatedBy": "S0001",
  "word": "이지체크"
}
```

#### `GET /api/v1/keywords/effective`

지금 적용 중인 업무용어 (출처: type 상담유형 · kms KMS 말머리 · user 등록)와 제외어로 빠진 자동 후보. 권한: 로그인

요청: `GET /api/v1/keywords/effective`

응답 200
```json
{
  "total": 198,
  "bySource": {"kms": 14, "type": 157, "user": 27},
  "terms": [{"word": "주문", "source": "type"}, "… 외 197건"],
  "excluded": ["상품문의", "… 외 48건"]
}
```

#### `GET /api/v1/keywords/stt-vocabulary`

STT 커스텀 어휘 (Amazon Connect·Contact Lens 형식 Phrase·IPA·SoundsLike·DisplayAs). 권한: km. download=true 면 txt 파일로 받음. 한국어 Phrase 는 한글·영문·하이픈·마침표만, 파일 50KB 이하

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `download` | boolean |  |

요청: `GET /api/v1/keywords/stt-vocabulary`

응답 200
```json
{
  "count": 50,
  "bytes": 710,
  "limitBytes": 51200,
  "skipped": [],
  "text": "Phrase\tIPA\tSoundsLike\tDisplayAs\n오류\t\t\t\n소멸\t\t\t\n연동\t\t\t\n유효기간\t\t\t\n패널티\t\t\t\n경찰청\t\t\t\n기본배송지\t\t\t\n재입고\t\t\t\n장바구니\t\t\t\n상품평\t\t\t\n적립\t\t\t\n지급\t\t\t\n배송완료\t…"
}
```

#### `PUT /api/v1/keywords/{id}`

키워드 수정. 권한: km

요청: `PUT /api/v1/keywords/139`

```json
{
  "active": true,
  "category": "복지 서비스",
  "display": "",
  "id": 139,
  "kind": "term",
  "memo": "예시(수정)",
  "stt": true,
  "updatedAt": "2026-12-22T08:50:11.223655582Z",
  "updatedBy": "S0001",
  "word": "이지체크"
}
```

응답 200
```json
{
  "active": true,
  "category": "복지 서비스",
  "display": "",
  "id": 139,
  "kind": "term",
  "memo": "예시(수정)",
  "stt": true,
  "updatedAt": "2026-12-22T08:50:11.389160383Z",
  "updatedBy": "S0001",
  "word": "이지체크"
}
```

#### `DELETE /api/v1/keywords/{id}`

키워드 삭제. 권한: km

요청: `DELETE /api/v1/keywords/139`

응답 200: 본문 없음

#### `POST /api/v1/keywords:bulk`

키워드 여러 개 추가 (쉼표·줄바꿈 구분, 이미 있는 것은 건너뜀). 권한: km

요청: `POST /api/v1/keywords:bulk`

```json
{"kind": "stop", "words": "문의드려요, 네네", "category": "자동 추출 제외"}
```

응답 200
```json
{"skipped": [], "added": ["문의드려요", "네네"]}
```

### 2.6 품질 관리

#### `GET /api/v1/dashboards/me`

내 대시보드 요약. 권한: 로그인

요청: `GET /api/v1/dashboards/me`

응답 200
```json
{
  "scope": "agent",
  "agents": [{"avg": 93.6, "name": "김하늘", "passRate": 68, "team": "복지몰 1팀", "count": 25, "id": "A1021"}],
  "types": [{"count": 6, "type": "포인트문의"}, "… 외 5건"],
  "days": [{"count": 4, "avg": 95.0, "date": "2026-12-15"}, "… 외 5건"],
  "count": 25,
  "avg": 93.6,
  "passRate": 68,
  "items": [{"rate": 96, "name": "첫인사 (인사·소속·이름)"}, "… 외 7건"],
  "passLine": 91.0,
  "review": 5
}
```

#### `GET /api/v1/qa/results`

AI QA 결과 목록 (역할별 기본 범위, full=true 면 항목 포함). 권한: 로그인

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `agentId` | string |  |
| `team` | string |  |
| `status` | string |  |
| `full` | boolean |  |

요청: `GET /api/v1/qa/results?agentId=A1021`

응답 200
```json
[
  {
    "id": "C20261222-D76045",
    "agentId": "A1021",
    "agentName": "김하늘",
    "team": "복지몰 1팀",
    "date": "2026-12-22",
    "time": "17:50",
    "scenarioId": "S01",
    "title": "모바일 앱 로그인 실패",
    "total": 89.0,
    "grade": "B",
    "status": "review",
    "seed": false,
    "live": true,
    "pass": false
  },
  {
    "id": "C20261222-3B74B4",
    "agentId": "A1021",
    "agentName": "김하늘",
    "team": "복지몰 1팀",
    "date": "2026-12-22",
    "time": "17:50",
    "scenarioId": "S01",
    "title": "모바일 앱 로그인 실패",
    "total": 35.0,
    "grade": "D",
    "status": "review",
    "seed": false,
    "live": true,
    "pass": false
  },
  "… 외 23건"
]
```

#### `GET /api/v1/qa/results/{id}`

QA 결과 상세 (항목별 점수·사유·근거 발화, 전사, AI 원본). 권한: 로그인

요청: `GET /api/v1/qa/results/C20261222-D76045`

응답 200
```json
{
  "id": "C20261222-D76045",
  "agentId": "A1021",
  "agentName": "김하늘",
  "team": "복지몰 1팀",
  "date": "2026-12-22",
  "time": "17:50",
  "scenarioId": "S01",
  "title": "모바일 앱 로그인 실패",
  "total": 89.0,
  "grade": "B",
  "status": "review",
  "seed": false,
  "live": true,
  "pass": false,
  "type": "ID/PW문의",
  "code": "CT2000203",
  "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
  "doc": 54,
  "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
  "eng": "llm",
  "conf": 92,
  "aiStatus": "review",
  "items": [
    {
      "id": "greet",
      "n": "첫인사 (인사·소속·이름)",
      "a": "맞이인사",
      "w": 10,
      "sc": 10.0,
      "crit": false,
      "why": "모두 이행",
      "ev": [1]
    },
    "… 외 7건"
  ],
  "rubricId": "ksqi",
  "rubricVersion": 1,
  "lines": [{"t": "앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.", "r": "c"}, "… 외 6건"],
  "qa": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "ai": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "summary": {
    "action": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다.",
    "by": "engine",
    "recommendedKms": [54, "… 외 2건"],
    "result": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다. (후속 조치 없음)",
    "ms": 12.60619,
    "keywords": ["로그인", "… 외 7건"],
    "edited": false,
    "inquiry": "사이트 로그인 · ID/PW문의 — 고객: \"앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.\"",
    "confirmed": false,
    "consultType": {"large": "시스템문의", "small": "ID/PW문의", "middle": "사이트 로그인", "code": "CT2000203", "by": "ai"},
    "followUps": [],
    "durationSec": 6,
    "kmsDocs": [{"title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객", "n": 54}, "… 외 2건"]
  },
  "rv": {},
  "…": "외 3개 필드"
}
```

#### `POST /api/v1/qa/results/{id}/alt-score`

다른 루브릭으로 채점 (저장 안 함). 권한: allqa

요청: `POST /api/v1/qa/results/C20261222-D76045/alt-score`

```json
{"rubricId": "ksqi"}
```

응답 200
```json
{
  "version": 1,
  "result": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1, "… 외 2건"],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "rule"
  },
  "name": "KSQI 기본안"
}
```

#### `POST /api/v1/qa/results/{id}/appeal`

이의제기 등록(상담사)·처리 완료(QA). 권한: 로그인

요청: `POST /api/v1/qa/results/C20261222-D76045/appeal`

```json
{"reason": "본인 확인은 통화 앞부분에서 했습니다"}
```

응답 200
```json
{
  "id": "C20261222-D76045",
  "agentId": "A1021",
  "agentName": "김하늘",
  "team": "복지몰 1팀",
  "date": "2026-12-22",
  "time": "17:50",
  "scenarioId": "S01",
  "title": "모바일 앱 로그인 실패",
  "total": 89.0,
  "grade": "B",
  "status": "appeal",
  "seed": false,
  "live": true,
  "pass": false,
  "type": "ID/PW문의",
  "code": "CT2000203",
  "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
  "doc": 54,
  "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
  "eng": "llm",
  "conf": 92,
  "aiStatus": "review",
  "items": [
    {
      "id": "greet",
      "n": "첫인사 (인사·소속·이름)",
      "a": "맞이인사",
      "w": 10,
      "sc": 10.0,
      "crit": false,
      "why": "모두 이행",
      "ev": [1]
    },
    "… 외 7건"
  ],
  "rubricId": "ksqi",
  "rubricVersion": 1,
  "lines": [{"t": "앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.", "r": "c"}, "… 외 6건"],
  "qa": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "ai": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "summary": {
    "action": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다.",
    "by": "engine",
    "recommendedKms": [54, "… 외 2건"],
    "result": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다. (후속 조치 없음)",
    "ms": 12.60619,
    "keywords": ["로그인", "… 외 7건"],
    "edited": false,
    "inquiry": "사이트 로그인 · ID/PW문의 — 고객: \"앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.\"",
    "confirmed": false,
    "consultType": {"large": "시스템문의", "small": "ID/PW문의", "middle": "사이트 로그인", "code": "CT2000203", "by": "ai"},
    "followUps": [],
    "durationSec": 6,
    "kmsDocs": [{"title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객", "n": 54}, "… 외 2건"]
  },
  "rv": {"ap": {"msg": "본인 확인은 통화 앞부분에서 했습니다", "at": "2026-12-22 17:50", "by": "A1021", "byName": "김하늘"}},
  "…": "외 3개 필드"
}
```

#### `POST /api/v1/qa/results/{id}/llm`

AI 재채점 (AI 엔진 /qa/score 또는 sLLM). 권한: allqa

참고: AI QA 채점 서버(WISEN_AI_QA_BASE_URL), AI 엔진(WISEN_AI_MODE=remote) 또는 sLLM 중 하나가 연결돼 있어야 함. 없으면 400

요청: `POST /api/v1/qa/results/C20261222-D76045/llm`

응답 200
```json
{
  "id": "C20261222-D76045",
  "agentId": "A1021",
  "agentName": "김하늘",
  "team": "복지몰 1팀",
  "date": "2026-12-22",
  "time": "17:50",
  "scenarioId": "S01",
  "title": "모바일 앱 로그인 실패",
  "total": 89.0,
  "grade": "B",
  "status": "appeal",
  "seed": false,
  "live": true,
  "pass": false,
  "type": "ID/PW문의",
  "code": "CT2000203",
  "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
  "doc": 54,
  "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
  "eng": "llm",
  "conf": 92,
  "aiStatus": "review",
  "items": [
    {
      "id": "greet",
      "n": "첫인사 (인사·소속·이름)",
      "a": "맞이인사",
      "w": 10,
      "sc": 10.0,
      "crit": false,
      "why": "모두 이행",
      "ev": [1]
    },
    "… 외 7건"
  ],
  "rubricId": "ksqi",
  "rubricVersion": 1,
  "lines": [{"t": "앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.", "r": "c"}, "… 외 6건"],
  "qa": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "ai": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "summary": {
    "action": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다.",
    "by": "engine",
    "recommendedKms": [54, "… 외 2건"],
    "result": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다. (후속 조치 없음)",
    "ms": 12.60619,
    "keywords": ["로그인", "… 외 7건"],
    "edited": false,
    "inquiry": "사이트 로그인 · ID/PW문의 — 고객: \"앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.\"",
    "confirmed": false,
    "consultType": {"large": "시스템문의", "small": "ID/PW문의", "middle": "사이트 로그인", "code": "CT2000203", "by": "ai"},
    "followUps": [],
    "durationSec": 6,
    "kmsDocs": [{"title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객", "n": 54}, "… 외 2건"]
  },
  "rv": {"ap": {"msg": "본인 확인은 통화 앞부분에서 했습니다", "at": "2026-12-22 17:50", "by": "A1021", "byName": "김하늘"}},
  "…": "외 3개 필드"
}
```

#### `POST /api/v1/qa/results/{id}/review`

2차 검수 확정·항목 점수 조정. 권한: review

요청: `POST /api/v1/qa/results/C20261222-D76045/review`

```json
{"adjust": {"empathy": 10}, "memo": "공감 표현 확인, 만점 조정"}
```

응답 200
```json
{
  "id": "C20261222-D76045",
  "agentId": "A1021",
  "agentName": "김하늘",
  "team": "복지몰 1팀",
  "date": "2026-12-22",
  "time": "17:50",
  "scenarioId": "S01",
  "title": "모바일 앱 로그인 실패",
  "total": 89.0,
  "grade": "B",
  "status": "confirmed",
  "seed": false,
  "live": true,
  "pass": false,
  "type": "ID/PW문의",
  "code": "CT2000203",
  "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
  "doc": 54,
  "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
  "eng": "llm",
  "conf": 92,
  "aiStatus": "review",
  "items": [
    {
      "id": "greet",
      "n": "첫인사 (인사·소속·이름)",
      "a": "맞이인사",
      "w": 10,
      "sc": 10.0,
      "crit": false,
      "why": "모두 이행",
      "ev": [1]
    },
    "… 외 7건"
  ],
  "rubricId": "ksqi",
  "rubricVersion": 1,
  "lines": [{"t": "앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.", "r": "c"}, "… 외 6건"],
  "qa": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "ai": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "summary": {
    "action": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다.",
    "by": "engine",
    "recommendedKms": [54, "… 외 2건"],
    "result": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다. (후속 조치 없음)",
    "ms": 12.60619,
    "keywords": ["로그인", "… 외 7건"],
    "edited": false,
    "inquiry": "사이트 로그인 · ID/PW문의 — 고객: \"앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.\"",
    "confirmed": false,
    "consultType": {"large": "시스템문의", "small": "ID/PW문의", "middle": "사이트 로그인", "code": "CT2000203", "by": "ai"},
    "followUps": [],
    "durationSec": 6,
    "kmsDocs": [{"title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객", "n": 54}, "… 외 2건"]
  },
  "rv": {"cm": "공감 표현 확인, 만점 조정", "ok": {"at": "2026-12-22 17:50", "by": "M0101", "byName": "한지수"}},
  "…": "외 3개 필드"
}
```

#### `POST /api/v1/qa/results/{id}/review:undo`

AI 판정으로 되돌리기. 권한: review

요청: `POST /api/v1/qa/results/C20261222-D76045/review:undo`

응답 200
```json
{
  "id": "C20261222-D76045",
  "agentId": "A1021",
  "agentName": "김하늘",
  "team": "복지몰 1팀",
  "date": "2026-12-22",
  "time": "17:50",
  "scenarioId": "S01",
  "title": "모바일 앱 로그인 실패",
  "total": 89.0,
  "grade": "B",
  "status": "review",
  "seed": false,
  "live": true,
  "pass": false,
  "type": "ID/PW문의",
  "code": "CT2000203",
  "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
  "doc": 54,
  "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
  "eng": "llm",
  "conf": 92,
  "aiStatus": "review",
  "items": [
    {
      "id": "greet",
      "n": "첫인사 (인사·소속·이름)",
      "a": "맞이인사",
      "w": 10,
      "sc": 10.0,
      "crit": false,
      "why": "모두 이행",
      "ev": [1]
    },
    "… 외 7건"
  ],
  "rubricId": "ksqi",
  "rubricVersion": 1,
  "lines": [{"t": "앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.", "r": "c"}, "… 외 6건"],
  "qa": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "ai": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [1],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 89.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 정확한 안내 (KMS 일치)"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "llm"
  },
  "summary": {
    "action": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다.",
    "by": "engine",
    "recommendedKms": [54, "… 외 2건"],
    "result": "비밀번호 오류 횟수 초과로 계정이 잠겨 있습니다. (후속 조치 없음)",
    "ms": 12.60619,
    "keywords": ["로그인", "… 외 7건"],
    "edited": false,
    "inquiry": "사이트 로그인 · ID/PW문의 — 고객: \"앱으로 로그인하려는데 비밀번호를 정확히 입력했는데도 로그인이 안 돼요.\"",
    "confirmed": false,
    "consultType": {"large": "시스템문의", "small": "ID/PW문의", "middle": "사이트 로그인", "code": "CT2000203", "by": "ai"},
    "followUps": [],
    "durationSec": 6,
    "kmsDocs": [{"title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객", "n": 54}, "… 외 2건"]
  },
  "rv": {},
  "…": "외 3개 필드"
}
```

#### `GET /api/v1/qa/stats`

대시보드 집계용 통화별 행 (점수·항목·유형·키워드·감정). 권한: 로그인

요청: `GET /api/v1/qa/stats`

응답 200
```json
[
  {
    "agentId": "A1021",
    "team": "복지몰 1팀",
    "date": "2026-12-15",
    "total": 100.0,
    "pass": true,
    "status": "auto",
    "eng": "rule",
    "items": [{"id": "greet", "a": "맞이인사", "sc": 10.0, "w": 10}, "… 외 7건"],
    "type": "택배사지연분실",
    "kw": ["배송완료", "… 외 2건"],
    "neg": true
  },
  {
    "agentId": "A1021",
    "team": "복지몰 1팀",
    "date": "2026-12-15",
    "total": 100.0,
    "pass": true,
    "status": "auto",
    "eng": "rule",
    "items": [{"id": "greet", "a": "맞이인사", "sc": 10.0, "w": 10}, "… 외 7건"],
    "type": "배송지연보상",
    "kw": ["출고지연", "… 외 3건"],
    "neg": true
  },
  "… 외 309건"
]
```

#### `GET /api/v1/qa/weak-items`

상담사 취약 항목 (이행률 낮은 순). 권한: 로그인

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `agentId` | string | 예 |

요청: `GET /api/v1/qa/weak-items?agentId=A1021`

응답 200
```json
[
  {
    "examples": ["A1021-2026-12-10-2", "… 외 4건"],
    "item": "empathy",
    "calls": 25,
    "rate": 72,
    "name": "공감·쿠션 표현"
  },
  {
    "examples": ["A1021-2026-12-10-2", "… 외 3건"],
    "item": "close",
    "calls": 25,
    "rate": 86,
    "name": "추가 문의 확인·끝인사"
  },
  "… 외 6건"
]
```

### 2.7 평가기준

#### `GET /api/v1/rubrics`

루브릭 세트 목록과 적용 팀. 권한: 로그인

요청: `GET /api/v1/rubrics`

응답 200
```json
{
  "model": "",
  "teams": ["복지몰 1팀", "… 외 2건"],
  "def": "ksqi",
  "methods": ["kw_any", "… 외 7건"],
  "engine": "llm",
  "variants": {
    "noVerify": "본인 확인 누락",
    "noGreet": "첫인사 소속·이름 누락",
    "noEmpathy": "공감 표현 없음",
    "ban": "금지어 사용",
    "pii": "개인정보 복창",
    "noClose": "끝인사 누락",
    "dropCond": "기간·조건 안내 누락",
    "vague": "부정확한 안내"
  },
  "list": [
    {
      "id": "ksqi",
      "name": "KSQI 기본안",
      "desc": "전 팀 공통 기본 기준",
      "teams": [],
      "isDefault": true,
      "version": 1,
      "rubric": {
        "id": "default",
        "name": "KSQI 기본안",
        "std": "KSQI",
        "version": 1,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    }
  ],
  "teamAgents": {"복지몰 2팀": 5, "복지몰 1팀": 5, "수련원·여가": 4}
}
```

#### `POST /api/v1/rubrics`

새 루브릭 (현재 기준 복사). 권한: rubric

요청: `POST /api/v1/rubrics`

```json
{"name": "예시 루브릭", "desc": "API 명세 예시", "copyFrom": "ksqi"}
```

응답 200
```json
{
  "model": "",
  "teams": ["복지몰 1팀", "… 외 2건"],
  "def": "ksqi",
  "methods": ["kw_any", "… 외 7건"],
  "engine": "llm",
  "variants": {
    "noVerify": "본인 확인 누락",
    "noGreet": "첫인사 소속·이름 누락",
    "noEmpathy": "공감 표현 없음",
    "ban": "금지어 사용",
    "pii": "개인정보 복창",
    "noClose": "끝인사 누락",
    "dropCond": "기간·조건 안내 누락",
    "vague": "부정확한 안내"
  },
  "list": [
    {
      "id": "ksqi",
      "name": "KSQI 기본안",
      "desc": "전 팀 공통 기본 기준",
      "teams": [],
      "isDefault": true,
      "version": 1,
      "rubric": {
        "id": "default",
        "name": "KSQI 기본안",
        "std": "KSQI",
        "version": 1,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    },
    {
      "id": "rsmxygqzju",
      "name": "예시 루브릭",
      "desc": "API 명세 예시",
      "teams": [],
      "isDefault": false,
      "version": 1,
      "rubric": {
        "id": "default",
        "name": "예시 루브릭",
        "std": "KSQI",
        "version": 1,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    }
  ],
  "teamAgents": {"복지몰 2팀": 5, "복지몰 1팀": 5, "수련원·여가": 4}
}
```

#### `GET /api/v1/rubrics/default`

기본 루브릭과 채점 엔진 상태. 권한: 로그인

요청: `GET /api/v1/rubrics/default`

응답 200
```json
{
  "engine": "llm",
  "rubric": {
    "id": "default",
    "name": "KSQI 기본안",
    "std": "KSQI",
    "version": 1,
    "items": [
      {
        "id": "ivr",
        "a": "수신여건",
        "n": "연결 대기·IVR 안내",
        "w": 0,
        "m": "ipcc",
        "s": "all",
        "k": 0,
        "kw": "",
        "tip": "통화 전사가 아니라 WiseN IPCC 통계(응답률·대기시간·포기호)로 따로 산출하는 KSQI 차원입니다.",
        "crit": false,
        "on": false
      },
      "… 외 8건"
    ],
    "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
  },
  "model": ""
}
```

#### `GET /api/v1/rubrics/defaults`

기본 루브릭 (KSQI 8항목). 권한: 로그인

요청: `GET /api/v1/rubrics/defaults`

응답 200
```json
{
  "id": "default",
  "name": "기본 루브릭 (KSQI)",
  "std": "KSQI",
  "version": 1,
  "items": [
    {
      "id": "ivr",
      "a": "수신여건",
      "n": "연결 대기·IVR 안내",
      "w": 0,
      "m": "ipcc",
      "s": "all",
      "k": 0,
      "kw": "",
      "tip": "통화 전사가 아니라 WiseN IPCC 통계(응답률·대기시간·포기호)로 따로 산출하는 KSQI 차원입니다.",
      "crit": false,
      "on": false
    },
    "… 외 8건"
  ],
  "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
}
```

#### `GET /api/v1/rubrics/mine`

상담사에게 적용되는 루브릭. 권한: 로그인

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `agentId` | string |  |

요청: `GET /api/v1/rubrics/mine`

응답 200
```json
{
  "engine": "llm",
  "rubric": {
    "id": "default",
    "name": "KSQI 기본안",
    "std": "KSQI",
    "version": 1,
    "items": [
      {
        "id": "ivr",
        "a": "수신여건",
        "n": "연결 대기·IVR 안내",
        "w": 0,
        "m": "ipcc",
        "s": "all",
        "k": 0,
        "kw": "",
        "tip": "통화 전사가 아니라 WiseN IPCC 통계(응답률·대기시간·포기호)로 따로 산출하는 KSQI 차원입니다.",
        "crit": false,
        "on": false
      },
      "… 외 8건"
    ],
    "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
  },
  "model": ""
}
```

#### `POST /api/v1/rubrics/rescore`

전체 재채점. 권한: rubric

요청: `POST /api/v1/rubrics/rescore`

응답 200
```json
{"rescored": 311}
```

#### `POST /api/v1/rubrics/test`

시험 채점 (시나리오·응대 변형) 과 평가 프롬프트. 권한: rubric

요청: `POST /api/v1/rubrics/test`

```json
{
  "rubric": {
    "id": "default",
    "name": "기본 루브릭 (KSQI)",
    "std": "KSQI",
    "version": 1,
    "items": [
      {
        "id": "ivr",
        "a": "수신여건",
        "n": "연결 대기·IVR 안내",
        "w": 0,
        "m": "ipcc",
        "s": "all",
        "k": 0,
        "kw": "",
        "tip": "통화 전사가 아니라 WiseN IPCC 통계(응답률·대기시간·포기호)로 따로 산출하는 KSQI 차원입니다.",
        "crit": false,
        "on": false
      },
      "… 외 8건"
    ],
    "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
  },
  "scenarioId": "S01",
  "variants": ["noVerify"]
}
```

응답 200
```json
{
  "result": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10.0,
        "why": "모두 이행",
        "ev": [0, "… 외 2건"],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 90.0,
    "conf": 92,
    "notes": [],
    "reasons": ["중대 항목 감점: 본인 확인"],
    "status": "review",
    "doc": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "code": "CT2000203",
    "type": "ID/PW문의",
    "path": "시스템문의 › 사이트 로그인 › ID/PW문의",
    "grade": "B",
    "pass": false,
    "engine": "rule"
  },
  "prompt": "당신은 현대이지웰 복지몰 고객센터의 통화 품질(QA) 평가자입니다. 아래 [평가기준]만 근거로 상담사 응대를 항목별로 채점하세요.\n\n[평가기준]\n- id=greet | 영역: 맞이인사 | 항목: 첫인사 (인사·소속·…"
}
```

#### `PUT /api/v1/rubrics/{id}`

루브릭 저장 (새 버전, 재채점). 권한: rubric

요청: `PUT /api/v1/rubrics/rsmxygqzju`

```json
{
  "rubric": {
    "id": "default",
    "name": "예시 루브릭",
    "std": "KSQI",
    "version": 1,
    "items": [
      {
        "id": "ivr",
        "a": "수신여건",
        "n": "연결 대기·IVR 안내",
        "w": 0,
        "m": "ipcc",
        "s": "all",
        "k": 0,
        "kw": "",
        "tip": "통화 전사가 아니라 WiseN IPCC 통계(응답률·대기시간·포기호)로 따로 산출하는 KSQI 차원입니다.",
        "crit": false,
        "on": false
      },
      "… 외 8건"
    ],
    "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
  },
  "memo": "판정 기준 조정"
}
```

응답 200
```json
{
  "model": "",
  "teams": ["복지몰 1팀", "… 외 2건"],
  "def": "ksqi",
  "methods": ["kw_any", "… 외 7건"],
  "engine": "llm",
  "variants": {
    "noVerify": "본인 확인 누락",
    "noGreet": "첫인사 소속·이름 누락",
    "noEmpathy": "공감 표현 없음",
    "ban": "금지어 사용",
    "pii": "개인정보 복창",
    "noClose": "끝인사 누락",
    "dropCond": "기간·조건 안내 누락",
    "vague": "부정확한 안내"
  },
  "list": [
    {
      "id": "ksqi",
      "name": "KSQI 기본안",
      "desc": "전 팀 공통 기본 기준",
      "teams": [],
      "isDefault": true,
      "version": 1,
      "rubric": {
        "id": "default",
        "name": "KSQI 기본안",
        "std": "KSQI",
        "version": 1,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    },
    {
      "id": "rsmxygqzju",
      "name": "예시 루브릭",
      "desc": "이름·설명 변경 예시",
      "teams": [],
      "isDefault": false,
      "version": 2,
      "rubric": {
        "id": "rsmxygqzju",
        "name": "예시 루브릭",
        "std": "KSQI",
        "version": 2,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    }
  ],
  "teamAgents": {"복지몰 2팀": 5, "복지몰 1팀": 5, "수련원·여가": 4},
  "rescored": 0
}
```

#### `DELETE /api/v1/rubrics/{id}`

루브릭 삭제 (기본 루브릭은 불가). 권한: rubric

요청: `DELETE /api/v1/rubrics/rsmxygqzju`

응답 200
```json
{
  "model": "",
  "teams": ["복지몰 1팀", "… 외 2건"],
  "def": "ksqi",
  "methods": ["kw_any", "… 외 7건"],
  "engine": "llm",
  "variants": {
    "noVerify": "본인 확인 누락",
    "noGreet": "첫인사 소속·이름 누락",
    "noEmpathy": "공감 표현 없음",
    "ban": "금지어 사용",
    "pii": "개인정보 복창",
    "noClose": "끝인사 누락",
    "dropCond": "기간·조건 안내 누락",
    "vague": "부정확한 안내"
  },
  "list": [
    {
      "id": "ksqi",
      "name": "KSQI 기본안",
      "desc": "전 팀 공통 기본 기준",
      "teams": [],
      "isDefault": true,
      "version": 1,
      "rubric": {
        "id": "default",
        "name": "KSQI 기본안",
        "std": "KSQI",
        "version": 1,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    }
  ],
  "teamAgents": {"복지몰 2팀": 5, "복지몰 1팀": 5, "수련원·여가": 4}
}
```

#### `POST /api/v1/rubrics/{id}/default`

기본 루브릭 지정. 권한: rubric

참고: 기본 루브릭이 바뀌므로 예시는 실행하지 않음

요청: `POST /api/v1/rubrics/{id}/default`

응답: 응답은 GET /rubrics 와 같은 세트 목록

#### `PUT /api/v1/rubrics/{id}/meta`

루브릭 이름·설명 변경. 권한: rubric

요청: `PUT /api/v1/rubrics/rsmxygqzju/meta`

```json
{"name": "예시 루브릭", "desc": "이름·설명 변경 예시"}
```

응답 200
```json
{
  "model": "",
  "teams": ["복지몰 1팀", "… 외 2건"],
  "def": "ksqi",
  "methods": ["kw_any", "… 외 7건"],
  "engine": "llm",
  "variants": {
    "noVerify": "본인 확인 누락",
    "noGreet": "첫인사 소속·이름 누락",
    "noEmpathy": "공감 표현 없음",
    "ban": "금지어 사용",
    "pii": "개인정보 복창",
    "noClose": "끝인사 누락",
    "dropCond": "기간·조건 안내 누락",
    "vague": "부정확한 안내"
  },
  "list": [
    {
      "id": "ksqi",
      "name": "KSQI 기본안",
      "desc": "전 팀 공통 기본 기준",
      "teams": [],
      "isDefault": true,
      "version": 1,
      "rubric": {
        "id": "default",
        "name": "KSQI 기본안",
        "std": "KSQI",
        "version": 1,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    },
    {
      "id": "rsmxygqzju",
      "name": "예시 루브릭",
      "desc": "이름·설명 변경 예시",
      "teams": [],
      "isDefault": false,
      "version": 1,
      "rubric": {
        "id": "default",
        "name": "예시 루브릭",
        "std": "KSQI",
        "version": 1,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    }
  ],
  "teamAgents": {"복지몰 2팀": 5, "복지몰 1팀": 5, "수련원·여가": 4}
}
```

#### `PUT /api/v1/rubrics/{id}/teams`

적용 팀 지정 (바뀐 팀 재채점). 권한: rubric

요청: `PUT /api/v1/rubrics/rsmxygqzju/teams`

```json
{"teams": []}
```

응답 200
```json
{
  "model": "",
  "teams": ["복지몰 1팀", "… 외 2건"],
  "def": "ksqi",
  "methods": ["kw_any", "… 외 7건"],
  "engine": "llm",
  "variants": {
    "noVerify": "본인 확인 누락",
    "noGreet": "첫인사 소속·이름 누락",
    "noEmpathy": "공감 표현 없음",
    "ban": "금지어 사용",
    "pii": "개인정보 복창",
    "noClose": "끝인사 누락",
    "dropCond": "기간·조건 안내 누락",
    "vague": "부정확한 안내"
  },
  "list": [
    {
      "id": "ksqi",
      "name": "KSQI 기본안",
      "desc": "전 팀 공통 기본 기준",
      "teams": [],
      "isDefault": true,
      "version": 1,
      "rubric": {
        "id": "default",
        "name": "KSQI 기본안",
        "std": "KSQI",
        "version": 1,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    },
    {
      "id": "rsmxygqzju",
      "name": "예시 루브릭",
      "desc": "이름·설명 변경 예시",
      "teams": [],
      "isDefault": false,
      "version": 1,
      "rubric": {
        "id": "default",
        "name": "예시 루브릭",
        "std": "KSQI",
        "version": 1,
        "items": ["{…}", "… 외 8건"],
        "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
      }
    }
  ],
  "teamAgents": {"복지몰 2팀": 5, "복지몰 1팀": 5, "수련원·여가": 4}
}
```

#### `GET /api/v1/rubrics/{id}/versions`

버전 이력. 권한: 로그인

요청: `GET /api/v1/rubrics/ksqi/versions`

응답 200
```json
[
  {
    "version": 1,
    "at": "2026-12-16T18:33:26.130388Z",
    "by": "system",
    "byName": "system",
    "memo": "KSQI 5개 차원 기본안",
    "current": true
  }
]
```

#### `GET /api/v1/rubrics/{id}/versions/{v}`

지난 버전 내용. 권한: 로그인

요청: `GET /api/v1/rubrics/ksqi/versions/1`

응답 200
```json
{
  "id": "default",
  "name": "KSQI 기본안",
  "std": "KSQI",
  "version": 1,
  "items": [
    {
      "id": "ivr",
      "a": "수신여건",
      "n": "연결 대기·IVR 안내",
      "w": 0,
      "m": "ipcc",
      "s": "all",
      "k": 0,
      "kw": "",
      "tip": "통화 전사가 아니라 WiseN IPCC 통계(응답률·대기시간·포기호)로 따로 산출하는 KSQI 차원입니다.",
      "crit": false,
      "on": false
    },
    "… 외 8건"
  ],
  "th": {"pass": 91.0, "review": 85.0, "conf": 60, "S": 95.0, "A": 91.0, "B": 85.0, "C": 75.0}
}
```

### 2.8 코칭

#### `GET /api/v1/coachings`

코칭 과제 목록 (agentId, status). 권한: 로그인

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `agentId` | string |  |
| `status` | string |  |

요청: `GET /api/v1/coachings?agentId=A1021`

응답 200
```json
[
  {
    "id": 1,
    "agentId": "A1021",
    "agentName": "김하늘",
    "team": "복지몰 1팀",
    "coachId": "M0101",
    "coachName": "한지수",
    "callId": "C20261222-D76045",
    "itemId": "empathy",
    "itemName": "공감·쿠션 표현",
    "title": "공감 표현 연습",
    "note": "고객 불편 직후 공감 한 문장",
    "due": "2026-12-29",
    "status": "open",
    "statusName": "진행 중",
    "agentComment": null,
    "result": null,
    "createdAt": "2026-12-22T08:50:11.077563Z",
    "ackAt": null,
    "doneAt": null
  }
]
```

#### `POST /api/v1/coachings`

코칭 과제 등록. 권한: coach

요청: `POST /api/v1/coachings`

```json
{
  "agentId": "A1021",
  "callId": "C20261222-D76045",
  "itemId": "empathy",
  "title": "공감 표현 연습",
  "note": "고객 불편 직후 공감 한 문장",
  "due": "2026-12-29"
}
```

응답 200
```json
{
  "id": 1,
  "agentId": "A1021",
  "agentName": "김하늘",
  "team": "복지몰 1팀",
  "coachId": "M0101",
  "coachName": "한지수",
  "callId": "C20261222-D76045",
  "itemId": "empathy",
  "itemName": "공감·쿠션 표현",
  "title": "공감 표현 연습",
  "note": "고객 불편 직후 공감 한 문장",
  "due": "2026-12-29",
  "status": "open",
  "statusName": "진행 중",
  "agentComment": null,
  "result": null,
  "createdAt": "2026-12-22T08:50:11.077563021Z",
  "ackAt": null,
  "doneAt": null
}
```

#### `GET /api/v1/coachings/acks`

오늘의 코칭 확인 시각 (상담사별). 권한: 로그인

요청: `GET /api/v1/coachings/acks`

응답 200
```json
{}
```

#### `POST /api/v1/coachings/acks`

오늘의 코칭 확인. 권한: 로그인

요청: `POST /api/v1/coachings/acks`

```json
{"day": "2026-12-22"}
```

응답 200
```json
{"A1021_2026-12-22": "2026-12-22 17:50"}
```

#### `POST /api/v1/coachings/{id}:ack`

코칭 과제 확인 (상담사). 권한: 로그인

요청: `POST /api/v1/coachings/1:ack`

```json
{"comment": "확인했습니다"}
```

응답 200
```json
{
  "id": 1,
  "agentId": "A1021",
  "agentName": "김하늘",
  "team": "복지몰 1팀",
  "coachId": "M0101",
  "coachName": "한지수",
  "callId": "C20261222-D76045",
  "itemId": "empathy",
  "itemName": "공감·쿠션 표현",
  "title": "공감 표현 연습",
  "note": "고객 불편 직후 공감 한 문장",
  "due": "2026-12-29",
  "status": "ack",
  "statusName": "상담사 확인",
  "agentComment": "확인했습니다",
  "result": null,
  "createdAt": "2026-12-22T08:50:11.077563Z",
  "ackAt": "2026-12-22T08:50:11.093769008Z",
  "doneAt": null
}
```

#### `POST /api/v1/coachings/{id}:done`

코칭 과제 완료. 권한: coach

요청: `POST /api/v1/coachings/1:done`

```json
{"result": "다음 통화부터 이행 확인"}
```

응답 200
```json
{
  "id": 1,
  "agentId": "A1021",
  "agentName": "김하늘",
  "team": "복지몰 1팀",
  "coachId": "M0101",
  "coachName": "한지수",
  "callId": "C20261222-D76045",
  "itemId": "empathy",
  "itemName": "공감·쿠션 표현",
  "title": "공감 표현 연습",
  "note": "고객 불편 직후 공감 한 문장",
  "due": "2026-12-29",
  "status": "done",
  "statusName": "완료",
  "agentComment": "확인했습니다",
  "result": "다음 통화부터 이행 확인",
  "createdAt": "2026-12-22T08:50:11.077563Z",
  "ackAt": "2026-12-22T08:50:11.093769Z",
  "doneAt": "2026-12-22T08:50:11.099683292Z"
}
```

### 2.9 시연 시나리오

#### `GET /api/v1/admin/scenarios`

시연 시나리오 목록 (줄 수 포함). 권한: km

요청: `GET /api/v1/admin/scenarios`

응답 200
```json
[
  {
    "id": "S01",
    "title": "모바일 앱 로그인 실패",
    "lines": [{"t": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?", "r": "a"}, "… 외 10건"]
  },
  {
    "id": "S02",
    "title": "출고지연보상 신청",
    "lines": [{"t": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?", "r": "a"}, "… 외 10건"]
  },
  "… 외 10건"
]
```

#### `POST /api/v1/admin/scenarios`

시연 시나리오 추가. 권한: km

요청: `POST /api/v1/admin/scenarios`

```json
{
  "id": "S90",
  "title": "예시 시나리오",
  "text": "상담사: 감사합니다. 이지웰 고객센터입니다.\n고객: 포인트 사용 기간이 궁금해요.\n상담사: 확인해 드리겠습니다."
}
```

응답 200
```json
{"id": "S90", "title": "예시 시나리오", "lines": [{"t": "감사합니다. 이지웰 고객센터입니다.", "r": "a"}, "… 외 2건"]}
```

#### `POST /api/v1/admin/scenarios/parse`

붙여넣은 전사를 대본 줄로 나누기 (저장 안 함). 권한: km

요청: `POST /api/v1/admin/scenarios/parse`

```json
{"text": "상담사: 감사합니다. 이지웰 고객센터입니다.\n고객: 포인트 사용 기간이 궁금해요.\n상담사: 확인해 드리겠습니다."}
```

응답 200
```json
[
  {"t": "감사합니다. 이지웰 고객센터입니다.", "r": "a"},
  {"t": "포인트 사용 기간이 궁금해요.", "r": "c"},
  {"t": "확인해 드리겠습니다.", "r": "a"}
]
```

#### `GET /api/v1/admin/scenarios/{id}`

시연 시나리오 한 건 (대본 줄). 권한: km

요청: `GET /api/v1/admin/scenarios/S01`

응답 200
```json
{
  "id": "S01",
  "title": "모바일 앱 로그인 실패",
  "lines": [{"t": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?", "r": "a"}, "… 외 10건"]
}
```

#### `PUT /api/v1/admin/scenarios/{id}`

시연 시나리오 수정. 권한: km

요청: `PUT /api/v1/admin/scenarios/S90`

```json
{
  "title": "예시 시나리오 (수정)",
  "text": "상담사: 감사합니다. 이지웰 고객센터입니다.\n고객: 포인트 사용 기간이 궁금해요.\n상담사: 확인해 드리겠습니다."
}
```

응답 200
```json
{"id": "S90", "title": "예시 시나리오 (수정)", "lines": [{"t": "감사합니다. 이지웰 고객센터입니다.", "r": "a"}, "… 외 2건"]}
```

#### `DELETE /api/v1/admin/scenarios/{id}`

시연 시나리오 삭제. 권한: km

요청: `DELETE /api/v1/admin/scenarios/S90`

응답 200
```json
{"ok": true}
```

### 2.10 시스템

#### `GET /api/v1/audit-logs`

변경 이력 (target 필터). 권한: 로그인

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `target` | string |  |

요청: `GET /api/v1/audit-logs?target=kms`

응답 200
```json
[
  {
    "actor": "M0101",
    "at": "2026-12-22T08:50:09.847099Z",
    "id": 30,
    "message": "다시 학습 (재색인): 조각 354개",
    "target": "search"
  },
  {
    "actor": "M0101",
    "at": "2026-12-22T08:50:09.521713Z",
    "id": 29,
    "message": "검색 설정 저장: 키워드↔의미 0.5, 추천 개수 3, 최소 적합도 0.12, 동의어 0줄, 업무용어 0개",
    "target": "search"
  }
]
```

#### `GET /api/v1/system/interfaces`

연동 인터페이스 목록 (IF-01~21). 권한: 로그인

요청: `GET /api/v1/system/interfaces`

응답 200
```json
[
  {
    "id": "IF-01",
    "status": "구축 예정",
    "flow": "Amazon Connect → WiseN",
    "name": "콜 이벤트",
    "method": "EventBridge → SQS"
  },
  {
    "id": "IF-02",
    "status": "구축 예정",
    "flow": "Amazon Connect → STT 게이트웨이",
    "name": "실시간 통화 음성",
    "method": "Kinesis Video Streams"
  },
  "… 외 19건"
]
```

#### `GET /api/v1/system/status`

구성 요소 상태 (KMS·색인·sLLM). 권한: 로그인

요청: `GET /api/v1/system/status`

응답 200
```json
{
  "kms": {"docs": 139, "types": 135, "dup": 14, "conflict": 4, "noType": 1},
  "llm": {"enabled": false, "model": ""},
  "index": {
    "docs": 139,
    "chunks": 354,
    "vocab": 3578,
    "dims": 4096,
    "used": 3227,
    "builtAtMillis": 1797929409846,
    "buildMs": 128
  },
  "stt": "시연 대본 재생 · 전사 붙여넣기 (WiseN STT 서버 연동 예정)",
  "poc": {"stt": false, "classify": false, "summarize": false},
  "time": "2026-12-22T08:50:11.173Z",
  "components": [["콜 인프라 (Amazon Connect)", "… 외 2건"], "… 외 8건"]
}
```

### 2.11 엔진 상태

#### `GET /api/v1/admin/engine-link`

엔진 연동 설정 조회. POC 연동 서버 주소, API Key 등록 여부(끝 4자리), STT·분류·요약 사용 여부, AI QA 채점 서버(AutoQA) 주소·사용·시간 제한. 권한: sys

요청: `GET /api/v1/admin/engine-link`

응답 200
```json
{
  "baseUrl": "https://hyundai-ezwell-poc.wisenstt.com",
  "wsUrl": "wss://hyundai-ezwell-poc.wisenstt.com/v1/stt",
  "keySet": false,
  "keyHint": "",
  "stt": false,
  "classify": false,
  "summarize": false,
  "sampleRate": 8000,
  "customerChannel": "left",
  "topK": 5,
  "classifyMs": 3000,
  "summarizeMs": 20000,
  "active": {"stt": false, "classify": false, "summarize": false},
  "qa": {"enabled": false, "active": false, "timeoutMs": 30000, "baseUrl": ""},
  "updatedAt": null,
  "updatedBy": null
}
```

#### `PUT /api/v1/admin/engine-link`

엔진 연동 설정 저장. 저장하면 바로 적용된다 (재시작 불필요). apiKey 를 빼면 기존 키 유지, 빈 문자열이면 삭제. qaBaseUrl·qa·qaMs 로 AutoQA 설정. 권한: sys

#### `POST /api/v1/admin/engine-link/qa-test`

AI QA 채점 서버(AutoQA) 연결 시험. GET /health → POST /qa/score(짧은 예시 통화, 첫인사 항목 1개). baseUrl 을 비우면 저장된 주소. 사내망 http://호스트:36063 형식. 권한: sys

#### `POST /api/v1/admin/engine-link/test`

POC 연동 서버 연결 시험. 저장 전 값으로도 시험할 수 있다 (apiKey 를 비우면 저장된 키). /health → /v1/types(인증·유형 코드 대조) → /v1/classify → /v1/summarize(선택) → WS /v1/stt start·ready·end·done(선택). 권한: sys

#### `POST /api/v1/admin/kms-index`

KMS 사전 처리 시작 (엔진 /kms/index)

요청: `POST /api/v1/admin/kms-index`

```json
{"kms_nos": [10, 54], "force": false}
```

응답 200
```json
{"job_id": "idx_20261222_01", "total": 2, "status": "queued"}
```

#### `GET /api/v1/admin/kms-index/{jobId}`

KMS 사전 처리 진행 확인

요청: `GET /api/v1/admin/kms-index/idx_20261222_01`

응답 200
```json
{
  "job_id": "idx_20261222_01",
  "status": "done",
  "total": 2,
  "done": 2,
  "results": [
    {
      "kms_no": 10,
      "steps": ["신청 기준 : 주문완료일 + 영업일 2일 이후에도 배송 중 상태로 변경이 안될 경우", "… 외 3건"],
      "base_date": null,
      "representative": true,
      "related": [
        {"kms_no": 18, "relation": "중복"},
        {"kms_no": 10, "relation": "상충", "note": "15번 문서와 출고지연 기준이 다름(2영업일 vs 3영업일)"}
      ],
      "status": "ok"
    },
    {
      "kms_no": 54,
      "steps": ["초기비밀번호 정책 언급가능 / 실제 초기비밀번호 언급 불가", "… 외 3건"],
      "base_date": null,
      "representative": true,
      "related": [],
      "status": "ok"
    }
  ],
  "elapsed_ms": 1
}
```

#### `GET /api/v1/system/engines`

엔진 연결 상태

요청: `GET /api/v1/system/engines`

응답 200
```json
{
  "aiQa": {
    "timeoutMs": 30000,
    "breaker": {
      "lastAt": 1797929410106,
      "errors": 0,
      "lastError": "",
      "name": "ai-engine",
      "lastMs": 11,
      "calls": 35,
      "open": false
    },
    "separate": true,
    "baseUrl": "http://localhost:8080/engine-api",
    "health": {"status": "ok", "llm": "down", "index": "ready", "kms_count": 139, "model": "local-rule"},
    "mode": "remote"
  },
  "ai": {
    "timeoutsMs": {"recommend": 1500, "qa": 30000, "summary": 5000, "answer": 3000, "ta": 1500, "search": 3000},
    "kmsSync": {
      "error": "405 Method Not Allowed: \"{\"timestamp\":\"2026-12-22T08:50:10.995Z\",\"status\":405,\"error\":\"Method Not Allowed\",\"path\":\"/engi…",
      "at": 1797929411004,
      "deleted": [140],
      "ok": false,
      "changed": [10]
    },
    "breaker": {
      "lastAt": 1797929410106,
      "errors": 0,
      "lastError": "",
      "name": "ai-engine",
      "lastMs": 11,
      "calls": 35,
      "open": false
    },
    "baseUrl": "http://localhost:8080/engine-api",
    "health": {"status": "ok", "llm": "down", "index": "ready", "kms_count": 139, "model": "local-rule"},
    "mode": "remote"
  },
  "stt": {
    "agentChannel": 1,
    "chunkMs": 200,
    "breaker": {
      "lastAt": 1797929406471,
      "errors": 0,
      "lastError": "",
      "name": "stt",
      "lastMs": 201,
      "calls": 7,
      "open": false
    },
    "sampleRate": 8000,
    "wsUrl": "ws://127.0.0.1:8080/stt-sim/stream",
    "mode": "sim"
  },
  "poc": {
    "classify": false,
    "breaker": {
      "lastAt": 0,
      "errors": 0,
      "lastError": "",
      "name": "poc-v1",
      "lastMs": -1,
      "calls": 0,
      "open": false
    },
    "stt": false,
    "baseUrl": "https://hyundai-ezwell-poc.wisenstt.com",
    "summarize": false,
    "keySet": false
  },
  "llm": {"model": "", "mode": "off", "use": "AI QA 채점(qa_score)·요약 대체 경로"}
}
```

### 2.12 Agent Assist 추천

#### `GET /api/v1/assist/nba-rules`

Next Best Action 룰 목록 (조건: always 유형 일치 · keyword 고객 발화 키워드 · neg 부정 감정). 권한: 로그인

요청: `GET /api/v1/assist/nba-rules`

응답 200
```json
[
  {
    "action": "민원 위험: 팀장 연결 여부 확인, 상담이력에 민원 키워드 기록",
    "active": true,
    "category": "이관",
    "codes": "",
    "cond": "keyword",
    "id": 92,
    "keywords": "책임자|윗사람|민원|소송|신고|소비자원",
    "kmsNo": null,
    "priority": 1,
    "updatedAt": null,
    "updatedBy": null
  },
  {
    "action": "고객 불만 감지: 공감 표현 후 처리 예상 시간부터 안내",
    "active": true,
    "category": "안내",
    "codes": "",
    "cond": "neg",
    "id": 91,
    "keywords": "",
    "kmsNo": null,
    "priority": 5,
    "updatedAt": null,
    "updatedBy": null
  },
  "… 외 26건"
]
```

#### `POST /api/v1/assist/nba-rules`

NBA 룰 추가. 권한: km

참고: cond = always(유형이 맞으면 항상)·keyword(고객 발화 키워드, | 구분)·neg(고객 부정 감정). category = 확인·처리·안내·이관·후속. priority 작을수록 먼저, 통화마다 최대 4건

요청: `POST /api/v1/assist/nba-rules`

```json
{
  "codes": "CT1700401",
  "cond": "keyword",
  "keywords": "보상|적립금",
  "action": "주문완료일 + 영업일 2일 경과 확인",
  "category": "확인",
  "kmsNo": 10,
  "priority": 10,
  "active": true
}
```

응답 200
```json
{
  "action": "예시 룰",
  "active": true,
  "category": "확인",
  "codes": "CT1700401",
  "cond": "keyword",
  "id": 93,
  "keywords": "예시",
  "kmsNo": null,
  "priority": 99,
  "updatedAt": "2026-12-22T08:50:07.966472817Z",
  "updatedBy": "S0001"
}
```

#### `PUT /api/v1/assist/nba-rules/{id}`

NBA 룰 수정. 권한: km

요청: `PUT /api/v1/assist/nba-rules/93`

```json
{
  "action": "예시 룰(수정)",
  "active": true,
  "category": "확인",
  "codes": "CT1700401",
  "cond": "keyword",
  "id": 93,
  "keywords": "예시",
  "kmsNo": null,
  "priority": 99,
  "updatedAt": "2026-12-22T08:50:07.966472817Z",
  "updatedBy": "S0001"
}
```

응답 200
```json
{
  "action": "예시 룰(수정)",
  "active": true,
  "category": "확인",
  "codes": "CT1700401",
  "cond": "keyword",
  "id": 93,
  "keywords": "예시",
  "kmsNo": null,
  "priority": 99,
  "updatedAt": "2026-12-22T08:50:07.981086061Z",
  "updatedBy": "S0001"
}
```

#### `DELETE /api/v1/assist/nba-rules/{id}`

NBA 룰 삭제. 권한: km

요청: `DELETE /api/v1/assist/nba-rules/93`

응답 200: 본문 없음

#### `POST /api/v1/assist/preview`

룰 미리보기: 상담유형·고객 발화를 넣으면 추천될 스크립트·다음 할 일. 권한: km

요청: `POST /api/v1/assist/preview`

```json
{"code": "CT1700401", "text": "주문한 지 4일 됐는데 아직 출고가 안 됐어요. 보상 되나요?", "neg": true}
```

응답 200
```json
{
  "nba": [
    {"id": 91, "action": "고객 불만 감지: 공감 표현 후 처리 예상 시간부터 안내", "category": "안내", "why": "고객 부정 감정"},
    "… 외 3건"
  ],
  "scripts": [
    {
      "id": 21,
      "stage": "guide",
      "stageName": "안내",
      "title": "출고지연보상 신청 안내",
      "body": "주문완료일로부터 영업일 2일이 지나도 출고되지 않았다면 출고지연 보상을 신청하실 수 있습니다. 복지몰 주문내역조회의 보상신청/조회 메뉴에서 신청해 주시면 됩니다.",
      "why": "유형 배송지연보상 · '출고'",
      "kmsNo": 10,
      "kmsTitle": "[복지SHOP] 출고지연보상 신청 방법 문의"
    },
    "… 외 2건"
  ]
}
```

#### `GET /api/v1/assist/recommend-logs`

추천 이력 조회 (최근 300건 안에서 상담사·종류·유형·채택 여부 필터). 권한: km

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `agentId` | string |  |
| `kind` | string |  |
| `code` | string |  |
| `adopted` | boolean |  |
| `limit` | integer |  |

요청: `GET /api/v1/assist/recommend-logs?kind=nba&limit=5`

응답 200
```json
[
  {
    "id": 2449,
    "callId": "C20261222-D76045",
    "agentId": "A1021",
    "date": "2026-12-22",
    "shownAt": "2026-12-22T17:50:05",
    "kind": "nba",
    "kindName": "다음 할 일",
    "ref": "5",
    "title": "상담이력에 추가확인 정보와 초기화 사유 기록",
    "docNo": 1,
    "docTitle": "[비밀번호초기화] 최초 로그인 고객 처리방법(미인증 고객)",
    "evidence": "유형 ID/PW문의",
    "typeCode": "CT2000203",
    "typeName": "사이트 로그인 > ID/PW문의",
    "rank": 4,
    "score": null,
    "clicked": false,
    "adopted": false,
    "vote": 0,
    "seed": false
  },
  {
    "id": 2448,
    "callId": "C20261222-3B74B4",
    "agentId": "A1021",
    "date": "2026-12-22",
    "shownAt": "2026-12-22T17:50:05",
    "kind": "nba",
    "kindName": "다음 할 일",
    "ref": "4",
    "title": "앱 최신 버전·캐시 삭제 후 재로그인 되는지 통화 중 확인",
    "docNo": 26,
    "docTitle": "[복지몰 App 접속] 오류가이드 (모바일복지몰 앱)",
    "evidence": "유형 ID/PW문의 · 키워드 '앱'",
    "typeCode": "CT2000203",
    "typeName": "사이트 로그인 > ID/PW문의",
    "rank": 4,
    "score": null,
    "clicked": false,
    "adopted": false,
    "vote": 0,
    "seed": false
  },
  "… 외 3건"
]
```

#### `GET /api/v1/assist/recommend-stats`

추천 통계: 추천 건수, 클릭률·채택률, 종류별·상담유형별·지식별·일자별, 보완 대상 지식. 권한: km

| 쿼리 | 형식 | 필수 |
|---|---|---|
| `days` | integer |  |

요청: `GET /api/v1/assist/recommend-stats?days=30`

응답 200
```json
{
  "from": "2026-11-23",
  "to": "2026-12-22",
  "days": 30,
  "total": {
    "shown": 2450,
    "clicked": 1556,
    "adopted": 1114,
    "up": 233,
    "down": 82,
    "clickRate": 63.5,
    "adoptRate": 45.5
  },
  "calls": 311,
  "byKind": [
    {
      "shown": 936,
      "clicked": 528,
      "adopted": 333,
      "up": 74,
      "down": 38,
      "clickRate": 56.4,
      "adoptRate": 35.6,
      "kind": "doc",
      "name": "업무지식"
    },
    "… 외 3건"
  ],
  "byType": [
    {
      "shown": 403,
      "clicked": 266,
      "adopted": 191,
      "up": 38,
      "down": 13,
      "clickRate": 66.0,
      "adoptRate": 47.4,
      "code": "CT1800201",
      "name": "제도 > 포인트 > 포인트문의",
      "calls": 61
    },
    "… 외 11건"
  ],
  "byItem": [
    {
      "shown": 82,
      "clicked": 53,
      "adopted": 28,
      "up": 3,
      "down": 1,
      "clickRate": 64.6,
      "adoptRate": 34.1,
      "kind": "faq",
      "kindName": "FAQ",
      "ref": "71",
      "title": "[이지웰PAY] 이지웰 페이란?",
      "docNo": 71,
      "avgRank": 1.0
    },
    "… 외 19건"
  ],
  "weak": [
    {
      "shown": 29,
      "clicked": 12,
      "adopted": 3,
      "up": 0,
      "down": 1,
      "clickRate": 41.4,
      "adoptRate": 10.3,
      "kind": "doc",
      "kindName": "업무지식",
      "ref": "65",
      "title": "[환불] 결제수단별 환불기준",
      "docNo": 65,
      "avgRank": 2.9
    },
    "… 외 5건"
  ],
  "daily": [
    {
      "shown": 472,
      "clicked": 300,
      "adopted": 211,
      "up": 41,
      "down": 21,
      "clickRate": 63.6,
      "adoptRate": 44.7,
      "date": "2026-12-15"
    },
    "… 외 5건"
  ],
  "seedShare": 98
}
```

#### `GET /api/v1/assist/scripts`

스크립트 목록 (단계: open·verify·empathy·guide·hold·close). 권한: 로그인

요청: `GET /api/v1/assist/scripts`

응답 200
```json
[
  {
    "active": true,
    "body": "감사합니다. 이지웰 고객센터 상담사 {상담사}입니다. 무엇을 도와드릴까요?",
    "codes": "",
    "id": 1,
    "keywords": "",
    "kmsNo": null,
    "sortNo": 1,
    "stage": "open",
    "title": "첫인사",
    "updatedAt": null,
    "updatedBy": null
  },
  {
    "active": true,
    "body": "정확한 안내를 위해 본인 확인 부탁드립니다. 성함과 생년월일 앞 6자리 말씀해 주시겠어요?",
    "codes": "",
    "id": 2,
    "keywords": "",
    "kmsNo": null,
    "sortNo": 2,
    "stage": "verify",
    "title": "본인 확인 요청",
    "updatedAt": null,
    "updatedBy": null
  },
  "… 외 23건"
]
```

#### `POST /api/v1/assist/scripts`

스크립트 추가. 권한: km

참고: stage = open 첫인사·verify 본인확인·empathy 공감·guide 안내·hold 대기·close 마무리. codes 는 유형 코드 접두어(쉼표), 비우면 모든 유형. {상담사} 는 상담사 이름으로 바뀜

요청: `POST /api/v1/assist/scripts`

```json
{
  "stage": "guide",
  "codes": "CT1700401",
  "title": "예시 스크립트",
  "body": "{상담사}입니다. 예시 안내 문구입니다.",
  "keywords": "예시",
  "kmsNo": 10,
  "sortNo": 99,
  "active": true
}
```

응답 200
```json
{
  "active": true,
  "body": "{상담사}입니다. 예시 안내 문구입니다.",
  "codes": "CT1700401",
  "id": 93,
  "keywords": "예시",
  "kmsNo": null,
  "sortNo": 99,
  "stage": "guide",
  "title": "예시 스크립트",
  "updatedAt": "2026-12-22T08:50:07.890137282Z",
  "updatedBy": "S0001"
}
```

#### `PUT /api/v1/assist/scripts/{id}`

스크립트 수정. 권한: km

요청: `PUT /api/v1/assist/scripts/93`

```json
{
  "active": true,
  "body": "{상담사}입니다. 예시 안내 문구입니다.",
  "codes": "CT1700401",
  "id": 93,
  "keywords": "예시",
  "kmsNo": null,
  "sortNo": 99,
  "stage": "guide",
  "title": "예시 스크립트(수정)",
  "updatedAt": "2026-12-22T08:50:07.890137282Z",
  "updatedBy": "S0001"
}
```

응답 200
```json
{
  "active": true,
  "body": "{상담사}입니다. 예시 안내 문구입니다.",
  "codes": "CT1700401",
  "id": 93,
  "keywords": "예시",
  "kmsNo": null,
  "sortNo": 99,
  "stage": "guide",
  "title": "예시 스크립트(수정)",
  "updatedAt": "2026-12-22T08:50:07.925345980Z",
  "updatedBy": "S0001"
}
```

#### `DELETE /api/v1/assist/scripts/{id}`

스크립트 삭제. 권한: km

요청: `DELETE /api/v1/assist/scripts/93`

응답 200: 본문 없음

#### `POST /api/v1/calls/{id}/recommend-events`

상담사 활용 기록 (action: open 원문·근거 열기 · adopt 상담에 활용·복사·처리 완료 · unadopt · vote ±1). 권한: 로그인

참고: open = 원문·근거 문서 열기(clicked), adopt = 상담에 활용·복사·처리 완료(adopted), unadopt = 채택 취소, vote = 적합 ±1. 화면에 처음 보인 추천만 이력에 있음

요청: `POST /api/v1/calls/C20261222-3B74B4/recommend-events`

```json
{"kind": "doc", "ref": "54", "action": "adopt"}
```

응답 200
```json
{
  "id": 2436,
  "callId": "C20261222-3B74B4",
  "agentId": "A1021",
  "date": "2026-12-22",
  "shownAt": "2026-12-22T17:50:05",
  "kind": "doc",
  "kindName": "업무지식",
  "ref": "54",
  "title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
  "docNo": 54,
  "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
  "evidence": "1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도 안내",
  "typeCode": "CT2000203",
  "typeName": "사이트 로그인 > ID/PW문의",
  "rank": 1,
  "score": 100,
  "clicked": true,
  "adopted": true,
  "vote": 1,
  "seed": false
}
```

#### `GET /api/v1/calls/{id}/recommend-logs`

통화 한 건의 추천 이력 (추천 결과·근거 문서·클릭·채택). 권한: 로그인

요청: `GET /api/v1/calls/C20261222-3B74B4/recommend-logs`

응답 200
```json
[
  {
    "id": 2436,
    "callId": "C20261222-3B74B4",
    "agentId": "A1021",
    "date": "2026-12-22",
    "shownAt": "2026-12-22T17:50:05",
    "kind": "doc",
    "kindName": "업무지식",
    "ref": "54",
    "title": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "docNo": 54,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 운영 > 본인인증 완료 고객",
    "evidence": "1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도 안내",
    "typeCode": "CT2000203",
    "typeName": "사이트 로그인 > ID/PW문의",
    "rank": 1,
    "score": 100,
    "clicked": true,
    "adopted": true,
    "vote": 1,
    "seed": false
  },
  {
    "id": 2437,
    "callId": "C20261222-3B74B4",
    "agentId": "A1021",
    "date": "2026-12-22",
    "shownAt": "2026-12-22T17:50:05",
    "kind": "doc",
    "kindName": "업무지식",
    "ref": "53",
    "title": "[복지몰] 비밀번호 초기화 > 본인인증 미운영",
    "docNo": 53,
    "docTitle": "[복지몰] 비밀번호 초기화 > 본인인증 미운영",
    "evidence": "1. 비밀번호를 알고 있는 경우 : 추가 정보(생년월일, 사번 등) 확인 후 PW 오류 횟수를 초기화 후 로그인 재시도 안내",
    "typeCode": "CT2000203",
    "typeName": "사이트 로그인 > ID/PW문의",
    "rank": 2,
    "score": 88,
    "clicked": false,
    "adopted": false,
    "vote": 0,
    "seed": false
  },
  "… 외 11건"
]
```

## 3. 실시간 이벤트 (STOMP, IF-10)

화면은 SockJS 없이 `ws(s)://{host}/ws` 에 STOMP 로 연결하고, 통화를 만들거나 고르면 `/topic/call/{callId}` 를 구독합니다. 연결이 끊기면 다시 붙은 뒤 `GET /api/v1/calls/{id}/snapshot` 으로 상태를 한 번에 채웁니다. 모든 이벤트는 같은 봉투 `{type, callId, seq, at, data}` 를 쓰고, `seq` 는 통화 안에서 1씩 늘어 빠진 이벤트를 알아챌 수 있습니다.

| type | 보내는 시점 | data 주요 필드 |
|---|---|---|
| `status` | 재생·일시정지·통화 상태가 바뀔 때 | status, playing, position, customer, source |
| `partial` | STT 부분 결과 (endPoint=false, 저장 안 함, 화자별로 따로 표시하고 그 화자의 segment 가 오면 지움) | r(c·a), t (마스킹) |
| `segment` | 확정 발화마다 (마스킹 후) | idx, r, t, at, src, maskCount, terms[], sent, sttMs, audioMs, confidence |
| `analysis` | 발화마다 분석 결과 (내장 엔진 먼저, AI 엔진 응답이 오면 같은 이벤트를 덮어 보냄) | classification, keywords, ta{emotion,trend,negCount,intents}, recommendations[], similar[], nextAction, checks[], maskTotal, timing, engine{ta,recommend,answer} |
| `notice` | 엔진 연결 실패·대체 등 알림 | message, level |
| `recording` | 녹취 송출 시작·진행(1초마다)·완료 | state(streaming·done), seconds, position, finals, elapsedMs, stopped (done 에서 true 면 정지: position = 실제 보낸 위치) |
| `summary_draft` | 통화 종료 후 요약 초안 | inquiry, action, result, keywords[], recommendedKms[], by(engine·llm·rule) |
| `qa_result` | 규칙 채점 직후, AI 채점 완료 후 한 번 더 | total, grade, status(auto·review), items[{id,n,a,w,sc,why,ev}], reasons[], engine(rule·llm), conf |
| `call_ended` | 통화 종료 | durationSec |

`status` 예시
```json
{
  "type": "status",
  "callId": "C20261222-7FA349",
  "seq": 1,
  "at": "2026-12-22T17:49:56.519906011+09:00",
  "data": {"playing": true, "source": "시연 대본", "status": "통화 중", "position": 0, "customer": "-"}
}
```

`segment` 예시
```json
{
  "type": "segment",
  "callId": "C20261222-7FA349",
  "seq": 2,
  "at": "2026-12-22T17:49:56.575992094+09:00",
  "data": {
    "idx": 0,
    "r": "a",
    "t": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?",
    "maskCount": 0,
    "terms": [],
    "at": "00:00",
    "src": "시연 대본",
    "sent": null
  }
}
```

`analysis` 예시
```json
{
  "type": "analysis",
  "callId": "C20261222-7FA349",
  "seq": 5,
  "at": "2026-12-22T17:49:56.658832914+09:00",
  "data": {
    "classification": {
      "large": "제도",
      "code": "CT1800201",
      "confidence": 45,
      "small": "포인트문의",
      "middle": "포인트",
      "alt": {"large": "취소/환불", "code": "CT1300401", "confidence": 38, "small": "환불문의", "middle": "환불"},
      "candidates": [
        {"large": "제도", "code": "CT1800201", "confidence": 45, "small": "포인트문의", "middle": "포인트"},
        {"large": "취소/환불", "code": "CT1300401", "confidence": 38, "small": "환불문의", "middle": "환불"}
      ]
    },
    "similar": [{"title": "[포인트] 특별포인트 선택결제 가능여부 문의", "n": 101}, "… 외 2건"],
    "keywords": ["취소", "… 외 4건"],
    "recommendations": [
      {
        "n": 65,
        "title": "[환불] 결제수단별 환불기준",
        "answer": "주문취소 또는 반품 완료 후 환불은 결제수단으로 환불되며 포인트/적립금은 취소 시점 즉시 환불되고 \n개인결제 수단은 승인취소 후 반영까지 3~5영업일 소요 될 수 있습니다.\n\n[답변가이드]\n1. 환불 처리 기준\n(1…",
        "path": "취소/환불 > 환불 > 환불문의",
        "code": "CT1300401",
        "channel": "복지몰",
        "conflict": "",
        "date": "",
        "dup": [],
        "source": "원본",
        "kind": "doc",
        "score": 100,
        "raw": 0.635125399348218,
        "keywordScore": 1,
        "vectorScore": 0.2702507986964359,
        "evidence": "A. 단순변심의 경우 제도마감으로 사용기간이 종료된 포인트는 환원되지 않으나 불량/파손/오배송의등 판매자 귀책의 경우 적립금으로 환원 됩니다.",
        "lead": "주문취소 또는 반품 완료 후 환불은 결제수단으로 환불되며 포인트/적립금은 취소 시점 즉시 환불되고 \n개인결제 수단은 승인취소 후 반영까지 3~5영업일 소요 될 수 있습니다."
      },
      "… 외 2건"
    ],
    "faq": [],
    "nextAction": {"steps": ["환불 처리 기준", "… 외 5건"], "sourceKmsNo": 65, "text": "본인 확인부터 진행하세요."},
    "checks": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10,
        "why": "모두 이행",
        "ev": [0, "… 외 2건"],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "ta": {
      "emotion": "neu",
      "trend": ["neu"],
      "negCount": 0,
      "fromStt": false,
      "intents": ["취소·환불", "방법·정보 문의"]
    },
    "maskTotal": 0,
    "timing": {"assistMs": 15.147667, "taMs": 2.910162},
    "scripts": [
      {
        "id": 43,
        "stage": "guide",
        "stageName": "안내",
        "title": "제도마감 후 취소 안내",
        "body": "포인트 사용기간이 끝난 뒤 취소하시면 고객님 사유일 때는 사용하신 포인트가 소멸됩니다. 업체나 당사 사유라면 적립금으로 지급해 드립니다.",
        "why": "유형 포인트문의 · '작년'",
        "kmsNo": 19,
        "kmsTitle": "[복지몰] 제도마감 후 취소/환불 문의"
      },
      {
        "id": 2,
        "stage": "verify",
        "stageName": "본인확인",
        "title": "본인 확인 요청",
        "body": "정확한 안내를 위해 본인 확인 부탁드립니다. 성함과 생년월일 앞 6자리 말씀해 주시겠어요?",
        "why": "단계: 본인확인 전"
      }
    ],
    "nba": [
      {
        "id": 33,
        "action": "포인트 사용기간 만료 여부 확인: 고객 사유면 소멸, 업체·당사 사유면 적립금 지급",
        "category": "확인",
        "why": "유형 포인트문의 · 키워드 '작년'",
        "kmsNo": 19,
        "kmsTitle": "[복지몰] 제도마감 후 취소/환불 문의"
      },
      {
        "id": 34,
        "action": "사용기간 종료 건은 상담사 취소 불가 → 취소 사유 기재 후 관리자 처리 요청",
        "category": "이관",
        "why": "유형 포인트문의 · 키워드 '작년'",
        "kmsNo": 19,
        "kmsTitle": "[복지몰] 제도마감 후 취소/환불 문의"
      }
    ]
  }
}
```

`summary_draft` 예시
```json
{
  "type": "summary_draft",
  "callId": "C20261222-7FA349",
  "seq": 36,
  "at": "2026-12-22T17:49:57.226568964+09:00",
  "data": {
    "action": "제도 마감으로 포인트 사용기간이 끝난 상태라 단순 변심으로 취소하시면 결제하신 포인트는 소멸됩니다. → 업체나 당사 과실로 취소되는 경우에는 사용하신 포인트를 복지몰 적립금으로 지급해 드리고, 적립금은 지급일 기준 …",
    "by": "engine",
    "recommendedKms": [65, "… 외 2건"],
    "result": "업체나 당사 과실로 취소되는 경우에는 사용하신 포인트를 복지몰 적립금으로 지급해 드리고, 적립금은 지급일 기준 2개월 뒤 말일까지 쓰실 수 있습니다. (후속 조치 없음)",
    "ms": 26.78907,
    "keywords": ["결제", "… 외 7건"],
    "edited": false,
    "inquiry": "포인트 · 포인트문의 — 고객: \"작년 복지포인트로 산 상품인데 지금 취소하면 포인트 돌려받을 수 있나요?\"",
    "confirmed": false,
    "consultType": {"large": "제도", "small": "포인트문의", "middle": "포인트", "code": "CT1800201", "by": "ai"},
    "followUps": [],
    "durationSec": 0,
    "kmsDocs": [{"title": "[환불] 결제수단별 환불기준", "n": 65}, "… 외 2건"]
  }
}
```

`qa_result` 예시
```json
{
  "type": "qa_result",
  "callId": "C20261222-7FA349",
  "seq": 37,
  "at": "2026-12-22T17:49:57.260060271+09:00",
  "data": {
    "items": [
      {
        "id": "greet",
        "n": "첫인사 (인사·소속·이름)",
        "a": "맞이인사",
        "w": 10,
        "sc": 10,
        "why": "모두 이행",
        "ev": [0, "… 외 2건"],
        "flag": false,
        "crit": false,
        "pend": false
      },
      "… 외 7건"
    ],
    "total": 100,
    "conf": 77,
    "notes": ["상담유형 판단 확신도 낮음"],
    "reasons": [],
    "status": "auto",
    "doc": 65,
    "docTitle": "[환불] 결제수단별 환불기준",
    "code": "CT1800201",
    "type": "포인트문의",
    "path": "제도 › 포인트 › 포인트문의",
    "grade": "S",
    "pass": true,
    "engine": "rule",
    "ms": 2.559515,
    "rubric": {
      "id": "ksqi",
      "name": "KSQI 기본안",
      "version": 1,
      "std": "KSQI",
      "th": {"conf": 60, "pass": 91, "review": 85},
      "items": {
        "ivr": {
          "m": "ipcc",
          "tip": "통화 전사가 아니라 WiseN IPCC 통계(응답률·대기시간·포기호)로 따로 산출하는 KSQI 차원입니다.",
          "kw": ""
        },
        "greet": {
          "m": "kw_all",
          "tip": "“감사합니다. 이지웰 고객센터 상담사 ○○○입니다. 무엇을 도와드릴까요?”처럼 밝은 인사와 소속·이름을 함께 전합니다.",
          "kw": "감사합니다|안녕하세요|안녕하십니까\n이지웰|고객센터\n상담사"
        },
        "empathy": {
          "m": "kw_any",
          "tip": "고객 상황을 들은 직후 “많이 불편하셨겠습니다. 바로 확인해 드리겠습니다.”처럼 공감과 처리 의지를 함께 전합니다.",
          "kw": "죄송|불편|걱정|그러셨군요|당황|양해|드리겠습니다|해 드리고"
        },
        "ban": {
          "m": "kw_ban",
          "tip": "“담당이 아니다”, “모르겠다” 대신 “정확히 확인해서 안내해 드리겠습니다.”로 바꿔 말합니다.",
          "kw": "모르겠습니다|제 담당이 아니|규정상 안 됩니다|알아서 하세요|그건 불가능|저도 몰라요"
        },
        "verify": {
          "m": "order",
          "tip": "계정·주문 정보를 보기 전에 “본인 확인을 위해 성함과 생년월일 말씀 부탁드립니다.”로 먼저 확인합니다.",
          "kw": "본인 확인|성함|생년월일"
        },
        "acc": {
          "m": "kms",
          "tip": "추천 지식의 근거 문단대로 안내하고, 확실하지 않으면 추측하지 말고 “확인 후 정확히 안내해 드리겠습니다.”로 시간을 확보합니다.",
          "kw": ""
        },
        "cond": {
          "m": "cond",
          "tip": "기간·금액·횟수 같은 조건은 숫자로 정확히 말합니다. 예: “주문완료 후 14일 이내 신청하시면 됩니다.”",
          "kw": ""
        },
        "pii": {"m": "pii", "tip": "전화번호·생년월일은 전체를 다시 읽지 말고 “끝자리 6789 맞으실까요?”처럼 일부만 확인합니다.", "kw": ""},
        "close": {
          "m": "kw_all",
          "tip": "마무리 전에 “더 궁금하신 점 없으신가요?”로 추가 문의를 확인하고 끝인사로 맺습니다.",
          "kw": "궁금하신|다른 문의|추가로\n감사합니다|좋은 하루"
        }
      }
    },
    "llm": true
  }
}
```

`call_ended` 예시
```json
{
  "type": "call_ended",
  "callId": "C20261222-7FA349",
  "seq": 38,
  "at": "2026-12-22T17:49:57.260745839+09:00",
  "data": {"durationSec": 0}
}
```

`recording` 예시
```json
{
  "type": "recording",
  "callId": "C20261222-D76045",
  "seq": 2,
  "at": "2026-12-22T17:50:00.795038778+09:00",
  "data": {"state": "streaming", "position": 0, "channels": 2, "sourceRate": 16000, "seconds": 24}
}
```

`partial` 예시
```json
{
  "type": "partial",
  "callId": "C20261222-D76045",
  "seq": 4,
  "at": "2026-12-22T17:50:00.974050162+09:00",
  "data": {"t": "앱으로", "r": "c"}
}
```

## 4. STT 스트리밍 (IF-06)

BMT 구조: 녹취 파일(화면의 상담 지원 > 녹취 파일, 또는 `POST /api/v1/calls/{id}/recording`)을 백엔드가 채널별 PCM 으로 바꿔 STT 서버 WebSocket 에 실시간 속도로 보냅니다. 기준은 STT 서버 WebSocket 가이드 v2.0.3 (변경 가능)입니다. 방향(direction)마다 WebSocket 1개: TX = 상담사 채널, RX = 고객 채널. 모노 녹취는 RX 한 세션입니다.

| 순서 | 방향 | 메시지 |
|---|---|---|
| 1 | 백엔드 → STT | WebSocket 연결 (`wisen.engine.stt.ws-url`, 선택 `Authorization: Bearer`) |
| 2 | 백엔드 → STT | CALLSTART (Text) |
| 3 | STT → 백엔드 | CALLSTART 응답, `result=true` 면 수신 준비. 3초(control-timeout-ms) 안에 없으면 실패 |
| 4 | 백엔드 → STT | 음성 패킷 (Binary) 200ms 마다 |
| 5 | STT → 백엔드 | TEXT 결과 (4와 병행). `endPoint=false` 부분, `true` 최종 |
| 6 | 백엔드 → STT | CALLEND (Text) |
| 7 | STT → 백엔드 | CALLEND 응답 (남은 결과를 다 보낸 뒤). 10초(final-timeout-ms) 대기 |
| 8 | 백엔드 | WebSocket 종료 |

CALLSTART
```json
{
  "requestType": "CALLSTART",
  "uid": "C20261217-3BDB39",
  "ext": "A1021",
  "conId": "IN",
  "direction": "TX",
  "division": "",
  "tag1": "A1021",
  "tag2": "S01",
  "tag3": "bmt-recording"
}
```

CALLSTART 응답
```json
{
  "responseType": "CALLSTART",
  "uid": "C20261217-3BDB39",
  "ext": "A1021",
  "conId": "IN",
  "direction": "TX",
  "result": true
}
```

음성 패킷: `"PVO"`(3바이트) + JSON 길이(4자리 ASCII, 예 `0058`) + JSON + PCM. PCM 은 signed 16-bit little-endian 모노, 서버 샘플레이트(기본 8,000Hz), WAV 헤더 없음. payloadSize 는 세션 안에서 고정(기본 3,200바이트 = 200ms)이라 마지막 패킷은 0으로 채웁니다.
```json
{"id": "C20261217-3BDB39", "direction": "TX", "payloadSize": 3200}
```

TEXT 결과
```json
{
  "uid": "C20261217-3BDB39",
  "direction": "RX",
  "responseType": "TEXT",
  "transcripts": [
    {
      "text": "주문한 지 4일 됐는데 아직 출고가 안 됐어요",
      "endPoint": true,
      "startTime": 3.8,
      "endTime": 6.5,
      "words": [{"word": "주문한", "startTime": 3.8, "endTime": 4.2, "confidence": "0.92"}, "…"]
    }
  ]
}
```

CALLEND / 응답
```json
{"requestType": "CALLEND", "uid": "C20261217-3BDB39", "direction": "TX"}
```
```json
{"responseType": "CALLEND", "uid": "C20261217-3BDB39", "direction": "TX", "result": true}
```

| close code | 뜻 | 백엔드 처리 |
|---|---|---|
| 1000 | 정상 종료 (CALLEND 전이면 인식 엔진 오류일 수 있음) | 화면 알림 |
| 1001 | 무수신 타임아웃 | 화면 알림, 차단기 실패 기록 |
| 1002 | 전송 계층 오류 | 같음 |
| 1011 | 제어 메시지 처리 오류 | 같음 |
| 1013 | 동시 접속 한도 초과 또는 라이선스 만료 | 같음 |

최종 결과는 마스킹 후 `segment` 이벤트로 화면에 가고, 고객 발화면 분류·추천·실시간 QA 를 돌립니다. STT 확정 지연 = 결과 `endTime` 에 해당하는 패킷을 보낸 시각부터 결과를 받은 시각까지(목표 1.5초), 상담 화면 응답시간 탭에 표시합니다. 3번 연속 실패하면 30초 동안 STT 연결을 막습니다.

**내장 STT 시뮬레이터.** STT 서버가 설정되지 않으면(`WISEN_STT_MODE` ≠ `wisen`) 백엔드는 같은 프로토콜의 내장 시뮬레이터 `ws://127.0.0.1:{port}/stt-sim/stream` 로 보냅니다. 음성은 인식하지 않고, 음량으로 발화 구간을 나눠 구간마다 선택한 시나리오의 다음 문장을 돌려줍니다. 모노 녹취는 CALLSTART `tag3` 에 `mono` 를 붙이고, 시뮬레이터는 `transcripts[].speaker` (`agent`·`customer`, 시뮬레이터 전용)로 화자를 알립니다.

**push 대안 (STT 게이트웨이가 결과를 보내는 경우).** `POST /api/v1/ingest/stt/{callId}/segments`, 헤더 `X-Engine-Token` (`WISEN_INGEST_TOKEN`). 예시는 2장 STT 연동 참고.

## 5. AI 엔진 API

기준은 현대이지웰 BMT Mock API 명세서 1차안이고 경로·필드가 같습니다 (snake_case). `/qa/score` 와 `/health` 는 AutoQA 채점 API 명세서 v1.0.0 (2026-12-17)과 같습니다. 백엔드가 클라이언트이며(`WISEN_AI_MODE=remote`, `WISEN_AI_BASE_URL`), AI QA 채점 서버를 따로 두면 `WISEN_AI_QA_BASE_URL` 로 채점만 그 서버에 보냅니다 (차단기 `ai-qa`, 상태는 `/api/v1/system/engines` 의 `aiQa`). 내장 엔진도 같은 계약을 `/engine-api/...` 로 엽니다. 아래 예시는 내장 엔진 응답입니다.

공통: `conversation_id` = WiseN 통화 ID, `history` = `[{"customer":"…"} | {"agent":"…"}]` 시간 순, 개인정보는 마스킹한 문장. 응답의 `status` 는 `ok`·`partial`·`fallback`, `elapsed_ms` 와 `timing` 으로 단계별 지연을 돌려줍니다.

| 기능 | 메서드 · 경로 | 백엔드가 부르는 시점 | 시간 제한 (설정 키) |
|---|---|---|---|
| TA | `POST /ta/analyze` | 고객 발화가 확정될 때마다 | 1.5초 (ta-ms) |
| 지식 추천 | `POST /assist/recommend` | TA 직후, type_code = TA 소분류 | 1.5초 (recommend-ms) |
| 추천 답변 | `POST /assist/answer` | 추천 직후, kms_nos = 추천 출처 (최대 5) | 3초 (answer-ms) |
| AI Summary | `POST /summary/consult` | 통화 종료 1회 | 5초 (summary-ms) |
| AI QA 채점 | `POST /qa/score` | 통화 종료 후 비동기, 품질관리 재채점 | 30초 (qa-ms) |
| KMS 검색 | `POST /kms/search` | 상담사가 검색할 때 | 3초 (search-ms) |
| KMS 원문 | `GET /kms/{kms_no}` | — | 2초 |
| 사전 처리 | `POST /kms/index, GET /kms/index/{job_id}` | 운영자 (POST /api/v1/admin/kms-index) | 10초 (index-ms) |
| 상태 | `GET /health` | 엔진 상태 화면 | 2초 |

대체 규칙: 연결 실패·시간 초과·5xx 면 내장 엔진 결과를 `status=fallback` 으로 쓰고 차단기에 기록, 3번 연속 실패하면 30초 동안 내장 엔진만 씁니다. 4xx 는 입력 문제라 대체하지 않고 화면에 알립니다. AI QA 채점은 엔진이 실패하면 sLLM 직접 호출, 그것도 없으면 규칙 채점 결과를 유지합니다.

### `POST /ta/analyze`

TA: 상담유형 분류·키워드 (고객 발화마다)

요청
```json
{
  "conversation_id": "C20261217-DOC001",
  "history": [
    {"agent": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?"},
    {"customer": "주문한 지 4일 됐는데 아직 출고가 안 됐어요. 보상 받을 수 있나요?"}
  ],
  "with_candidates": true
}
```

응답 200
```json
{
  "conversation_id": "C20261217-DOC001",
  "category": {"code": "CT1700401", "large": "혜택/보상", "middle": "보상", "small": "배송지연보상"},
  "candidates": [
    {"rank": 1, "code": "CT1700401", "path": "혜택/보상 > 보상 > 배송지연보상", "confidence": 78},
    {"rank": 2, "code": "CT1700405", "path": "혜택/보상 > 보상 > 기타보상", "confidence": 13}
  ],
  "keywords": ["주문", "… 외 2건"],
  "status": "ok",
  "elapsed_ms": 1
}
```

오류: 400 CONTENT_REQUIRED · CONTENT_TOO_LONG, 422 VALIDATION_ERROR

### `POST /assist/recommend`

Assist 지식 추천: 출처·처리 절차

요청
```json
{
  "conversation_id": "C20261217-DOC001",
  "cntnt": "주문한 지 4일 됐는데 아직 출고가 안 됐어요. 보상 받을 수 있나요?",
  "history": [
    {"agent": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?"},
    {"customer": "주문한 지 4일 됐는데 아직 출고가 안 됐어요. 보상 받을 수 있나요?"}
  ],
  "type_code": "CT1700401",
  "top_k": 3
}
```

응답 200
```json
{
  "conversation_id": "C20261217-DOC001",
  "sources": [{"kms_no": 10, "title": "[복지SHOP] 출고지연보상 신청 방법 문의"}, "… 외 2건"],
  "steps": ["신청 기준 : 주문완료일 + 영업일 2일 이후에도 배송 중 상태로 변경이 안될 경우", "… 외 3건"],
  "status": "ok",
  "elapsed_ms": 1,
  "timing": {"retrieval_ms": 1, "llm_ms": 0}
}
```

오류: 400 CONTENT_REQUIRED, 422 VALIDATION_ERROR

### `POST /assist/answer`

Assist 추천 답변 생성

요청
```json
{
  "conversation_id": "C20261217-DOC001",
  "cntnt": "주문한 지 4일 됐는데 아직 출고가 안 됐어요. 보상 받을 수 있나요?",
  "history": [
    {"agent": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?"},
    {"customer": "주문한 지 4일 됐는데 아직 출고가 안 됐어요. 보상 받을 수 있나요?"}
  ],
  "kms_nos": [10, "… 외 2건"]
}
```

응답 200
```json
{
  "conversation_id": "C20261217-DOC001",
  "rcmd_cntnt": "주문완료일 + 영업일 2일 이후에도 출고가 지연될 경우 14일 이내 보상 신청이 가능합니다. : PC/MO(모바일) - 경로 : 복지몰 > 주문내역조회 > 보상신청/조회 > 출고지연 보상신청",
  "sources": [{"kms_no": 10, "title": "[복지SHOP] 출고지연보상 신청 방법 문의"}],
  "status": "ok",
  "elapsed_ms": 0,
  "timing": {"llm_ms": 0}
}
```

오류: 400 CONTENT_REQUIRED, 404 KMS_NOT_FOUND, 422 VALIDATION_ERROR

### `POST /summary/consult`

AI Summary: 문의·처리·결과 (통화 종료 후)

요청
```json
{
  "conversation_id": "C20261217-DOC001",
  "history": [{"agent": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?"}, "… 외 4건"],
  "kms_refs": [10, "… 외 2건"]
}
```

응답 200
```json
{
  "conversation_id": "C20261217-DOC001",
  "inquiry": "보상 · 배송지연보상 — 고객: \"주문한 지 4일 됐는데 아직 출고가 안 됐어요.\"",
  "action": "",
  "result": "주문 완료 후 2영업일이 지나 출고지연 보상 신청이 가능합니다. (후속 조치 없음)",
  "status": "partial",
  "elapsed_ms": 2,
  "timing": {"llm_ms": 0},
  "follow_ups": null
}
```

오류: 400 CONTENT_REQUIRED · CONTENT_TOO_LONG, 422 VALIDATION_ERROR

### `POST /qa/score`

AI QA 채점: 루브릭 항목별 점수·사유·근거 발화 (통화 종료 후·재채점)

AutoQA 채점 API 명세서 v1.0.0 과 같은 계약 (채점 전용 서버는 WISEN_AI_QA_BASE_URL). 통화 종료 후 백엔드가 규칙 채점(rule_scores)과 함께 보낸다. 엔진은 항목별 score(0~weight)·reason·evidence(history 순번)를 돌려준다. 개인정보(pii)·IPCC 연동 항목은 백엔드가 직접 판정하므로 보내지 않는다. score 가 null 인 항목이 있으면 status=partial. keywords 는 줄바꿈(\n)으로 그룹을, '|' 로 같은 그룹의 대체 표현을 나눈다 (kw_all = 모든 그룹 충족). method: kw_all·kw_any·kw_ban·order·kms·cond, scope: all·first·last (scope_count = 범위 발화 수). 검사 순서: 형식(422) → 발화 유무(400) → 길이 20,000자(400) → 평가 항목 유무(422) → KMS(404). 보정: score 0.5점 단위·0~weight, evidence 범위 안·중복 제거·오름차순·최대 8개, reason·comment 200자, total = Σscore×100÷Σweight. LLM 실패는 200 + status=fallback (백엔드는 쓰지 않고 sLLM 직접 호출·규칙 채점으로 넘어감). 기본 시간 제한 30초(qa-ms).

요청
```json
{
  "conversation_id": "C20261217-DOC001",
  "history": [{"agent": "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?"}, "… 외 4건"],
  "rubric": {
    "id": "ksqi",
    "version": 3,
    "items": [
      {
        "id": "greet",
        "area": "맞이인사",
        "name": "첫인사 (인사·소속·이름)",
        "weight": 10,
        "method": "kw_all",
        "scope": "first",
        "scope_count": 1,
        "keywords": "감사합니다|안녕하세요\n이지웰|고객센터\n상담사",
        "tip": "",
        "critical": false
      },
      "… 외 2건"
    ]
  },
  "kms_refs": [10, "… 외 2건"],
  "rule_scores": [],
  "model": null
}
```

응답 200
```json
{
  "conversation_id": "C20261217-DOC001",
  "items": [{"id": "greet", "score": 10.0, "reason": "모두 이행", "evidence": [0]}, "… 외 2건"],
  "total": 100.0,
  "confidence": 92,
  "comment": "",
  "status": "ok",
  "elapsed_ms": 2,
  "timing": {"llm_ms": 0}
}
```

오류: 400 CONTENT_REQUIRED · CONTENT_TOO_LONG (history 20,000자), 404 KMS_NOT_FOUND (kms_refs), 422 VALIDATION_ERROR (rubric.items 없음·method 오류)

### `POST /kms/search`

KMS 검색

요청
```json
{"query": "출고지연 보상", "top_k": 3}
```

응답 200
```json
{
  "items": [
    {
      "kms_no": 17,
      "title": "[복지SHOP] 출고지연보상 신청 결과 확인 방법 문의",
      "score": 0.75,
      "base_date": null,
      "representative": true,
      "related": []
    },
    "… 외 2건"
  ],
  "status": "ok",
  "elapsed_ms": 0,
  "timing": {"retrieval_ms": 0, "llm_ms": 0}
}
```

오류: 400 CONTENT_REQUIRED, 422 VALIDATION_ERROR

### `GET /kms/{kmsNo}`

KMS 원문

응답 200
```json
{
  "kms_no": 10,
  "title": "[복지SHOP] 출고지연보상 신청 방법 문의",
  "body": "주문완료일 + 영업일 2일 이후에도 출고가 지연될 경우 14일 이내 보상 신청이 가능합니다. : PC/MO(모바일)\n- 경로 : 복지몰 > 주문내역조회 > 보상신청/조회 > 출고지연 보상신청\n\n[답변가이드]\n1. 신…"
}
```

오류: 404 KMS_NOT_FOUND

### `DELETE /kms/{kmsNo}`

KMS 색인에서 삭제

오류: 404 KMS_NOT_FOUND

### `POST /kms/index`

KMS 사전 처리 시작 (처리 절차·기준일·중복·상충)

요청
```json
{"kms_nos": [10], "force": false}
```

응답 202
```json
{"job_id": "idx_20261222_02", "total": 1, "status": "queued"}
```

오류: 422 VALIDATION_ERROR

### `GET /kms/index/{jobId}`

KMS 사전 처리 진행 확인

응답 200
```json
{
  "job_id": "idx_20261222_02",
  "status": "done",
  "total": 1,
  "done": 1,
  "results": [
    {
      "kms_no": 10,
      "steps": ["신청 기준 : 주문완료일 + 영업일 2일 이후에도 배송 중 상태로 변경이 안될 경우", "… 외 3건"],
      "base_date": null,
      "representative": true,
      "related": [
        {"kms_no": 18, "relation": "중복"},
        {"kms_no": 10, "relation": "상충", "note": "15번 문서와 출고지연 기준이 다름(2영업일 vs 3영업일)"}
      ],
      "status": "ok"
    }
  ],
  "elapsed_ms": 0
}
```

오류: 404 JOB_NOT_FOUND

### `GET /health`

상태 확인

응답 200
```json
{"status": "ok", "llm": "down", "index": "ready", "kms_count": 139, "model": "local-rule"}
```

### 오류 본문

```json
{
  "detail": {
    "error_code": "CONTENT_REQUIRED",
    "message": "history(고객 발화)는 필수 항목입니다.",
    "conversation_id": "C20261217-DOC001"
  }
}
```

```json
{"detail": {"error_code": "KMS_NOT_FOUND", "message": "KMS 99999번이 없습니다.", "conversation_id": null}}
```

```json
{
  "detail": {
    "error_code": "VALIDATION_ERROR",
    "message": "rubric.items는 필수 항목입니다.",
    "conversation_id": "C20261217-DOC001"
  }
}
```

## 6. sLLM 직접 호출 (대체 경로)

AI 엔진이 없거나 실패할 때 AI QA 채점에 쓰는 경로입니다. 백엔드가 vLLM OpenAI 호환 `POST {WISEN_LLM_BASE_URL}/v1/chat/completions` 를 부르고 JSON 으로만 답하게 합니다 (`WISEN_LLM_MODEL`, `WISEN_LLM_API_KEY`, `WISEN_LLM_TIMEOUT_MS` 기본 30초, `WISEN_LLM_SYSTEM_AS_USER=true` 면 system 메시지를 user 메시지 앞에 붙임). 3번 연속 실패하면 30초 동안 막습니다.

채점 응답 형식
```json
{
  "items": [{"id": "empathy", "sc": 10, "why": "불편 직후 사과 표현", "ev": [2]}],
  "conf": 85,
  "comment": "공감 표현이 자연스럽습니다"
}
```

서버는 점수를 0.5점 단위·배점 안으로 자르고, 개인정보 노출 항목은 규칙으로만 판정하며, 총점·검수 대상 판정은 루브릭 기준으로 다시 계산합니다.

