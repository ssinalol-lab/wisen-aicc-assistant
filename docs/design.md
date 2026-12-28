# WiseN 상담 어시스턴트 설계서 (React · Spring Boot)

기준: main 저장소 현재 코드 (2026-12-22). 상세 규격은 [API 명세서](api-reference.md), [엔진 연동 명세](engine-integration.md), [데이터베이스](database.md)·[테이블 정의서](table-definitions.md), [기능 대조표](feature-parity.md)에 있습니다.

## 0. 이번 판에서 바뀐 점

### 0.00 2026-12-22 추가: 키워드 관리 · 개인정보 마스킹 관리

| 항목 | 내용 |
|---|---|
| 키워드 관리 | 통합 어드민 > 지식 관리 > 키워드 관리 (`/admin/keywords`, 권한 km). 업무용어(분류·STT 표시형·STT 사전 포함 여부·사용·메모)와 제외어를 등록·일괄 추가·수정·삭제. "적용 중 전체" 보기는 상담유형 자동·KMS 말머리 자동·등록 업무용어를 출처별로 보여 주고, × 로 바로 제외어로 돌림. 저장하면 검색 색인을 다시 만들어 대화록 밑줄·TA 키워드·추천 근거 강조에 즉시 반영 |
| STT 사전 내보내기 | 등록 업무용어 중 STT 포함분을 Amazon Connect·Contact Lens 커스텀 어휘 형식(Phrase·IPA·SoundsLike·DisplayAs 탭 구분, 50KB 제한, 숫자·공백 든 말은 제외 목록으로 표시)의 txt 로 내려받음 |
| 개인정보 마스킹 | 통합 어드민 > 시스템 > 개인정보 마스킹 (`/admin/masking`, 수정 권한 sys). 규칙(이름·정규식·마스킹 형식 $1~$9·예시·순서·AI QA 판정 포함·사용)을 추가·수정·삭제·시험. 기본 10개에 고객사 Q23 Mute 대상(카드·주민·외국인등록·운전면허·계좌·여권)과 휴대폰·생년월일·사번 포함 |
| 적용 위치 | STT 전사·직접 입력·전사 가져오기 모두 화면 표시·DB 저장·AI 엔진 전송 전에 같은 규칙으로 마스킹. AI QA 개인정보 노출 항목은 "QA 판정"이 켜진 규칙에 상담사 발화가 걸리면 감점 |
| 검증 | 저장 전 서버에서 정규식 컴파일, Java 전용 문법 차단(단독 HTML 과 같은 동작), $n 그룹 범위, 빈 문자열 일치 금지, 예시 문장이 실제로 마스킹되는지 확인 |
| DB | V6 `keyword`(업무용어 50·제외어 38 시드), `mask_rule`(10개 시드). 기존 `search_setting.terms` 는 호환용으로만 읽음 |
| 단독 HTML | 같은 화면·API 를 브라우저 안에서 처리(이 브라우저에서만 반영) |

### 0.0 2026-12-21 추가: POC 연동 서버 (상담 분석 API v1)

| 항목 | 내용 |
|---|---|
| 연동 대상 | POC 서버 `https://hyundai-ezwell-poc.wisenstt.com` (상담 분석 API 명세서 0.0.1): `WS /v1/stt` 실시간 STT, `POST /v1/classify` 상담유형 분류, `POST /v1/summarize` 상담 요약. 인증 `X-API-Key`(서버용 키) |
| 설정 화면 | 통합 어드민 > 시스템 > 엔진 연동 설정 (`/admin/engines`). 주소·API Key·기능별 사용(STT·분류·요약)·샘플레이트·고객 채널·후보 수·시간 제한. 저장 즉시 적용, DB `engine_link`, 키는 끝 4자리만 표시, 감사 로그 |
| 연결 시험 | /health → /v1/types(인증·유형 코드 대조) → /v1/classify → /v1/summarize → WS /v1/stt, 단계별 결과·시간 |
| 변환 | 분류: 마지막 고객 발화(불확실하면 이어 붙여 재시도, 그래도 불확실하면 직전 분류 유지), score×100 = 신뢰도. 요약: 고객→문의, 상담사→처리, 전체→결과. STT: 통화 1건 = 스테레오 세션 1개, 100ms PCM16 인터리브 |
| 내장 유지 | TA 키워드, 지식 추천·추천 답변·AI QA·KMS 검색 (명세서 8장 제공 예정). 실패 시 기능별 내장 대체·화면 알림 |

### 0.0a 2026-12-21 추가: 고객사 12/18 질의답변 반영 (SFR-029 추천 범위, iFrame 불가)

고객사 답변: FAQ 추천과 업무지식 추천은 같은 엔진에서 대상만 나눠도 되고, 스크립트는 등록분 검색·추천이면 충분하며, NBA 는 유형별 룰(관리자 등록·수정), 근거는 문서명·링크·검색 단락, 추천 이력·통계는 DB 집계로 구현해도 됩니다(sLLM·GPU 불필요). 또 iFrame 은 본사 보안정책상 쓸 수 없고 SSO 기반 URL 호출만 허용됩니다(12.16 접수 4번, SFR-001/020).

| 답변 항목 | 구현 | 화면 · API |
|---|---|---|
| FAQ ↔ 업무지식 분리 | `kms_doc.kind`(faq·doc). 같은 하이브리드 검색 한 번에서 업무지식 상위 N 과 FAQ 를 나눔. FAQ 는 최고 점수의 45% 이상이고 현재 상담유형과 대분류가 같거나 80% 이상일 때만 | 추천 카드 탭 [업무지식 / FAQ / 스크립트], 새 항목 빨간 점. `analysis.recommendations`·`analysis.faq`, `GET /kms?kind=` |
| 스크립트 추천 | 등록 스크립트(`assist_script`)를 상담유형 코드 접두어·대화 단계(첫인사·본인확인·공감·안내·대기·마무리)·키워드로 골라 최대 3건. `{상담사}` 치환. AI 생성 없음 | 스크립트 탭(복사 = 채택). 어드민 > Agent Assist 추천 > 상담 스크립트. `analysis.scripts`, `/assist/scripts` |
| 의도(유형) 분류 → 추천 | 실시간 분류(또는 상담사 지정) 코드로 업무지식 순위·FAQ 필터·스크립트·NBA 를 다시 계산. 분류가 바뀌면 재분석 | 추천 카드 "✓ 유형 일치" |
| 룰 기반 NBA | `nba_rule`(조건 always·keyword·neg, 구분 확인·처리·안내·이관·후속, 우선순위, 근거 지식). 통화마다 최대 4건. 관리자 등록·수정·미리보기 | [다음 할 일 · 유형별 룰] 카드(체크 = 처리 완료). 어드민 > 다음 할 일(NBA) 룰. `analysis.nba`, `/assist/nba-rules`, `/assist/preview` |
| 근거 문서 | 추천마다 문서명·[근거 문서 ↗] 링크·검색 단락. 링크는 `/doc/{n}?hl=` 새 창에서 그 단락을 노란색으로 표시 | DocLink · DocPage |
| 추천 이력·통계 | `recommend_log`: 통화·상담사·종류·대상·근거·유형·순위·점수·클릭·채택·피드백. 처음 보인 항목만 기록. 통계: 건수·열어 본 비율·채택률·종류별·유형별·지식별·일자별·보완 대상(추천 5건 이상, 채택 15% 미만) | 어드민 > 추천 이력 · 통계. `/calls/{id}/recommend-events`, `/calls/{id}/recommend-logs`, `/assist/recommend-logs`, `/assist/recommend-stats` |
| iFrame 불가 → 별도 창 + SSO | AI Assist(/embed)는 CCAP·통합 어드민에서 새 창으로 열고(자석: CCAP 창 오른쪽에 붙어 따라감), 1회용 SSO 티켓(60초, HMAC 서명)으로 재로그인 없이 같은 계정. CCAP 반영은 `window.opener` postMessage + 복사 아이콘. iFrame 패널 모드 제거, CSP `frame-ancestors 'self'` | `/wisen-dock.js`, `POST /auth/sso-ticket` → `/embed?sso=` → `POST /auth/sso`. 운영은 SAML 2.0 + AD SSO 와 연결 |

단독 HTML 데모도 같은 규칙(offline/assist.ts)과 같은 화면으로 동작합니다(이력은 그 브라우저 메모리, SSO 는 흉내).

AI QA(2026-12-22): 엔진 연동 설정에 AutoQA 채점 서버 주소·사용·시간 제한·연결 시험을 추가했습니다. 통화가 끝나면 규칙 채점을 먼저 보여 주고 AutoQA 결과로 바꿉니다. 단독 HTML 도 녹취·직접 입력 통화를 같은 평가기준으로 규칙 채점하고, AutoQA 가 켜져 있으면 브라우저가 직접 /qa/score 를 부릅니다. 작업 중에는 마우스 포인터가 작업 중 모양(cursor: progress)으로 바뀝니다.

