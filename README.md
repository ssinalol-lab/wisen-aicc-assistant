# WiseN AICC 상담 어시스턴트

현대이지웰 컨택센터 구축 제안용 BMT 데모를 **React + Spring Boot** 구조로 옮긴 실행 프로젝트입니다.
브라우저 단일 HTML 데모의 규칙 엔진(지식 검색, 상담유형 분류, 다음 할 일, 요약, AI QA 채점)을 Java로 그대로 이식했으며, 같은 질의에 데모와 같은 점수를 냅니다.

## 바로 실행

### 1) 서버 하나로 실행 (Java 21만 있으면 됨)

```bash
cd backend
./mvnw spring-boot:run        # Windows: mvnw.cmd spring-boot:run
```

브라우저에서 http://localhost:8080 을 엽니다. 빌드된 화면이 `backend/src/main/resources/static`에 들어 있어 Node 없이 바로 뜹니다.
기본 DB는 파일형 H2(PostgreSQL 모드, `backend/data/`)이고, 첫 기동 때 지식 139건, 상담유형 135건, 채점된 과거 통화 308건을 자동으로 넣습니다.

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

## 환경 변수

| 변수 | 기본값 | 설명 |
|---|---|---|
| `DB_URL` | H2 파일 DB | 예: `jdbc:postgresql://localhost:5432/wisen` |
| `DB_USER`, `DB_PASSWORD` | `sa` / 빈 값 | DB 계정 |
| `WISEN_LLM_BASE_URL` | 없음 | WiseN sLLM(OpenAI 호환 `/v1/chat/completions`) 주소. 없으면 규칙 엔진만 사용 |
| `WISEN_LLM_MODEL`, `WISEN_LLM_API_KEY` | 없음 | sLLM 모델명과 키 |

## 데모 흐름

1. 오른쪽 위에서 계정을 고릅니다 (상담사 김하늘, 매니저, QA 담당 등).
2. **상담 지원**에서 시나리오(S01~S12)를 고르고 재생하면 STT 발화가 실시간(WebSocket)으로 들어오고, 상담유형 분류, 추천 지식, 다음 할 일, 실시간 QA가 갱신됩니다.
3. 통화 종료를 누르면 요약 초안과 AI QA 점수(KSQI 8항목)가 나옵니다. 요약을 확정하면 CCAP 전송 미리보기를 볼 수 있습니다.
4. **품질 관리**에서 QA 결과 목록, 항목별 근거, 2차 검수, 이의제기를 확인합니다. 매니저 계정은 팀 대시보드를 봅니다.
5. **지식 관리 / 상담유형 / 인덱스 설정**에서 KMS 등록·수정·되돌리기, 엑셀·CSV 일괄 등록, 검색 가중치(BM25 대 벡터) 조정과 재색인을 합니다.

## 구조

```
backend/   Spring Boot 4.1 · Java 21 · JPA · STOMP WebSocket · Apache POI
  engine/     검색(BM25 + 2·3-gram 해시 벡터), 텍스트 처리, 분류, 다음 할 일
  call/       통화 세션, 시나리오 재생, 발화 가져오기(텍스트·Contact Lens JSON), 요약
  qa/         채점 기준, 규칙 채점, 결과·검수·이의제기, 대시보드
  knowledge/  KMS, 상담유형, 검색 설정, 일괄 등록, 추천 피드백
  llm/        sLLM 게이트웨이 (선택)
frontend/  React 19 · TypeScript · Vite · TanStack Query · zustand · @stomp/stompjs
```

주요 API (`/api/v1`): `GET /kms/search?q=`, `POST /calls`, `POST /calls/{id}:play|pause|step|end`, `POST /calls/{id}/utterance`, `POST /calls/{id}/segments:import`, `PUT /calls/{id}/summary`, `GET /qa/results`, `GET /qa/results/{id}`, `POST /qa/results/{id}/review|appeal`, `GET /dashboards/me`, `GET|PUT /search/settings`, `POST /search/index:rebuild`, `POST /import:preview`.
실시간 이벤트는 STOMP `/ws` 접속 후 `/topic/call/{callId}` 구독으로 받습니다.
사용자 식별은 데모용 `X-User-Id` 헤더입니다.

## 아직 없는 것

- Amazon Connect, 실시간 STT, CCAP, SSO 실연동 (모두 시나리오 재생과 미리보기로 대체)
- 채점 기준 편집기, 코칭, 계정 관리 화면
- pgvector 컬럼 기반 벡터 검색 (현재는 메모리 색인, DB는 PostgreSQL 호환)
