# HTML 데모 ↔ React·Spring Boot 기능 대조표

기준: BMT용 HTML 데모(「WiseN 상담 어시스턴트 BMT」)의 화면·기능. 원칙은 **원래 화면 구조와 동작을 그대로 두고, 새 디자인과 별도 통합 어드민 구조만 얹는 것**입니다.
확인 방법: `✓ 브라우저` 는 Playwright(Chrome)로 실제로 눌러 확인, `✓ API` 는 curl 로 서버 응답 확인.

## 1. 로그인 · 권한별 화면

| 기능 | 데모 동작 | React 구현 | API | 확인 |
|---|---|---|---|---|
| 초기 진입 로그인 | 처음 열면 시연 계정 목록 로그인 창 | `App.tsx` LoginDialog. 계정이 없으면 로그인 창, 헤더 계정 버튼으로 전환·로그아웃 | `GET /accounts`, `GET /me` (X-User-Id) | ✓ 브라우저 |
| 역할별 메뉴 | 상담사·팀장·QA·관리자마다 메뉴·탭 이름이 다름 (내/팀 QA 결과, 내/팀 코칭, 평가기준은 rubric 권한) | APP 메뉴 + 탭 라벨 역할별, 권한 없는 탭 숨김. 관리 기능은 별도 통합 어드민(/admin) | features | ✓ 브라우저 |
| 로그인 시 데일리 코칭 | 상담사 로그인하면 오늘의 코칭 창 자동 표시, 헤더 [오늘의 코칭] 점 | `CoachButton`(헤더) 확인 전이면 점, 로그인 후 한 번 자동 표시, [확인했습니다]·[다시 생성] | `GET/POST /coachings/acks` | ✓ 브라우저 |

## 2. 상담 지원

| 기능 | 데모 동작 | React 구현 | API | 확인 |
|---|---|---|---|---|
| 실시간 통화 바 | 시나리오·재생·한 줄·종료·초기화·속도, 파형, Call ID·인입·고객·마스킹 | `Console.tsx` wbar. 녹취 컨트롤을 같은 바에 합침(12/22), [한 줄] 버튼은 제거하고 `:step` API 만 남김, 속도는 대본 재생에만 적용 | `POST /calls`, `:play` `:pause` `:step` `:end`, STOMP | ✓ 브라우저 |
| STT 한 줄 표시 + 펼치기 | 최신 발화 한 줄(tick), [STT 전사 열기 N줄]로 전체 대화록·입력 | 1단 STT 대화록(항상 보임)으로 바꿈. 한 줄 표시 줄(wtick)은 12/22 통화 바 통합 때 없앰 | segment 이벤트 | ✓ 브라우저 |
| 3단 구조 | 왼쪽 TA 분석·상담유형 분류 + KMS 검색/응답시간/처리이력, 가운데 Agent Assist·추천 지식 + 다음 할 일, 오른쪽 AI Summary + AI QA | 같은 3단, 경계 드래그 | analysis 이벤트 | ✓ 브라우저 |
| 감정 분석 | 고객 감정(불만·긍정·중립), 발화별 감정 흐름, 불만→해소, 문의 의도, Contact Lens 감정값 표시 | TA 카드 하단 `taR` | `analysis.ta` (CallService.ta, Contact Lens Sentiment 반영) | ✓ 브라우저 |
| KMS 검색 | 상담 중 직접 검색, 현재 유형 지식 | KmsSearch | `GET /kms/search`, `/kms?code=` | ✓ 브라우저 |
| 응답시간 | 분석마다 처리시간, 목표선, 평균 요약 | 막대 + 평균 요약(teleSum) | `timings` | ✓ 브라우저 |
| 처리 이력 | 시나리오 선택·재생·피드백 기록 | audit 패널 | 클라이언트 로그 | ✓ 브라우저 |
| 추천 지식 피드백·복사·원문 | 적합/부적합, 상담에 활용, 같은 유형 다른 지식 | RecCard | `POST /calls/{id}/feedback` | ✓ 브라우저 |
| AI Summary 확정·CCAP 미리보기 | 문의·처리·결과 편집 후 확정 | SummaryEditor, CcapDialog | `PUT /summary`, `GET /ccap-preview` | ✓ 브라우저 |
| AI QA 실시간 점검 | 통화 중 루브릭 항목 점검, 종료 후 채점·상세 보기 | QaNow | `analysis.checks`, `qa` | ✓ 브라우저 |
| 녹취 파일 넣기·파형 | 브라우저에서 오디오 재생 | `components/Recording.tsx`: 실시간 통화 바 안에 [파일 열기]·끌어다 놓기·URL, 채널별 파형(상담사·고객), 재생 위치, STT 송출 시작·정지, 1~4배속, 소리 끄기. WAV 는 그대로, MP3·M4A 는 브라우저에서 16kHz WAV 로 바꿔 `POST /calls/{id}/recording` | ✓ 브라우저 |
| 상담유형 후보·선택 (신규) | 데모는 AI 1·2순위 표시만 | ClsBox: 후보 1·2순위, 줄 클릭·전체 유형 검색으로 확정, 종료 후 변경도 반영, 엔진 후보 1개면 "보조" 2순위 | `PUT /calls/{id}/classification`, `analysis.classification` | ✓ 브라우저 |
| 열 폭 조절 | 경계 드래그 | Splitter: 화면 대비 비율로 저장, 창 크기와 함께 같은 비율로 변함 | localStorage `wisen-console-col-*` | ✓ 1200·1366·1440·1920 |
| CCAP 연동 AI Assist (신규, 별도 창 + SSO) | 없음 | `/embed` 3탭, CCAP 반영 postMessage(window.opener) + 복사 아이콘, `/wisen-dock.js` 새 창 자석, SSO 티켓, 어드민 [AI Assist] 버튼. 고객사 12/18 답변(iFrame 불가)으로 iFrame 대신 별도 창 | postMessage `wisen:*`, /auth/sso-ticket·/auth/sso | ✓ 브라우저 (/embed/demo) |

