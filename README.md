# WiseN AICC 상담 어시스턴트

현대이지웰 컨택센터 구축 제안용 BMT 데모를 **React + Spring Boot** 구조로 옮긴 실행 프로젝트입니다.
GSN 제공 범위인 세 층을 한 저장소에 담았습니다.

| 층 | 내용 | 경로 |
|---|---|---|
| 백엔드 엔진 | 검색·분류·다음 할 일·요약·AI QA 채점, REST·WebSocket API | `backend/` |
| 응용 앱 | 상담사·팀장용: 대시보드, 상담 지원, AI QA 결과, 내 코칭 | `/dash`, `/console`, `/qa`, `/coaching` |
| 통합 어드민 웹 | 운영·관리자용: 사용자·권한, 평가기준, 코칭 관리, 지식 관리(키워드 관리 포함), Agent Assist 추천, 엔진 연동 설정, 개인정보 마스킹, 연동 현황, 감사 로그 | `/admin/*` |
| AI 엔진 서버 | 임베딩(BGE-M3)·Qdrant 검색·LangGraph·sLLM(vLLM) 으로 분류·추천·답변·요약·AI QA·KMS 사전 처리. 백엔드 `WISEN_AI_MODE=remote` 로 연결 | `ai-engine/` ([README](ai-engine/README.md)) |
| 통합관리콘솔 | Amazon Connect 콜 통계·대시보드·이벤트·모니터링·통화이력과 BI형 리포트. 위 앱과 따로 실행 | `connect-console/` ([README](connect-console/README.md)) |

브라우저 단일 HTML 데모의 규칙 엔진(지식 검색, 상담유형 분류, 다음 할 일, 요약, AI QA 채점)을 Java로 그대로 이식했으며, 같은 질의에 데모와 같은 점수를 냅니다.

## 바로 실행

### 1) 서버 하나로 실행 (Java 21만 있으면 됨)

```bash
cd backend
./mvnw spring-boot:run        # Windows: mvnw.cmd spring-boot:run
```

브라우저에서 http://localhost:8080 을 엽니다. 빌드된 화면이 `backend/src/main/resources/static`에 들어 있어 Node 없이 바로 뜹니다.
기본 DB는 PC 데모용 파일형 H2(PostgreSQL 모드, `backend/data/`)입니다. 운영·BMT는 PostgreSQL을 씁니다.
스키마와 데모 데이터는 모두 Flyway SQL(`backend/src/main/resources/db/migration/`)로 들어갑니다: 계정 19명, 지식 139건, 상담유형 135개, 시연 시나리오 12개, 채점된 과거 통화 308건. 테이블 설명은 [docs/database.md](docs/database.md), 컬럼 정의는 [docs/table-definitions.md](docs/table-definitions.md)에 있습니다.

### 2) 화면 개발 모드 (Node 20 이상)

```bash
# 터미널 1
cd backend && ./mvnw spring-boot:run
# 터미널 2
cd frontend && npm install && npm run dev
```

http://localhost:5173 에서 열리며, `/api`와 `/ws`는 8080으로 프록시됩니다.
화면을 고친 뒤 단일 서버에 반영하려면 `npm run build` 후 `dist/` 내용을 `backend/src/main/resources/static/`에 복사합니다.

### 3) Docker Compose (PostgreSQL + pgvector)

```bash
docker compose up -d --build
```

http://localhost:8080 . RFP ECR-013에 맞춰 운영 DB는 PostgreSQL을 씁니다.
예전 버전으로 만든 DB 볼륨이 있으면 `docker compose down -v`로 지우고 다시 올립니다 (예전 볼륨에는 Flyway 이력이 없습니다).

## 환경 변수

| 변수 | 기본값 | 설명 |
|---|---|---|
| `DB_URL` | H2 파일 DB | 예: `jdbc:postgresql://localhost:5432/wisen` |
| `DB_USER`, `DB_PASSWORD` | `sa` / 빈 값 | DB 계정 |
| `WISEN_LLM_BASE_URL` | 없음 | WiseN sLLM(OpenAI 호환 `/v1/chat/completions`) 주소. AI 엔진이 없을 때 QA 재채점에 사용. 둘 다 없으면 규칙 엔진만 사용 |
| `WISEN_LLM_MODEL`, `WISEN_LLM_API_KEY` | 없음 | sLLM 모델명과 키 |
| `WISEN_AI_QA_BASE_URL` | (빈 값) | AI QA 채점 서버(AutoQA)를 따로 둘 때 주소. `/qa/score` 만 이 서버로 보냄 |
| `WISEN_AI_MODE`, `WISEN_AI_BASE_URL` | `local` | AI 엔진 서버(TA·추천·답변·요약·KMS 검색·AI QA 채점). `remote` 면 엔진 서버를 부르고 실패 시 내장 엔진으로 대체 |
| `WISEN_POC_BASE_URL`, `WISEN_POC_API_KEY` | `https://hyundai-ezwell-poc.wisenstt.com` / 빈 값 | POC 연동 서버(상담 분석 API v1) 처음 값. 보통은 통합 어드민 > 시스템 > **엔진 연동 설정**에서 키를 넣고 STT·분류·요약을 켭니다(저장 즉시 적용, DB 값 우선) |
| `WISEN_EMBED_FRAME_ANCESTORS` | (비움) | AI Assist(/embed)는 CCAP 에서 SSO 로 여는 별도 창으로 씁니다(고객사 보안정책상 iFrame 불가). 정책이 바뀌어 iFrame 을 허용할 때만 CCAP 주소를 넣습니다(공백으로 여러 개) |
| `WISEN_STT_MODE`, `WISEN_STT_WS_URL` | `script` | `wisen` 이면 녹취를 실제 STT 서버 WebSocket 으로 송출. 그 밖에는 내장 STT 시뮬레이터로 송출 (상담 지원 > 녹취 파일) |