상담 지원 화면 정리(2026-12-22): 녹취 파일·URL 줄을 실시간 통화 바에 합쳐 세로 한 줄을 줄였습니다(녹취를 열면 파형·통화 정보 자리를 녹취 컨트롤이 씀). 가운데 탭(Agent Assist·AI Summary·AI QA) 높이 34px, 추천 지식·업무지식·FAQ 탭 26px. 통화 바의 [한 줄] 버튼은 없앴습니다(`:step` API 는 남김). 버튼 글씨는 가운데 정렬·최소 폭 64px. 1800px 이하 화면에서는 통화 정보의 STT 출처 항목을 숨깁니다. 단독 HTML 에서는 실제 STT·직접 입력 대화록에도 서버판과 같은 업무용어 밑줄·개인정보 마스킹을 붙이고, 녹취를 연 통화의 상담사 이름은 로그인 계정으로 씁니다.

### 0.1 2026-12-19 판 (2026-12-16 판 대비)

| 항목 | 2026-12-16 판 | 이번 판 |
|---|---|---|
| STT 창 구성 | STT 한 줄 아래에 녹취 파일 줄을 따로 두고, 펼친 대화록 높이 고정 | 녹취 컨트롤(파일 열기·URL·미니 파형·재생·정지·속도·소리)을 STT 한 줄 바 안에 통합. 파일을 끌어오면 바 전체가 놓는 곳이 됨. 펼친 대화록은 기본 150px, 아래 경계를 끌어 높이 조절(기억, 더블클릭 초기화) |
| 인식 중(partial) 표시 | 한 칸만 두어 두 화자가 동시에 말하면 덮어씀. 확정 발화가 있으면 한 줄 바에 안 보임 | 화자별로 따로 표시하고 확정되면 그 화자 것만 지움. 한 줄 바는 인식 중 자막을 먼저 보여 줌 |
| 녹취 정지·재시작 | 정지해도 서버가 끝 위치를 보내 파형·시간이 끝까지 채워짐. 통화 종료 때 소리가 계속 남 | 정지 시점에서 파형·시간 고정, recording 이벤트에 stopped·position(실제 보낸 위치). 통화 종료·정지 시 소리도 멈춤. 다시 시작하면 처음부터 새 통화로 송출(STT 는 이어 보내기 없음) |
| AI QA 채점 서버 | AI 엔진 서버 하나로만 /qa/score 호출 | AutoQA 채점 API 명세서 v1.0.0 기준. 채점 전용 서버 주소 WISEN_AI_QA_BASE_URL(별도 차단기 ai-qa), 상태 화면 aiQa |
| AI QA 입력 검사 | 발화 → 길이 → 항목 → KMS, rubric.items 없음은 400 | 형식(422) → 발화(400) → 길이(400) → 평가 항목(422) → KMS(404). id·배점·scope 형식 검사, 500 INTERNAL_ERROR 본문 |
| AI QA 결과 처리 | score null 을 0점으로 처리, 근거 번호 정렬·개수 제한 없음 | null(status=partial) 항목은 규칙 채점 점수 유지. 근거 발화는 범위 안·중복 제거·오름차순·최대 8개, 사유·총평 200자, 0.5점 단위. rule_scores 는 보낸 항목만 |
| /health | status·llm·index·kms_count | model 추가 |
| 상담 지원 배치 | STT 한 줄 바 + 펼침 대화록, 3단 = TA 분석 / Agent Assist / AI Summary·AI QA | 3단 = 1) STT 대화록(항상 보임) 2) 탭 Agent Assist · AI Summary · AI QA (요약·QA 탭은 통화 종료 후 활성, 종료 시 AI Summary 로 자동 전환) 3) TA 분석 · 상담유형 분류 + KMS 검색/응답시간/처리 이력 |
| 추천 지식 목록 | 발화마다 목록이 통째로 바뀜 | 읽는 동안 멈춤·새 추천 알림, 📌 고정, NEW, 이전 추천 |
| AI QA 탭 | 점수·감점 상위 4개만 | 평가기준(루브릭) 전 항목 AutoQA 결과·근거 발화·평가 기준 문구 |
| 시연 응대 품질 | 모든 시나리오가 모범 응대(100점) | 통화 바 [응대] 선택: 본인 확인 누락·첫인사/끝인사 누락·공감 없음·금지어·개인정보 복창·조건 누락/부정확 안내·종합 미흡. 대본의 상담사 발화를 바꿔 감점 통화 재현 (POST /calls variants) |
| 추천 지식 화면 비중 | 통화 바·녹취 바·탭·카드 제목에 세로 공간 사용 | 통화 바 60px·녹취 바 35px로 압축, 탭과 겹치는 카드 제목 제거, 추천 카드 원문 보기를 아래 줄 버튼으로, 처리 절차 접기(높이 860px 미만이면 기본 접힘, 선택 기억), 발화 직접 입력 칸 제거. 1440×900 기준 추천 영역 374→485px |
| AI Summary 탭 | 문의·처리·결과 입력칸만 | 입력칸은 내용 길이에 맞추고 아래에 "상담 정보"(통화 시간·발화 수, 상담유형과 AI 분류/상담사 지정, 고객 감정 변화, 참조 KMS 제목, 키워드)와 "약속·후속 조치"(상담사가 약속한 문장, 체크한 항목은 확정 시 상담 결과 끝에 "후속 조치:"로 추가). 후속 조치는 AI 엔진 /summary/consult 응답 follow_ups(선택 필드)를 먼저 쓰고 규칙 추출로 보완 |
| 상담유형 분류 | AI 1순위·2순위만 표시, 상담사 수정 불가 | AI 후보 1·2순위 + 상담사 선택·직접 지정. 확정 유형이 추천 지식·요약·CCAP·AI QA 에 반영 (PUT /calls/{id}/classification) |
| 상담 지원 열 폭 | 직접 조절한 폭을 px 로 저장, 창을 줄이면 가운데 Agent Assist 열만 좁아짐 | 3단 폭을 화면 대비 비율로 저장·적용(창 크기와 함께 같은 비율로 변함, 열별 최소 폭 유지). 가운데 열이 좁으면 탭 이름 축약. 예전 px 저장값은 비율로 자동 변환 |
| 상담유형 선택 표시 | 통화 종료 후 유형을 바꾸면 TA 카드가 그대로 | 종료 후에도 TA 카드·요약·CCAP 가 함께 바뀜. 고른 후보 줄은 굵은 테두리·왼쪽 띠·반짝임, 줄 어디를 눌러도 선택. 엔진 후보가 1개면 2순위를 내장 분류로 채워 "보조" 표시 |
| CCAP 연동 화면 | 없음 | CCAP iFrame 용 AI Assist(/embed, 4.2.1), 자석 도킹 스크립트 /wisen-dock.js, 통합어드민 머리줄 [AI Assist] 버튼 |
| API 문서(Swagger UI) | 실행 중인 코드에서 만든 정의만 | 명세서 정의(설명·실제 요청/응답 예시 포함, /openapi/*.yaml)를 기본으로 보여 주고, 코드 기준 정의도 함께 선택 가능 |
| 화면 브랜드 | 파랑·보라 계열 | 현대이지웰 사이트 브랜드 컬러(청록 그린 #0A9882 계열, 주색 #08806D, 보조 #0196FF). 헤더 WiseN 옆에 현대이지웰 로고를 은은하게 공동 표기 |

### 0.2 전환 전 목표 설계 대비

지난판은 전환 전에 잡은 목표 설계였고, 이번 판은 실제로 만든 코드에 맞춰 다시 썼습니다. 달라진 것은 다음과 같습니다.

| 항목 | 지난판 | 이번 판 (구현 기준) |
|---|---|---|
| 백엔드 런타임 | Java 25, Gradle 멀티 모듈, 실행 단위 3개 | Java 21, Maven 단일 애플리케이션(wisen-api). STT 송출·채점 비동기는 같은 프로세스 안의 스레드 풀. 실행 단위 분리는 운영 단계 계획으로 남김 |
| DB | PostgreSQL + pgvector, 테이블 27개 1차안 | PostgreSQL, Flyway SQL V1~V3, 테이블 15개. 지식 벡터는 AI 엔진 서버(BGE-M3 + Qdrant) 쪽이라 pgvector 를 쓰지 않음. PC 데모는 같은 SQL 을 H2(PostgreSQL 모드)로 실행 |
| STT 연동 | STT 가 WiseN 으로 전사를 밀어 넣음, 16kHz, Redis Streams 중계 | 백엔드가 STT 서버에 WebSocket 클라이언트로 접속해 녹취를 실시간 송출 (STT 가이드 v2.0.3: CALLSTART → "PVO" 패킷 → TEXT → CALLEND), 8kHz, 방향별 세션(TX 상담사·RX 고객). push 수신은 대안 경로로 유지 |
| AI 엔진 연동 | Spring AI 로 sLLM·임베딩 직접 호출 | AI 엔진 서버 REST 계약(현대이지웰 BMT Mock API 명세서 1차안): TA → 지식 추천 → 추천 답변, 요약, KMS 검색·사전 처리, AI QA 채점(/qa/score, WiseN 제안). 백엔드에 같은 계약의 내장 엔진이 있어 엔진 없이도 시연 |
| AI QA 채점 | sLLM 직접 호출 | AI 엔진 /qa/score 우선, 실패 시 sLLM 직접 호출, 둘 다 없으면 규칙 채점 유지 |
| 화면 | 데모 메뉴 5개를 응용 앱에 그대로 | 응용 앱(대시보드·상담 지원·품질 관리)과 통합 어드민(/admin: 사용자·권한, 평가기준, 코칭 과제, 지식 관리, 시연 시나리오, 시스템)으로 분리 |
| 대시보드 | 데모 구성 | 새 디자인 구성 + 팀별 비교(일자별 점수·KSQI 이행률) + VOC 키워드 통계 |
| 시연 데이터 | 코드에 고정된 대본 | 시나리오·계정·KMS·상담유형·평가 통화 308건 모두 DB. 시나리오는 통합 어드민에서 편집 |
| 녹취 | 없음 | 상담 지원 실시간 통화 바 안의 녹취 컨트롤(파일 열기·끌어다 놓기·URL, 미니 파형, 송출·정지). STT 서버가 없으면 내장 STT 시뮬레이터 |

## 1. 개요

현대이지웰 컨택센터 AICC 상담 어시스턴트 제안(GSN, 제안서 마감 2027-01-04)의 BMT·구축용 설계입니다. GSN 은 백엔드 엔진, 응용 앱, 통합 어드민 웹을 모두 제공합니다. 모든 솔루션 명칭은 WiseN 입니다.

목표는 BMT용 HTML 데모의 화면 구조와 동작을 그대로 두고, 화면은 React 로, 분류·검색·요약·QA 엔진은 Spring Boot 서버로 옮기며, 데모가 흉내 내던 STT·AI 엔진·sLLM·CCAP·Amazon Connect 연동을 실제 인터페이스로 바꾸는 것입니다.

전환 원칙은 다음 네 가지입니다.

1. 브라우저에는 표시와 입력만 남깁니다. 분류·검색·채점 계산은 모두 서버에서 합니다.
2. 외부 시스템(STT, AI 엔진, sLLM, CCAP, Amazon Connect, SSO)은 서버의 연동 계층 뒤에 둡니다. 엔진을 바꿔도 화면과 응용 API 는 바뀌지 않습니다.
3. 엔진 경계마다 같은 계약의 내장 구현을 둡니다. 실제 엔진이 없거나 실패해도 화면은 내장 결과로 계속 동작하고, 대체된 사실을 화면에 표시합니다.
4. RFP 표준 플랫폼(ECR-013: Linux, Apache Tomcat, PostgreSQL)과 AWS 구성을 따릅니다. Agent Assist 는 전화 채널에만 적용합니다.

## 2. 전체 아키텍처

```
[상담사·팀장·QA·관리자 브라우저]
   React 응용 앱 (/dash /console /qa /coach /rubric)  ·  통합 어드민 (/admin/*)
        │ REST /api/v1 (JSON)                 ▲ STOMP /ws → /topic/call/{callId}
        ▼                                     │
[WiseN 백엔드 wisen-api : Spring Boot 4.1 · Java 21 · 내장 Tomcat]
   account · call · knowledge · qa · coach · common · config
   engine(내장 검색·분류·요약·채점) · llm(sLLM 게이트웨이)
   integration ─ stt (SttStreamer · SttSimulator · RecordingController)
               └ ai  (AiEngines → RemoteAiEngine | LocalAiEngine, /engine-api 내장 계약)
        │ JPA · Flyway                        │ WebSocket (IF-06)        │ REST JSON            │ OpenAI 호환
        ▼                                     ▼                          ▼                      ▼
   [PostgreSQL]                         [WiseN STT 서버]          [WiseN AI 엔진 서버]       [vLLM sLLM]
   (PC 데모: H2 PostgreSQL 모드)        (없으면 내장 시뮬레이터)   TA·Assist·Summary·QA·KMS   (QA 채점 대체 경로)
                                                                  vLLM·BGE-M3·Qdrant·LangGraph
```

BMT 흐름: 녹취 파일을 받아 상담 지원 화면에 넣으면, 백엔드가 채널별 8kHz PCM 으로 바꿔 STT 서버에 실시간 속도로 보냅니다. 확정 전사가 오면 마스킹 후 화면에 보내고, 고객 발화마다 AI 엔진의 TA → 지식 추천 → 추천 답변을 차례로 불러 같은 분석 이벤트를 갱신합니다. 통화가 끝나면 요약과 AI QA 채점을 합니다.

운영 흐름(수주 후): Amazon Connect 통화 이벤트·음성이 STT 게이트웨이를 거쳐 같은 STT 계약으로 들어옵니다. 화면과 응용 API 는 BMT 와 같습니다. 모든 서버와 AI 모델은 AWS VPC 안에 두고 외부 SaaS LLM 을 호출하지 않습니다.

## 3. 기술 스택

| 영역 | 구현 | 비고 |
|---|---|---|
| 프런트 | React 19.2, TypeScript 5.8, Vite 6 | 빌드 결과를 백엔드 static 에 넣어 서버 하나로 배포 |
| 라우팅 · 서버 상태 · 화면 상태 | React Router 7, TanStack Query 5, Zustand 5 | 통화 세션은 Zustand(`lib/session.ts`), 조회 데이터는 Query 캐시 |
| 실시간 | @stomp/stompjs 7 (SockJS 없음) | `/ws`, `/topic/call/{callId}` |
| UI | 자체 디자인 토큰(Figma 시안), Pretendard 내장 | 차트는 SVG 직접 그림. 녹취 파형은 Web Audio + canvas |
| 백엔드 | Spring Boot 4.1.2, Java 21, Spring MVC, Spring WebSocket(STOMP·raw), Jackson 3 | 내장 Tomcat 실행. WAR 배포도 가능 |
| 데이터 | Spring Data JPA, Flyway, PostgreSQL 17 / H2 2.x | `ddl-auto: validate` |
| API 문서 | springdoc-openapi 3.2 | `/swagger-ui.html` (기본 정의: 명세서 `/openapi/wisen-app-api.yaml`·`/openapi/wisen-ai-engine-api.yaml`, 코드 기준: `/v3/api-docs/app`·`/v3/api-docs/engine`) |
| 파일 | Apache POI | KMS·상담유형 xlsx/csv 가져오기·내보내기 |
| 외부 호출 | java.net.http (HttpClient·WebSocket) | 엔진별 시간 제한, 3회 연속 실패 시 30초 차단기 |
| 운영 단계 추가 | Spring Security OAuth2(SSO), ElastiCache(Redis: 세션·STOMP 중계), S3(녹취·원문), CloudWatch | 아직 구현하지 않음. 응용 API 계약은 그대로 |

## 4. 화면 설계

화면 공통 디자인: 현대이지웰 사이트의 브랜드 컬러(청록 그린 #0A9882)를 기준으로 주색 #08806D(흰 글자 대비 확보), 진한 색 #066356, 보조·차트 색 #0196FF, 상단 바 #0B2A27 을 씁니다(theme.css 변수). 헤더의 WiseN 로고 옆에 현대이지웰 로고(public/brand/hyundaiezwel.png)를 흐리게 공동 표기하고, 1280px 보다 좁으면 숨깁니다.

### 4.1 라우트와 권한

| 영역 | 경로 | 화면 | 필요한 기능 키 |
|---|---|---|---|
| 응용 앱 | /dash | 역할별 대시보드 | 로그인 |
| | /console | 상담 지원 (실시간 통화 바 + 녹취 컨트롤, 3단 콘솔) | console |
| | /qa, /qa/:id | AI QA 결과 (내·팀·전체) | 로그인 (범위는 역할별) |
| | /coach | 코칭 현황 | coach |
| | /rubric | 평가기준 | rubric |
| 통합 어드민 | /admin/users, /admin/roles | 사용자, 역할별 권한 | users |
| | /admin/rubric | 평가기준 | rubric |
| | /admin/coaching | 코칭 과제 | coach |
| | /admin/kms, /admin/types, /admin/index, /admin/keywords | 상담지식, 상담유형, 검색·학습 설정, 키워드 관리 | km |
| | /admin/scenarios | 시연 시나리오 | km |
| | /admin/guide, /admin/sys, /admin/engines, /admin/masking, /admin/audit | 운영 가이드, 연동 현황·규격, 엔진 연동 설정, 개인정보 마스킹, 감사 로그 | sys (마스킹 조회·시험은 로그인) |

기능 키는 console, allqa, review, rubric, coach, km, sys, users 입니다. 로그인 응답(`GET /me`)의 features 로 메뉴와 버튼을 가리고, 서버가 API 마다 다시 검사합니다. 기본 역할 묶음은 상담사 console, 팀장 console·coach, QA 담당자 console·allqa·review·rubric·coach·km, 관리자 전체이며 통합 어드민에서 바꿉니다.

| 역할 | 응용 앱 메뉴 | 품질 관리 탭 | 통합 어드민 |
|---|---|---|---|
| 상담사 | 대시보드 · 상담 지원 · 품질 관리 | 내 QA 결과 (코칭은 로그인 시 데일리 코칭 팝업) | 없음 |
| 팀장 | 대시보드 · 상담 지원 · 품질 관리 | 팀 QA 결과 · 팀 코칭 | 코칭 관리 |
| QA 담당자 | 대시보드 · 품질 관리 | AI QA 결과 · 코칭 현황 · 평가기준 | 평가기준 · 코칭 · 지식 관리 · 시연 시나리오 |
| 관리자 | 전체 | 전체 | 전체 (사용자·권한, 시스템 포함) |

초기 진입 시 시연 계정 목록 로그인 창이 뜨고, 고른 계정의 역할로 메뉴와 대시보드가 바뀝니다. 헤더 계정 버튼으로 전환·로그아웃합니다. 운영은 발주사 SSO 로그인으로 바꿉니다. 상담사가 로그인하면 오늘의 코칭 창이 한 번 자동으로 뜨고, 헤더 [오늘의 코칭]에 확인 전이면 빨간 점이 붙습니다.

### 4.2 상담 지원

화면은 위에서 아래로 실시간 통화 바(녹취 파일·URL 컨트롤 포함), 3단 열입니다. BMT 에서 STT 인식률을 바로 확인하고 통화 중 실시간 결과를 순서대로 보도록, 1단은 STT 대화록(항상 보임, 아래에 발화 직접 입력·전사 붙여넣기 접힘), 2단은 탭 [Agent Assist · 추천 지식 | AI Summary | AI QA], 3단은 TA 분석 · 상담유형 분류와 KMS 검색/응답시간/처리 이력 탭입니다. AI Summary 와 AI QA 탭은 통화 중에는 "통화 종료 후", 종료 후 결과를 기다리는 동안 "요약 중"·"채점 중"(비활성)으로 보이고, LLM 요약·AutoQA 채점 결과가 실제로 도착해야 열립니다. 탭은 자동으로 바뀌지 않고, 결과가 오면 탭에 "완료" 표시와 강조가 붙어 상담사가 눌러 확인합니다(AutoQA 가 40초 안에 응답하지 않으면 규칙 채점 결과로 엶). 새 통화를 시작하면 Agent Assist 로 돌아갑니다. 열 경계는 끌어서 폭을 바꾸고(브라우저에 저장되어 새로고침·다시 열기·새 창에서도 유지) 더블클릭하면 기본값(1단 화면 폭의 30%(400~600px), 3단 23%(320~440px))으로 돌아갑니다.

| 기능 | 동작 | 화면 | API · 이벤트 |
|---|---|---|---|
| 실시간 통화 바 | 시나리오 선택, 재생·일시정지·통화 종료·초기화, 속도 1x/2x/4x/즉시(시나리오 대본 재생에만 적용, 녹취는 녹취 컨트롤의 배속), 파형, Call ID·인입·고객·마스킹 건수·STT 출처(1800px 이하 숨김), 녹취 컨트롤. 녹취를 열면 파형·통화 정보 자리를 녹취 컨트롤이 씀. 한 발화씩 진행은 화면 버튼 없이 API(:step)만 | Console.tsx (.wbar) | POST /calls, :play·:pause·:end (:step 은 API·시험용) |
| 카드 배치 | 모든 블록이 독립 카드(제목 줄 끌어 옮기기, 네 변·네 모서리를 끌어 크기 조절, 누른 카드가 위). 제목 줄 − 접기, ✕ 닫기(숨김. 7초 [되돌리기]는 닫기 전 자리·크기 그대로 복원, 오른쪽 클릭 메뉴에서 다시 열기). 상담 지원 본문(main)은 닫을 수 없음. 배치는 계정별 저장(user_pref) | Blocks.tsx · Console.tsx | GET·PUT /me/prefs |
| STT 대화록 (1단) | 고객·상담사 화자별 말풍선, 업무용어 밑줄(상담유형명·KMS 말머리·설정 용어, 부분 일치 제외, 최대 8개), 개인정보 마스킹(시나리오·녹취 STT·직접 입력 모두). 인식 중(partial)은 화자별 점선 말풍선으로 따로 두고 확정되면 바뀜. WiseN STT 처럼 partial 이 없는 엔진은 송출 음성의 채널 음량(−50 dBFS 이상 0.2초)으로 말하는 쪽에 점 세 개(…) 말풍선을 띄우고(partial v=true, 빈 글자), 확정 문장이 오거나 3초 조용하면 내림(partial_end). 아래 접힘 영역에 발화 직접 입력·전사 붙여넣기·연동 규격 | TranscriptView · InputCard | segment·partial(화자별), POST /utterance, /segments:import |
| 녹취 컨트롤 (실시간 통화 바 안) | 마이크 버튼(파일 열기)·화면 어디로든 끌어다 놓기·URL. 미니 파형(스테레오는 위아래 대칭, 상담사 채널은 회색), 재생 위치, 송출 시작·정지, 1~4배속, 소리 끄기. WAV 는 그대로, MP3·M4A 는 브라우저에서 16kHz WAV 로 변환. 배지: 송출 n/m초 → 확정 N건, 정지하면 "정지 n초 · 확정 N건"과 멈춘 지점의 파형. 재시작은 처음부터 새 통화 | components/Recording.tsx | POST /calls/{id}/recording(file 또는 url, speed), recording:stop, recording 이벤트 |
| 상담유형 분류 (3단) | 대·중·소분류 경로와 유형 코드. AI 후보 1·2순위(최대 2개)를 보여 주고, 상담사가 후보를 고르거나 전체 유형에서 찾아 직접 지정(확정). 확정하면 추천 지식·다음 할 일을 그 유형으로 다시 계산(원격 엔진은 /assist/recommend type_code)하고, 통화 종료 시 요약·CCAP 상담유형(by=agent)과 AI QA 의 유형도 그 값을 씀. [AI 자동으로]로 되돌림. AI 후보는 대화가 이어지는 동안 계속 갱신 | ClsBox (TA 카드) | analysis.classification(candidates·selected)·keywords, PUT /calls/{id}/classification |
| 감정·의도 | 고객 감정(불만·긍정·중립), 발화별 감정 흐름, 불만 N회 → 해소, 문의 의도 최대 3개 | 왼쪽 TA 카드 | analysis.ta |
| KMS 검색 · 응답시간 · 처리 이력 | 직접 검색(원격 엔진이면 엔진 /kms/search), 발화별 처리시간 막대와 목표선(STT 1.5초, 추천 3초, 요약 3초), 조작 기록 | 왼쪽 아래 탭 | GET /kms/search, snapshot.timings |
| 추천 지식 | 근거 문단 강조, 적합도, 중복·상충(제목 줄 배지), 원문, 적합/부적합, 상담에 활용, 같은 유형 다른 지식. AI 엔진 연결 시 출처·추천 답변·엔진 상태 배지. 발화마다 대화 전체로 다시 순위를 매기되, 상담사가 읽는 문서를 잃지 않게: 마우스를 올렸거나 원문을 펼친 동안은 목록을 멈추고 "새 추천 N건 · 보기" 알림만 띄움, 📌 고정·[상담에 활용] 문서는 맨 위 유지, 새로 들어온 문서 NEW, 순위에서 밀린 문서는 "이전 추천"(최대 5건) | RecList · RecCard | analysis.recommendations·engine, POST /feedback |
| 다음 할 일 | 지금 안내 문장(엔진이면 "추천 답변")과 단계별 처리 절차, 근거 KMS | 가운데 아래 | analysis.nextAction |
| AI Summary (2단 탭, 종료 후) | 통화 종료 시 문의·처리·결과 초안, 상담사 수정 후 확정, CCAP 저장 미리보기 | SummaryEditor · CcapDialog | summary_draft, PUT /summary, GET /ccap-preview |
| AI QA (2단 탭, 종료 후) | 통화 중에는 루브릭 항목 이행·진행 중·미이행 점검. 종료 후에는 이 통화를 상담사 팀의 평가기준(루브릭)으로 AutoQA 채점한 결과: 총점·등급·판정·신뢰도·채점 엔진(규칙 → AutoQA(LLM) 도착 시 갱신), 적용 기준 이름·버전·합격/검수 기준, 영역별 소계, 점수 바로 아래 "감점 요약"(감점 큰 순, 한 줄 사유, AI 총평, 누르면 해당 항목으로 이동), 항목별 점수 막대·이행/부분/미이행/감지·사유. 감점 항목을 펼치면 감점 사유(AutoQA reason)·근거 발화(없으면 "해당 발화 없음")·개선 제안(평가기준 모범 문구), 만점 항목은 평가 기준 문구와 근거 발화. "감점 항목만" 필터. 상세 보기는 품질 관리 화면 | QaNow | analysis.checks, qa_result(rubric·llm 포함) |

### 4.2.1 CCAP 연동 AI Assist 창 (/embed)

CCAP 상담 앱에서 SSO 로 여는 상담사용 축약 화면(별도 창)입니다. 고객사 보안정책상 iFrame 은 쓰지 않습니다(12/18 답변). 탭은 STT 대화록 / TA·지식추천(지식 검색 포함) / 유형·요약 세 개입니다.

| 항목 | 내용 |
|---|---|
| 주소 | `/embed?callId=…&sso=<1회용 티켓>&origin=https://ccap.ezwel.com&dock=window`. 티켓은 열자마자 `/auth/sso` 로 바꾸고 주소창에서 지움(창 머리에 "SSO · 이름"). 시연용 `user=` 도 받음. callId 가 없으면 시연 컨트롤을 보여 줌. `/embed/demo` 는 CCAP 모형 |
| CCAP 반영 | 유형·요약 탭 [CCAP에 반영] → `{type:'wisen:ccap-fill', callId, consultType, inquiry, action, result}`. CCAP 가 1.5초 안에 `{type:'wisen:ccap-fill:ack', ok}` 를 돌려주지 않으면 각 항목 옆 복사 아이콘을 안내 |
| 통화 전환 | CCAP → AI Assist 창 `{type:'wisen:call', callId}` (CTI 통화 연결 시 `WisenDock.call(id)`) |
| 창 열기 · 자석 | CCAP 페이지에 `/wisen-dock.js` 한 줄: `WisenDock.init({src, sso, ratio, min, max, onFill, onClose})`, `open()`(누른 순간 빈 창을 열어 팝업 차단을 피하고 SSO 티켓을 받은 뒤 이동), `call(id)`, `close()`. 창 폭 = 화면 폭 × 비율(기본 26%, 380~640px), CCAP 창 오른쪽에 붙어 창 이동·크기 변경을 따라감(`{type:'wisen:dock', rect}` 를 받아 새 창이 스스로 moveTo·resizeTo). CCAP 창 자체 크기는 브라우저가 막아 바꾸지 않음 |
| 통합어드민 | 머리줄 [AI Assist] 버튼: 새 창으로 열기(자석 · SSO) / CCAP 연동 모형. 상담 지원 화면에서 진행 중인 통화를 따라감 |
| 보안 | SSO 티켓 1회용·60초·HMAC 서명, 교환 시 감사 로그. 모든 화면 CSP `frame-ancestors 'self'`(iFrame 삽입 차단). 정책이 바뀔 때만 `WISEN_EMBED_FRAME_ANCESTORS` 로 허용 |

### 4.3 품질 관리

AI QA 결과는 현황 · 평가 대상 통화 · 통화 상세의 3단입니다. 평가 항목을 누르면 근거 발화가 강조되고 판정 사유와 모범 화법이 보입니다.

| 기능 | 동작 | API |
|---|---|---|
| 현황 | KPI 6개(평가 통화·평균·2차 검수 대기·이의제기·합격률·자동 확정 비율), 상담사·판정·기간 필터, 상담사별 결과, 항목별 이행률 | GET /qa/results?full=true |
| 통화 상세 | 상담유형 경로·코드·근거 KMS·루브릭 이름과 버전, 점수·등급·판정, AI 1차 판정과 신뢰도, 검수 사유 또는 자동 확정 | GET /qa/results/{id} |
| 2차 검수 · 이의제기 | 항목별 점수 조정·의견·확정, AI 판정으로 되돌리기(AI 원본 보존), 상담사 이의제기, QA 처리 완료 | /review, /review:undo, /appeal |
| 다른 루브릭으로 채점 | 저장하지 않고 다른 기준 점수·항목 차이 비교 | /alt-score |
| AI 재채점 | AI 엔진 /qa/score 또는 sLLM 으로 건별 재채점. 둘 다 없으면 안내 | /llm |
| 코칭 현황 | 상담사별 집중 항목·평균·코칭 확인 시각, 오른쪽에 그 상담사의 오늘의 코칭·다시 생성 | /coachings/acks |
| 코칭 과제 (통합 어드민) | 통화를 근거로 과제 등록·지정·확인·완료 | /coachings |
| 평가기준 | 루브릭 목록·복사·이름 변경·기본 지정·삭제, 적용 팀(팀마다 하나, 바꾸면 그 팀 재채점), 버전 이력·불러오기, 평가 표준(KSQI·KS-CQI·자체), 채점 엔진 상태, 판정 기준·등급 슬라이더, 항목 편집(영역·배점·평가 방식·범위·키워드·모범 화법·중대·사용), 배점 합 경고, CSV 내보내기, 시험 채점(시나리오·응대 변형 8종)과 평가 프롬프트, 변경 이력 | /rubrics/*, /rubrics/test, /rubrics/rescore |

평가 방식은 kw_all(모든 키워드 그룹), kw_any(하나 이상), kw_ban(금지어), order(순서, 예: 본인 확인 후 조회), kms(추천 지식과 의미 일치), cond(조건부), pii(개인정보 복창), ipcc(IPCC 연동 값)입니다. 판정은 총점이 검수 기준 미만, 중대 항목 감점, AI 신뢰도 하한 미만 중 하나라도 있으면 2차 검수, 아니면 자동 확정입니다.

### 4.4 대시보드

새 디자인 구성입니다. 상담사는 내 통화, 팀장은 내 팀, QA·관리자는 센터 전체 또는 팀을 고릅니다.

| 카드 | 내용 |
|---|---|
| KPI 6개 + 추세선 | 평가 통화, 평균 점수(팀 선택 시 센터 비교), 합격률, 검수·이의 대기, 불만 감정 통화 비율, 요약·채점 엔진 |
| 일자별 평균 점수 | 면적 선 + 건수 막대 + 합격선. 센터 보기에서 [팀별 비교]로 팀별 선과 팀×일자 표 |
| KSQI 이행률 | 항목별/차원별, 목표 85%. 팀 선택 시 센터 대비 ▲▼, 센터 보기에서 팀×차원 비교 표(센터보다 3%p 이상 낮으면 강조) |
| VOC 키워드 통계 | 고객 발화의 업무 키워드 상위 10개: 언급 통화 수·비율, 그중 불만 감정 비율, 오늘과 이전 기간 비율 차이(%p). 센터 보기에서 팀별 비교 |
| 상담유형 비중 | 도넛 + 상위 5개와 기타 |
| 상담사별 합격률 | 순위 표, 70% 미만 코칭 표시, 행을 누르면 그 상담사의 QA 결과 |

집계 원천은 `GET /qa/stats`(통화별 행: 상담사·팀·날짜·점수·합격·항목 점수·상담유형·키워드·불만 여부)이고 화면에서 묶습니다.

### 4.5 통합 어드민

| 화면 | 동작 | API |
|---|---|---|
| 상담지식(FAQ · 업무지식) | 목록·검색, 구분(FAQ·업무지식) 필터·편집, 수정/신규/중복/상충/미연결 필터, 편집·삭제·원본 되돌리기, xlsx·csv 가져오기 미리보기(신규·변경·동일)와 반영, 내보내기 | /kms, /import:preview, /import/{id}:apply, /kms:export |
| 상담유형 · 검색·학습 설정 | 유형별 지식 수, 키워드↔의미 가중치·추천 개수·최소 적합도, 검색 시험, 동의어 사전, 재색인, AI 엔진 사전 처리 | /consult-types, /search/*, /admin/kms-index |
| 키워드 관리 | 등록 업무용어·제외어 목록(검색·분류 필터)·편집·일괄 추가, 적용 중 전체(출처별)와 제외된 자동 후보, 대화록 표시 시험(밑줄·마스킹), STT 사전 내보내기(txt) | /keywords, /keywords:bulk, /keywords/effective, /keywords/stt-vocabulary |
| 개인정보 마스킹 | 규칙 목록(예시 → 결과, 시험 문장 적중 수), 편집·이 규칙 시험, 저장 규칙 전체 시험 | /admin/mask-rules, /admin/mask-rules/test |
| Agent Assist 추천 | 상담 스크립트(단계·적용 유형 코드·키워드·근거 지식·순서·사용), 다음 할 일(NBA) 룰(조건·구분·우선순위·근거 지식), 룰 미리보기(유형·고객 발화 → 결과), 추천 이력·통계 | /assist/scripts, /assist/nba-rules, /assist/preview, /assist/recommend-logs, /assist/recommend-stats |
| 시연 시나리오 | 목록, 녹취 전사 붙여넣기 → 상담사/고객 줄 미리보기 → 저장·수정·삭제 | /admin/scenarios |
| 사용자·권한 | 계정 추가·수정·비활성, 역할별 기능 권한 | /admin/users, /admin/roles |
| 운영 가이드 · 연동 현황 · 감사 로그 | 가이드 목차·오늘 점검 체크·내려받기, 구성 요소·인터페이스·엔진 상태, 변경 기록 | /system/*, /audit-logs |

## 5. 백엔드 설계

### 5.1 실행 단위

BMT 와 1차 구축은 Spring Boot 애플리케이션 하나(wisen-api)로 운영합니다. STT 송출(채널별 송출 스케줄러), AI 채점(별도 스레드 풀), 엔진 호출은 같은 프로세스 안에서 비동기로 돕니다. 동시 콜 100(PER-001)을 넘겨 증설할 때는 같은 코드에서 STT 송출·수신(stt-gateway)과 배치(재색인·일괄 재채점·보관기간 삭제)를 별도 실행 단위로 떼어 내고, 통화 세션 상태와 STOMP 중계를 Redis 로 옮깁니다.

### 5.2 패키지

| 패키지 | 책임 | 주요 클래스 |
|---|---|---|
| account | 계정, 역할별 기능 권한, 현재 사용자, AI Assist 창 SSO 티켓 | Accounts, AccountController, SsoController |
| call | 통화 세션(메모리), 시나리오 재생, 발화 적재·마스킹, 분석 파이프라인, 요약, 통화 종료 처리, 시연 시나리오 관리 | CallService, Summarizer, Scenarios, ScenarioController |
| knowledge | KMS·상담유형 CRUD, 가져오기 미리보기, 검색 설정·피드백 | KnowledgeService, ImportService |
| engine | 내장 하이브리드 검색(BM25 + 문자 n-gram 해시 벡터), 분류·키워드, 텍스트 유틸 | SearchEngine, Text |
| qa | 루브릭·버전·팀 적용, 규칙 채점, AI 채점 반영, 판정, 검수·이의, 통계 | QaScorer, QaService, Rubric |
| coach | 코칭 과제, 오늘의 코칭 확인 | CoachingService |
| llm | sLLM 게이트웨이 (시간 제한·차단기·system-as-user) | LlmGateway |
| integration.stt | 녹취 → STT WebSocket 송출, 내장 STT 시뮬레이터, push 수신 | SttStreamer, SttSimulator, WavAudio, RecordingController |
| integration.ai | AI 엔진 계약, 원격 호출·대체, 내장 엔진, /engine-api | AiApi, AiEngines, RemoteAiEngine, LocalAiEngine |
| integration | 엔진 설정(EngineProps), 화면에서 바꾸는 엔진 연동 설정(POC 서버·AutoQA), 차단기, 엔진 상태 API | Breaker, LinkSettings, EngineLinkController, EngineStatusController |
| assist | 스크립트·NBA 룰 추천, 추천 이력 기록·통계, 시연 시드 이력 | AssistService, AssistController |
| common · config | 오류 형식, 감사 로그, 시드·날짜 이동, STOMP, OpenAPI, SPA 라우팅 | ErrorHandler, Audit, Bootstrap, WebSocketConfig |

### 5.3 통화 중 처리 흐름

1. 발화가 들어옵니다. 출처는 시나리오 재생, 직접 입력, 전사 붙여넣기, STT 결과(녹취 송출 또는 push) 중 하나입니다.
2. 마스킹(전화·주민·외국인등록·운전면허·여권·카드·계좌·생년월일·사번. 이름은 대상 아님) 후 세션에 넣고 `segment` 이벤트를 보냅니다. STT 결과면 STT 확정 지연(sttMs)과 오디오 구간을 함께 기록합니다.
3. 내장 엔진이 바로 분석합니다: 상담유형 분류, 키워드·업무용어, 감정·의도, 하이브리드 검색 추천, 다음 할 일, 루브릭 실시간 점검. 결과를 `analysis` 이벤트로 먼저 보냅니다 (수 ms).
4. AI 엔진이 원격 모드면 고객 발화마다 TA(/ta/analyze) → 지식 추천(/assist/recommend) → 추천 답변(/assist/answer)을 차례로 부르고, 응답이 올 때마다 같은 `analysis` 이벤트를 덮어 보냅니다. 더 새 고객 발화가 오면 이전 발화의 남은 호출은 건너뜁니다. 실패하면 내장 결과를 유지하고 status=fallback 배지를 붙입니다.
5. 처리시간은 `timings` 에 쌓아 응답시간 탭에 보여 줍니다. 목표는 발화 확정에서 추천 표시까지 평균 3초(PER-004)입니다.

### 5.4 통화 종료 후 처리 흐름

1. 통화 종료(버튼, 대본 끝, 운영은 통화 종료 이벤트)가 오면 녹취 송출을 멈추고, 진행 중인 엔진 호출을 최대 3초 기다린 뒤 요약을 만듭니다. 원격 모드면 /summary/consult, 아니면 내장 규칙 요약입니다. 목표 5초(PER-004).
2. 규칙 채점을 즉시 하고 `qa_result` 를 보냅니다. call_record 에 전사·요약·채점을 저장합니다.
3. AI 채점을 비동기로 돌립니다: 원격 모드면 AI 엔진 /qa/score(개인정보·IPCC 항목 제외, 규칙 채점 결과 동봉), 실패하면 sLLM 직접 호출, 둘 다 없으면 생략. 받은 항목 점수를 배점 안으로 자르고, 총점·중대 항목·신뢰도로 자동 확정 또는 2차 검수를 판정해 `qa_result` 를 다시 보냅니다. 목표 30초.
4. 상담사가 요약을 고쳐 확정하면 CCAP 저장 데이터를 만듭니다(BMT 는 미리보기, 운영은 IF-20 전송과 재전송 대기열).

## 6. 실시간 스트리밍

음성은 서버끼리만 오가고, 화면에는 마스킹된 텍스트 이벤트만 STOMP 로 내려갑니다. 브라우저는 STT 나 엔진에 직접 붙지 않습니다.

| 구간 | 인터페이스 | 방식 | 지연 목표 |
|---|---|---|---|
| 녹취 파일 → 백엔드 (BMT) | REST | multipart 또는 URL, 100MB 이하 | — |
| 백엔드 ↔ STT 서버 | IF-06 | WebSocket, 방향별 세션, 200ms PCM 패킷 실시간 송출, 부분·최종 결과 수신 | STT 확정 1.5초 |
| Amazon Connect → STT (운영) | IF-01~02 | 통화 이벤트·화자별 음성 → STT 게이트웨이 → 같은 STT 계약 또는 push 수신 | — |
| 백엔드 → 상담 화면 | IF-10 | STOMP `/topic/call/{callId}`, 이벤트 봉투 {type, callId, seq, at, data} | 발화→전사 1초, 발화→추천 3초 |

STT 결과의 endPoint=false 는 partial(화면 자막만, 화자별, 마스킹 적용), endPoint=true 는 segment(확정 발화)로 보내고, 분류·추천·실시간 QA 와 STT 지연·신뢰도 기록은 확정 발화로만 돌립니다. 녹취 송출 상태는 recording 이벤트(streaming → done, done 에 stopped·position·finals)로 보냅니다.

이벤트 종류는 status, partial, segment, analysis, notice, recording, summary_draft, qa_result, call_ended 입니다 (필드와 예시는 API 명세서 3장). seq 는 통화 안에서 1씩 늘어 빠진 이벤트를 알아채고, 다시 연결하면 `GET /calls/{id}/snapshot` 으로 상태를 채웁니다. 다중 서버 운영에서는 STOMP 브로커를 Redis·RabbitMQ 중계로 바꿉니다.

장애 대응: STT 연결 실패·CALLSTART 실패·비정상 종료(close code 1001·1002·1011·1013)는 화면 알림(`notice`)으로 보이고 차단기에 기록됩니다. 3번 연속 실패하면 30초 동안 연결을 막습니다. 운영에서는 통화 후 녹취 재전사(IF-08)로 빈 구간을 메웁니다.

## 7. 엔진 연동

실제 엔진과 붙는 경계는 세 곳이고, 각 경계는 설정으로 실제 엔진과 내장 구현을 바꿉니다. 상세 규격은 [engine-integration.md](engine-integration.md) 와 API 명세서 4~6장입니다.

| 경계 | 방식 | 기준 문서 | 설정 | 내장 대체 |
|---|---|---|---|---|
| STT 실시간 스트리밍 (IF-06) | 백엔드가 WebSocket 클라이언트. CALLSTART → "PVO"+JSON 길이+JSON+PCM 패킷(8kHz 16-bit mono, 3,200바이트=200ms 고정, 마지막 0 채움) → TEXT(endPoint false/true) → CALLEND | STT 서버 WebSocket 가이드 v2.0.3 (변경 가능) | WISEN_STT_MODE=wisen, WISEN_STT_WS_URL, 샘플레이트·패킷 크기·상담사 채널 | 내장 STT 시뮬레이터 /stt-sim/stream: 같은 프로토콜, 음량으로 발화 구간을 나눠 시나리오 문장을 돌려줌 (음성 인식 없음) |
| AI 엔진 (TA·지식 추천·추천 답변·요약·QA 채점·KMS 검색·사전 처리) | REST JSON, snake_case, 오류 {"detail":{error_code, message, conversation_id}}, sLLM 실패는 200 + status=fallback | 현대이지웰 BMT Mock API 명세서 1차안 (경로·필드 동일). /qa/score 는 같은 형식의 WiseN 제안 | WISEN_AI_MODE=local·remote, WISEN_AI_BASE_URL, 엔드포인트별 시간 제한 | LocalAiEngine (같은 계약을 /engine-api 로 노출) |
| AI QA 채점 서버 (AutoQA) | POST /qa/score, GET /health (같은 AI 엔진 계약). 인증 없음(사내망), 30초 | AutoQA 채점 API 명세서 v1.0.0 (2026-12-17) | WISEN_AI_QA_BASE_URL (비우면 remote 모드의 WISEN_AI_BASE_URL), 차단기 ai-qa | 실패·fallback 이면 sLLM 직접 호출, 그다음 규칙 채점 |
| POC 연동 서버 (상담 분석 API v1) | WS /v1/stt(start→ready→PCM16 스테레오 100ms→final→end→done), POST /v1/classify, POST /v1/summarize. X-API-Key | 상담 분석 API 명세서 0.0.1 (2026-12-21) | 통합 어드민 > 시스템 > 엔진 연동 설정 (DB engine_link, 즉시 적용). 처음 값 WISEN_POC_BASE_URL·WISEN_POC_API_KEY | 기능별로 내장 엔진 대체, 차단기 poc-v1 |
| sLLM 직접 호출 | vLLM OpenAI 호환 Chat Completions, JSON 응답 | — | WISEN_LLM_BASE_URL, MODEL, TIMEOUT_MS, SYSTEM_AS_USER | 규칙 채점 유지 |

AI 엔진 서버 안의 sLLM(vLLM, Gemma 계열), 임베딩(BGE-M3), 벡터 검색(Qdrant), 오케스트레이션(LangGraph)은 엔진 쪽 구현이라 백엔드는 계약만 압니다. 그래서 지식 벡터는 엔진 서버에 두고, WiseN DB 에는 KMS 원본만 둡니다.

엔드포인트별 시간 제한은 TA 1.5초, 지식 추천 1.5초, 추천 답변 3초, 요약 5초, QA 채점 30초, KMS 검색 3초, 사전 처리 10초입니다. 원격 엔진이 연결 실패·시간 초과·5xx 면 내장 결과를 status=fallback 으로 쓰고, 3번 연속 실패하면 30초 동안 내장 엔진만 씁니다. 4xx 는 입력 문제라 대체하지 않고 화면에 알립니다.

지연 측정: STT 확정(결과 endTime 에 해당하는 패킷을 보낸 시각부터 결과 수신까지), 엔진 단계별 elapsed_ms, 발화 확정에서 출처·절차·추천 답변 표시까지, 통화 종료에서 요약까지, AI 채점 시간을 응답시간 탭과 `GET /api/v1/system/engines`(엔진별 상태·최근 지연·오류·시간 제한)에서 봅니다.

AI QA 채점(/qa/score) 요청은 conversation_id, 마스킹한 history, 루브릭 항목(id·영역·이름·배점·평가 방식·범위·키워드·모범 화법·중대), 상담 중 추천된 KMS 번호, 규칙 채점 결과이고, 응답은 항목별 score(0~배점, 판단 못 하면 null)·reason·evidence(history 순번)와 total·confidence·comment·status 입니다. 개인정보 노출과 IPCC 연동 항목은 보내지 않고 백엔드가 직접 판정하며, 총점과 판정은 백엔드 루브릭 기준으로 다시 계산합니다. 입력 검사는 형식(422 VALIDATION_ERROR) → 발화 유무(400 CONTENT_REQUIRED) → 길이 20,000자(400 CONTENT_TOO_LONG) → 평가 항목 유무(422) → KMS(404 KMS_NOT_FOUND) 순서이고, 내장 엔진도 같습니다. score 가 null 인 항목(status=partial)은 규칙 채점 점수를 그대로 두고, status=fallback 응답은 쓰지 않습니다. AutoQA 명세서와의 대조표는 engine-integration.md 4장에 있습니다.

## 8. API

응용 REST API 는 `/api/v1` 아래 118개(경로 94개)이고, 응답은 JSON, 오류는 {code, message, traceId} 입니다. 시연 인증은 X-User-Id 헤더, 운영은 SSO 액세스 토큰(Bearer)입니다. 엔드포인트별 권한, 요청·응답 예시는 API 명세서에 있고, 같은 내용이 OpenAPI 파일(docs/openapi/wisen-app-api.yaml)과 서버의 /swagger-ui.html(정의 ①·②) 에 있습니다. 명세서와 OpenAPI 파일은 `tools/apidoc/gen.py` 가 실행 중인 서버에 실제 요청을 보내 다시 만들고, 화면 정적 파일(/openapi/)로도 복사합니다.

| 분류 | 주요 API |
|---|---|
| 계정·권한 | GET /accounts, /me, /admin/users, /admin/roles, POST /auth/sso-ticket·/auth/sso(AI Assist 창 1회용 SSO) |
| 상담 지원 | POST /calls, :play·:pause·:step·:end, /utterance, /segments:import, /feedback, PUT /summary, GET /snapshot, /ccap-preview |
| STT 연동 | POST /calls/{id}/recording, recording:stop, /ingest/stt/{callId}/segments |
| Agent Assist 추천 | /assist/scripts, /assist/nba-rules, /assist/preview, /calls/{id}/recommend-events·recommend-logs, /assist/recommend-logs, /assist/recommend-stats |
| 지식 관리 | /kms(kind=faq·doc), /kms/search, /import:preview, /consult-types, /search/settings, /search/index:rebuild, /search/feedback |
| 품질 관리 | /qa/results, /qa/stats, /review, /appeal, /alt-score, /llm, /qa/weak-items |
| 평가기준 | /rubrics, /rubrics/{id}(/meta, /teams, /default, /versions), /rubrics/test, /rubrics/rescore |
| 코칭 | /coachings, :ack, :done, /coachings/acks |
| 시연 시나리오 | /admin/scenarios, /admin/scenarios/parse |
| 키워드·마스킹 | /keywords(:bulk, /effective, /stt-vocabulary), /admin/mask-rules(/test) |
| 시스템·엔진 | /system/status, /system/interfaces, /system/engines, /admin/engine-link(/test, /qa-test), /admin/kms-index, /audit-logs |

## 9. 데이터 모델

DB 는 PostgreSQL(RFP ECR-013)입니다. 스키마와 데모 데이터는 Flyway SQL 로 관리합니다. V1 은 테이블 15개와 인덱스, V2 는 계정 19명·역할별 권한·상담유형 135개·KMS 139건·시연 시나리오 12개(대본 108줄)·검색 설정, V3 은 채점된 평가 통화 308건(상담사 14명 × 최근 6영업일)과 KSQI 기본 평가기준, V4 는 엔진 연동 설정 engine_link, V5 는 Agent Assist 추천 범위(kms_doc.kind, 상담 스크립트 25건, NBA 룰 28건, 추천 이력), V6 은 키워드 관리(keyword)와 개인정보 마스킹 규칙(mask_rule), V7 은 BMT 원본 스냅숏(kms_baseline·consult_type_baseline, 전체 복구 기준)입니다. 지금은 테이블 23개·컬럼 187개이고, 컬럼별 정의는 [테이블 정의서](table-definitions.md)에 있습니다. Hibernate 는 엔티티와 스키마가 맞는지 검사만 하고(`ddl-auto: validate`), 스키마를 바꿀 때는 V8 부터 새 파일을 더합니다. 시드 평가 통화의 날짜는 서버가 뜰 때 최근 6영업일로 옮겨지고, 시연용 추천 이력은 서버가 뜰 때마다 다시 만듭니다.

| 영역 | 테이블 | 주요 컬럼 |
|---|---|---|
| 계정·권한 | app_user | id, name, team, role, active, sort_no, seed_habits·seed_rate(데모 통화 생성용) |
| | role_perm | role, features(쉼표 목록) |
| | audit_log | at, actor, target, message |
| 지식·검색 | consult_type | code(소분류 코드), large, middle, small |
| | kms_doc | n, title, answer, path, code, channel, conflict, source(원본·수정·신규), kind(faq·doc), original(가져온 원문 JSON), updated_at |
| | search_setting | alpha(키워드↔의미), topk, min_score, synonyms, terms(호환용, 새 업무용어는 keyword) |
| 키워드·마스킹 | keyword | id, word, kind(term 업무용어·stop 제외어), category, display(STT 표시형), stt, active, memo, updated_at·updated_by. (kind, word) 유일 |
| | mask_rule | id, name, pattern(정규식), replacement($1~$9), sample, sort_no, qa_pii(AI QA 판정 포함), active, memo, updated_at·updated_by |
| | recommend_feedback | kms_no, score(누적 피드백) |
| Agent Assist 추천 | assist_script | id, codes(유형 코드 접두어), stage(open·verify·empathy·guide·hold·close), title, body, keywords, kms_no, sort_no, active |
| | nba_rule | id, codes, cond(always·keyword·neg), keywords, action, category(확인·처리·안내·이관·후속), kms_no, priority, active |
| | recommend_log | call_id, agent_id, shown_at, call_date, kind(doc·faq·script·nba), ref, title, doc_no·doc_title·evidence, type_code, rnk, score, clicked·adopted·vote, seed. (call_id, kind, ref) 유일 |
| 시연 시나리오 | scenario, scenario_line, scenario_phrase | 시나리오 id·제목, 줄 순번·화자·문장, 표준 문구(phrase_key: greeting·verify·closing) |
| 통화·QA | call_record | id, agent_id, call_date·call_time, scenario_id, lines_json(전사), summary_json, qa_json(확정 채점), ai_qa_json(AI 원본), review_json(검수·이의), total, grade, status(auto·review·appeal·done), rubric_id·rubric_version, seed |
| | rubric_set | id, name, descr, teams(적용 팀), is_default, version, json(현재 기준), updated_at |
| | rubric_version | set_id, version, json(항목·판정 기준·등급), updated_by, memo, at |
| 코칭 | coaching | agent_id, coach_id, call_id, item_id, title, note, due, status, agent_comment, result, created_at·ack_at·done_at |
| | coach_ack | id, agent_id, ack_day, ack_at |
| 시스템 | engine_link | k, v, updated_at, updated_by. 키 poc.*(POC 연동 서버 주소·키·기능별 사용·시간 제한), qa.*(AutoQA 주소·사용·시간 제한) |

통화 중 세션(전사·분석·타이밍)은 서버 메모리에 두고, 통화가 끝나면 call_record 로 저장합니다. 전사·요약·채점을 JSON 열로 두어 BMT 기간에 화면 요구가 바뀌어도 스키마 변경 없이 대응합니다. 운영 단계에서는 CCAP 전송 대기열(ccap_outbox), 엔진 호출 로그, 통화 세그먼트 정규화 테이블을 V7 이후로 더하고, 개인정보 컬럼(전사 원문·고객 식별 정보)은 TDE 또는 컬럼 암호화 대상으로 둡니다.

## 10. 비기능 요구 대응

| 구분 | RFP 요구 | 설계 대응 |
|---|---|---|
| 동시 처리 | PER-001 동시 콜 100, 피크 2배 | wisen-api 최소 2대 + ALB. 증설 시 stt-gateway·배치 분리, 세션 상태와 STOMP 중계를 Redis 로 |
| 응답 시간 | PER-002 주요 조회 3초, Screen Pop 1초 | 통화 배정 이벤트를 STOMP 로 바로 보냄. 조회 인덱스(call_record 날짜·상담사) |
| STT 표시 | PER-003 평균 1초 | 확정 결과를 마스킹 후 즉시 전송, 분석은 뒤따름. STT 확정 지연을 실측 표시 |
| AI 처리 | PER-004 요약 5초(데모 목표 3초), 추천 3초 | 엔드포인트별 시간 제한과 내장 대체, 단계별 실측(응답시간 탭, /system/engines) |
| 무중단 증설 | PER-005 | 롤링 배포, STOMP 재연결 + 스냅샷 복구 |
| 이중화 | Multi-AZ | ALB 뒤 2개 AZ, RDS PostgreSQL Multi-AZ, sLLM GPU 2노드 이상 |
| 플랫폼 | ECR-013 Linux·Tomcat·PostgreSQL | Spring Boot 내장 Tomcat(또는 WAR), Amazon Linux, RDS PostgreSQL |
| 브라우저 | Chrome·Edge, 플러그인 없음 | React SPA, 웹 표준(Web Audio·WebSocket)만 사용 |
| 보안 | 전송·저장 암호화, MFA·세션·IP 제한, OWASP | TLS 1.2+, RDS 암호화 + 개인정보 컬럼 암호화, 화면·엔진에는 마스킹본만, SSO MFA, 역할별 권한 서버 검사, 비밀값은 환경 변수·Secrets Manager |
| 보관 기간 | DB·파일 자동 삭제 | 배치로 보관기간 지난 전사·로그·녹취 삭제 (운영 단계) |
| 외부 호출 | sLLM 구축형 | STT·AI 엔진·sLLM 모두 VPC 안, 외부 SaaS LLM 없음 |

## 11. 배포와 실행

| 환경 | 방법 | DB | 엔진 |
|---|---|---|---|
| PC 데모 | `cd backend && ./mvnw spring-boot:run` → http://localhost:8080. 화면 빌드가 static 에 들어 있어 Node 불필요 | H2 파일(PostgreSQL 모드, backend/data/) | 내장 엔진 + 내장 STT 시뮬레이터 |
| 화면 개발 | backend 실행 + `cd frontend && npm run dev` (5173, /api·/ws 프록시) | 같음 | 같음 |
| Docker Compose | `docker compose up -d --build` | PostgreSQL 17 (pgvector 이미지, 확장은 쓰지 않음) | 내장 또는 환경 변수로 원격 |
| BMT | wisen-api + PostgreSQL + STT 서버 + AI 엔진 서버(GPU) | PostgreSQL | WISEN_STT_MODE=wisen, WISEN_AI_MODE=remote |
| 운영 (AWS) | ALB + wisen-api 2대 이상(ECS/EKS 또는 EC2 Tomcat), RDS Multi-AZ, ElastiCache, S3, GitHub Actions 빌드·배포, 개발·검증·운영 계정 분리(ECR-014) | RDS PostgreSQL | 엔진 서버 VPC 내부 |

주요 환경 변수: DB_URL·DB_USER·DB_PASSWORD, WISEN_STT_MODE·WISEN_STT_WS_URL·WISEN_STT_SAMPLE_RATE·WISEN_STT_PAYLOAD_BYTES, WISEN_AI_MODE·WISEN_AI_BASE_URL·WISEN_AI_API_KEY·WISEN_AI_QA_BASE_URL(AutoQA 채점 서버), WISEN_LLM_BASE_URL·WISEN_LLM_MODEL·WISEN_LLM_API_KEY·WISEN_LLM_TIMEOUT_MS, WISEN_INGEST_TOKEN.

엔진 서버 없이 원격 경로를 시험하려면 WISEN_AI_MODE=remote, WISEN_AI_BASE_URL=http://localhost:8080/engine-api 로 띄웁니다. 가짜 STT 서버는 tools/mock-stt, API 명세서와 OpenAPI 예시 생성기는 tools/apidoc 에 있습니다.

## 12. 전환 단계와 BMT 대응

| 단계 | 범위 | 상태 |
|---|---|---|
| 0-1 골격 | 저장소, React 라우트·디자인, Spring Boot 패키지, Flyway 스키마, 시연 로그인 | 완료 |
| 0-2 지식·검색 | KMS·상담유형 적재, 가져오기 미리보기, 하이브리드 검색, 검색 시험, 동의어 | 완료 (내장). 엔진 서버 검색은 계약 연결 완료 |
| 0-3 상담 화면 | STOMP 실시간 이벤트, 시나리오 재생, 녹취 파일 STT 스트리밍, 분류·추천·다음 할 일·실시간 점검 | 완료 (내장 STT 시뮬레이터·가짜 STT 로 시험). 실제 STT 서버 연결 시험 남음 |
| 0-4 요약·QA | 요약, AI QA 채점(/qa/score·sLLM·규칙), 루브릭 관리, QA 결과·검수·이의, 대시보드, 처리시간 실측 | 완료 (내장 엔진). AI 엔진 서버 연결 시험 남음 |
| 1 콜 연동 (수주 후) | Amazon Connect 이벤트·음성·CCP·CTR·녹취(IF-01~05), 재전사(IF-08) | 예정 |
| 2 기간계 연동 (수주 후) | CCAP 상담이력 저장(IF-20), SSO·조직 동기화(IF-17·21) | 예정 |
| 3 운영 전환 (수주 후) | 이중화, 성능 시험(동시 콜 100·피크 2배), 보안 점검 | 예정 |

## 13. 남은 결정

- STT: 운영 주소·포트, 인증 방식, 서버 샘플레이트·payloadSize 확정값, 녹취 채널 배치(상담사 채널 번호), 사전 배포(IF-07)·재전사(IF-08) REST 규격.
- AI 엔진: 엔드포인트별 기본 모델과 시간 제한(GPU 사양 확정 후), 마스킹 전 원문이 필요한지(본인 확인 판단 등), /qa/score 제안안 확정(필드, 시간 제한, 엔진이 총점까지 낼지).
- 개인정보: 엔진 서버로 보내는 문장의 마스킹 범위.
- CCAP 상담이력 저장 방식(API 또는 DB 연계)과 전송 항목.
- BMT 일자와 녹취 제공 방식(파일 전달 또는 다운로드 URL).