## 3. 품질 관리

| 기능 | 데모 동작 | React 구현 | API | 확인 |
|---|---|---|---|---|
| AI QA 결과 3단 | 현황(KPI·필터·상담사별·항목별 이행률) / 평가 대상 통화 / 통화 상세 + 코칭 미리보기 | `QaResults.tsx` | `GET /qa/results?full`, `/qa/results/{id}` | ✓ 브라우저 |
| 항목 누르면 근거·사유 | 항목 클릭 → 근거 발화 강조, ◀ 표시, 판정 사유·모범 화법 | qit.on + tx2 .hit + 모범 화법 박스 | items[].ev/why/tip | ✓ 브라우저 |
| 2차 검수·이의제기 | 항목별 점수 조정·의견, 검수 확정, AI 판정으로 되돌리기, 본인 통화 이의제기, 이의 처리 완료 | rvF, 이의 박스 | `/review`, `/review:undo`, `/appeal` | ✓ API·브라우저 |
| 다른 루브릭으로 채점 | 저장하지 않는 비교 채점 | alt 선택 | `/alt-score` | ✓ API |
| LLM 채점(건별·일괄) | sLLM 가능 시 버튼 | 건별 버튼, sLLM 미연결 시 안내 | `/llm` | sLLM 연결 시 |
| 코칭 현황 | 상담사별 집중 항목·평균·확인 시각, 오른쪽 오늘의 코칭·다시 생성. 팀장(팀 코칭)·QA·관리자만 | `CoachStatus.tsx` (/coach, 권한 coach) | `/coachings/acks`, qa rows | ✓ 브라우저 |
| 평가기준(루브릭) | 루브릭 목록·새로 만들기·이름 변경·기본 지정·삭제, 적용 팀 체크, 버전 이력·불러오기, 평가 표준 설명, 채점 엔진, 판정 기준·등급 슬라이더, 항목 표·편집 창(방식별 안내), 항목 추가·기본값 복원·CSV 내보내기, 시험 채점(시나리오·응대 변형), 평가 프롬프트, 변경 이력 | `admin/Rubric.tsx` (품질 관리 탭과 어드민 양쪽) | `/rubrics*`, `/rubrics/test`, `/audit-logs?target=rubric` | ✓ 브라우저 (생성·팀 지정·항목 수정·버전 불러오기·삭제·프롬프트) |
| 코칭 과제 | (React 추가 기능) 팀장·QA가 과제 등록·지정·완료 처리. 통합 어드민에만 두고 상담사 화면에는 메뉴 없음 (상담사는 로그인 시 데일리 코칭 팝업과 내 QA 결과만) | `Coaching.tsx` (/admin/coaching, 권한 coach) | `/coachings` | ✓ 브라우저 |

## 4. 대시보드

대시보드는 데모 HTML 구성이 아니라 PR #1의 새 디자인 구성으로 되돌렸습니다 (사용자 요청: "대시보드는 바꾸었던 화면이 더 보기 좋았어"). 그 위에 관리자·QA용 팀별 기능만 더했습니다.