설계서는 [docs/design.md](docs/design.md), 엔드포인트별 요청·응답 예시는 [docs/api-reference.md](docs/api-reference.md)(생성기 `tools/apidoc/gen.py`), 엔진 연동 규격은 [docs/engine-integration.md](docs/engine-integration.md)에 있고, 서버를 띄우면 http://localhost:8080/swagger-ui.html 에서 API를 바로 호출해 볼 수 있습니다 (정의 ①·② = 설명·예시가 있는 명세서, ③·④ = 실행 중인 코드 기준). CCAP 연동 화면은 http://localhost:8080/embed/demo, CCAP 에 넣을 도킹 스크립트는 `/wisen-dock.js` 입니다 (설계서 4.2.1).


### 서버 없이 여는 단독 HTML 데모

팀 공유·발표용으로 파일 하나만 열면 되는 데모를 만들 수 있습니다. 시연 서버에서 화면이 읽는 응답과 시나리오별 통화 이벤트를 녹화해 파일 안에 넣고, 브라우저 안의 가짜 서버가 그 녹화를 돌려줍니다. 저장·확정은 그 브라우저 안에서만 반영되고, 녹취 파일 STT 송출은 빠집니다.

```bash
(cd backend && rm -rf data && mvn spring-boot:run)   # 시연 데이터를 새로 띄운 서버
python3 tools/offline/record-gets.py > /tmp/gets.json
node tools/offline/record-calls.mjs > /tmp/calls.json
(cd frontend && npx vite build --mode offline)
python3 tools/offline/build.py /tmp/gets.json /tmp/calls.json wisen-demo.html
```

녹화는 새 기능이 들어갈 때마다 다시 떠야 합니다. 옛 녹화로 만들면 새 카드·기능의 결과가 빠집니다. 파일은 Edge·Chrome 으로 직접 엽니다(앱 미리보기 안에서는 외부 접속이 막혀 POC 연결이 안 됩니다).

서버판과 다른 점: 시나리오 재생은 녹화한 실제 엔진 결과를 그대로 보여 줍니다. 녹취를 새로 열면 STT·분류·요약만 POC 서버를 부르고, 추천 답변 생성(Gemma 4)·의미 검색(BGE-M3)·AI 감정 분석은 하지 않습니다(지식 추천은 단어 일치 검색, 감정은 정해진 단어, QA 는 규칙 채점). 바꾼 내용은 새로고침하면 처음으로 돌아가고, 엔진 연동 설정과 카드 배치만 그 브라우저에 남습니다.

단독 HTML 에서도 POC 실서버(상담 분석 API v1)를 붙일 수 있습니다. 통합 어드민 > 시스템 > 엔진 연동 설정에 **웹 전용 키**를 넣고 STT·분류·요약을 켜면, 브라우저가 POC 서버를 직접 부릅니다(설정은 그 브라우저에만 저장). 상담 지원에서 스테레오 녹취 파일을 열어 재생하면 WS /v1/stt 로 실시간 송출되고, 고객 발화마다 /v1/classify, 통화 종료 시 /v1/summarize 를 부릅니다. 지식 추천(FAQ·업무지식·스크립트·NBA)은 파일에 넣은 KMS 목록으로 브라우저가 하이브리드 검색해 계산하고, 대화록에는 서버판과 같은 규칙으로 업무용어 밑줄과 개인정보 마스킹(키워드 관리·개인정보 마스킹 화면의 규칙, 기본 10개)을 붙입니다. 두 화면에서 바꾼 내용은 그 브라우저에만 반영됩니다. 통화가 끝나면 로그인한 계정의 평가기준으로 브라우저가 규칙 채점(offline/qa.ts)을 하고, 같은 화면의 "AI QA 채점 서버 (AutoQA)" 주소를 켜 두면 브라우저가 AutoQA `/qa/score` 를 직접 불러 결과를 바꿉니다(사내망 PC, AutoQA 쪽 CORS 허용 필요).

## 데모 흐름