| 기능 | 동작 | React 구현 | 확인 |
|---|---|---|---|
| 보기 범위 | 상담사는 내 통화, 팀장은 내 팀, QA·관리자는 [센터 전체 / 팀] 선택 | `Dashboard.tsx` 머리 영역 | ✓ 브라우저 |
| KPI 6개 + 추세선 | 평가 통화, 평균 점수(팀 선택 시 센터 값 비교), 합격률, 검수·이의 대기, 불만 감정 통화 비율, 요약·채점 엔진 | `kpi6`, `Spark` | ✓ 브라우저 |
| 일자별 평균 점수 | 면적 선 + 건수 막대 + 합격선. 센터 보기에서 [팀별 비교]를 누르면 팀마다 선과 일자별 표 | `DayCard` (`DayChart` / `LineChart`) | ✓ 브라우저 |
| KSQI 이행률 | 항목별/차원별, 목표 85%. 팀 선택 시 센터 대비 ▲▼, 센터 보기에서 [팀별 비교] 표 | `KsqiCard` | ✓ 브라우저 |
| VOC 키워드 통계 (신규) | 고객 발화의 업무 키워드 상위 10개: 언급 통화 수·비율, 그중 불만 감정 비율, 오늘 비율과 이전 기간 비율 차이(%p). 센터 보기에서 [팀별 비교] 표 | `VocCard`, 백엔드 `/qa/stats` 행에 `type`·`kw`·`neg` 추가 (TA 엔진 `terms` + 감정 규칙) | ✓ 브라우저 |
| 상담유형 비중 | 도넛 + 상위 5개 유형과 기타 | `Donut` | ✓ 브라우저 |
| 상담사별 합격률 | 순위 표, 70% 미만은 코칭 표시, 행을 누르면 그 상담사의 QA 결과 | 순위 표 | ✓ 브라우저 |

VOC 키워드 통계는 데모 HTML과 PR #1 코드 어디에도 없었습니다 (Figma 시안에만 있던 것으로 보임). 이번에 새로 만들었습니다.

## 5. 지식 관리 · 시스템 (통합 어드민)

| 기능 | 데모 동작 | React 구현 | 확인 |
|---|---|---|---|
| KMS 목록·편집·필터·내보내기·가져오기 미리보기 | 수정/신규/중복/상충/미연결 필터, CSV·엑셀 가져오기 | `Knowledge.tsx`, ImportBox | 기존 구현 유지 |
| 상담유형·검색·학습 설정·사전 | 유형 통계, 슬라이더, 검색 시험, 동의어 | `Types.tsx`, `IndexSettings.tsx` | 기존 구현 유지 |
| 키워드 관리 (12/22 신규) | 업무용어·제외어 등록, 적용 중 전체(출처별), 대화록 표시 시험, STT 커스텀 어휘 내보내기 | `admin/Keywords.tsx`, `dict/KeywordService` | DB `keyword` |
| 개인정보 마스킹 (12/22 신규) | 정규식 규칙 등록·시험, 고객사 Q23 대상 기본 포함, AI QA 개인정보 판정 연동 | `admin/MaskRules.tsx`, `dict/MaskService`, `engine/Text` | DB `mask_rule` |
| 시연 시나리오 관리 (신규) | 데모는 대본이 코드에 고정 | `admin/Scenarios.tsx` (/admin/scenarios): 목록, 녹취 전사 붙여넣기 → 상담사/고객 줄 미리보기 → 저장·수정·삭제. DB `scenario`·`scenario_line` | ✓ 브라우저·API |
| 운영 가이드 | 목차, 오늘 점검 체크, .md 내려받기, 인쇄 | `Guide.tsx` (/admin/guide), 본문은 데모 GUIDE 그대로 | ✓ 브라우저 |
| 연동 현황·규격, 계정·권한, 감사 로그 | — | Sys · Users · Roles · Audit | 기존 구현 유지 |

## 남은 차이
- 녹취 파일은 브라우저에서 재생·파형만 보여 주고, 전사는 서버가 STT WebSocket 으로 보내 받습니다. STT 서버가 없으면 내장 STT 시뮬레이터가 같은 프로토콜로 받아, 음성 구간마다 선택한 시나리오 대본 문장을 돌려줍니다 (음성 인식은 하지 않음).
- LLM 채점·LLM 코칭 생성은 sLLM(`WISEN_LLM_BASE_URL`) 연결 시 동작하고, 미연결이면 규칙 엔진으로 채점합니다.
- KMS 문서 첨부(pdf·hwp 원문 업로드)는 아직 없습니다.