1. 오른쪽 위에서 계정을 고릅니다 (상담사 김하늘, 매니저, QA 담당 등).
2. **상담 지원**에서 시나리오(S01~S12)를 고르고 재생하거나(속도 1x·2x·4x·즉시는 시나리오 대본에만 적용), 통화 바의 녹취 버튼으로 녹취 파일·URL을 넣으면 STT 발화가 실시간(WebSocket)으로 들어오고, 상담유형 분류, 추천 지식, 다음 할 일, 실시간 QA가 갱신됩니다.
3. 통화 종료를 누르면 요약 초안과 AI QA 점수(KSQI 8항목)가 나옵니다. 요약을 확정하면 CCAP 전송 미리보기를 볼 수 있습니다.
4. **품질 관리**에서 QA 결과 목록, 항목별 근거, 2차 검수, 이의제기를 확인합니다. 매니저 계정은 팀 대시보드를 봅니다.
5. 머리글의 **통합 어드민** 버튼으로 관리 화면에 들어갑니다 (전체 관리자 박정우 계정이면 모든 메뉴가 보입니다).
   - **사용자·권한**: 사용자 등록·소속·역할 변경·비활성, 역할 × 기능 권한 표. 관리 권한자가 한 명도 안 남는 변경은 막습니다.
   - **평가기준**: KSQI 항목의 사용 여부·배점·평가 방식·키워드·코칭 문구, 합격·검수·등급 기준을 고쳐 새 판으로 저장합니다. 배점 합 100을 검사하고, 판별 이력에서 예전 판을 불러올 수 있으며, [지난 통화 재채점]으로 검수 완료·이의제기 건을 뺀 통화를 새 기준으로 다시 매깁니다.
   - **코칭**: 상담사별 취약 항목(이행률 낮은 순)을 보고 코칭을 등록합니다. QA 결과 상세의 [이 통화로 코칭 등록]으로도 들어옵니다. 상담사는 응용 앱 [내 코칭]에서 확인하고, 코치가 완료 처리합니다. 팀장은 자기 팀만 다룹니다.
   - **지식 관리**: KMS 등록·수정·되돌리기, 엑셀·CSV 일괄 등록, 상담유형, 검색 가중치(BM25 대 벡터) 조정과 재색인.
   - **시스템**: 인터페이스 목록(IF-01~21)과 감사 로그(누가 언제 무엇을 바꿨는지).

## 구조

```
backend/   Spring Boot 4.1 · Java 21 · JPA · STOMP WebSocket · Apache POI
  engine/     검색(BM25 + 2·3-gram 해시 벡터), 텍스트 처리, 분류, 다음 할 일
  call/       통화 세션, 시나리오 재생, 발화 가져오기(텍스트·Contact Lens JSON), 요약
  qa/         채점 기준, 규칙 채점, 결과·검수·이의제기, 대시보드
  knowledge/  KMS, 상담유형, 검색 설정, 일괄 등록, 추천 피드백
  account/    사용자·역할 권한 (첫 기동 때 데모 계정 19명 적재)
  coach/      코칭 등록·확인·완료
  llm/        sLLM 게이트웨이 (선택)
frontend/  React 19 · TypeScript · Vite · TanStack Query · zustand · @stomp/stompjs
```

주요 API (`/api/v1`): `GET /kms/search?q=`, `POST /calls`, `POST /calls/{id}:play|pause|step|end`, `POST /calls/{id}/utterance`, `POST /calls/{id}/segments:import`, `PUT /calls/{id}/summary`, `GET /qa/results`, `GET /qa/results/{id}`, `POST /qa/results/{id}/review|appeal`, `GET /dashboards/me`, `GET|PUT /rubrics/default`, `GET /rubrics/default/versions`, `POST /rubrics/default:rescore`, `GET /qa/weak-items?agentId=`, `GET|POST /coachings`, `POST /coachings/{id}:ack|done`, `GET|POST /admin/users`, `PUT /admin/users/{id}`, `GET /admin/roles`, `PUT /admin/roles/{role}`, `GET /audit-logs`, `GET|PUT /search/settings`, `POST /search/index:rebuild`, `POST /import:preview`.
실시간 이벤트는 STOMP `/ws` 접속 후 `/topic/call/{callId}` 구독으로 받습니다.
사용자 식별은 데모용 `X-User-Id` 헤더입니다.

## 아직 없는 것

- Amazon Connect, CCAP, SSO 실연동 (시나리오 재생과 미리보기로 대체). 실시간 STT 는 녹취 파일 송출로 WiseN STT(POC 서버)·Amazon Transcribe 에 실제 연결됨
- 어드민 전용 대시보드(센터 KPI·IPCC 통계), 공지·스크립트 관리, 개인정보 열람 이력
- pgvector 컬럼 기반 벡터 검색 (현재는 메모리 색인, DB는 PostgreSQL 호환)


## HTML 데모 기능 대조표

화면별 기능이 HTML 데모와 어떻게 대응하는지, 어떤 API를 쓰는지, 어떻게 확인했는지는 [docs/feature-parity.md](docs/feature-parity.md)에 있습니다.
