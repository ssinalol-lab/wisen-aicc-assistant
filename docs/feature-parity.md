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
| 실시간 통화 바 | 시나리오·재생·한 줄·종료·초기화·속도, 파형, Call ID·인입·고객·마스킹 | `Console.tsx` wbar | `POST /calls`, `:play` `:pause` `:step` `:end`, STOMP | ✓ 브라우저 |
| STT 한 줄 표시 + 펼치기 | 최신 발화 한 줄(tick), [STT 전사 열기 N줄]로 전체 대화록·입력 | wtick + wtxD(전사·발화 입력·붙여넣기·연동 규격) | segment 이벤트 | ✓ 브라우저 |
| 3단 구조 | 왼쪽 TA 분석·상담유형 분류 + KMS 검색/응답시간/처리이력, 가운데 Agent Assist·추천 지식 + 다음 할 일, 오른쪽 AI Summary + AI QA | 같은 3단, 경계 드래그 | analysis 이벤트 | ✓ 브라우저 |
| 감정 분석 | 고객 감정(불만·긍정·중립), 발화별 감정 흐름, 불만→해소, 문의 의도, Contact Lens 감정값 표시 | TA 카드 하단 `taR` | `analysis.ta` (CallService.ta, Contact Lens Sentiment 반영) | ✓ 브라우저 |
| KMS 검색 | 상담 중 직접 검색, 현재 유형 지식 | KmsSearch | `GET /kms/search`, `/kms?code=` | ✓ 브라우저 |
| 응답시간 | 분석마다 처리시간, 목표선, 평균 요약 | 막대 + 평균 요약(teleSum) | `timings` | ✓ 브라우저 |
| 처리 이력 | 시나리오 선택·재생·피드백 기록 | audit 패널 | 클라이언트 로그 | ✓ 브라우저 |
| 추천 지식 피드백·복사·원문 | 적합/부적합, 상담에 활용, 같은 유형 다른 지식 | RecCard | `POST /calls/{id}/feedback` | ✓ 브라우저 |
| AI Summary 확정·CCAP 미리보기 | 문의·처리·결과 편집 후 확정 | SummaryEditor, CcapDialog | `PUT /summary`, `GET /ccap-preview` | ✓ 브라우저 |
| AI QA 실시간 점검 | 통화 중 루브릭 항목 점검, 종료 후 채점·상세 보기 | QaNow | `analysis.checks`, `qa` | ✓ 브라우저 |
| 녹취 파일 끌어다 놓기·파형 | 브라우저에서 오디오 재생 | 미구현 (서버 STT 연동 지점으로 대체) | — | 남은 차이 |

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

| 기능 | 데모 동작 | React 구현 | 확인 |
|---|---|---|---|
| 역할별 대시보드 | 상담사·팀장·QA·관리자 화면이 다름 | MainDash · LeadDash · AdminDash | ✓ 브라우저 |
| 일자별 평균 점수 | 라인 차트 | 관리자·QA는 센터 전체 / 팀별 비교 / 팀 하나 vs 센터 + 일자별 표 (요청 반영) | ✓ 브라우저 |
| KSQI 이행률 | 차원별 막대 | 관리자·QA는 차원별/항목별 × 센터/팀 선택, 팀별 비교 표 (요청 반영) | ✓ 브라우저 |
| 시스템 상태·지식 품질·계정·변경 이력 | 관리자 카드 | `/system/status` components·kms | ✓ 브라우저 |

## 5. 지식 관리 · 시스템 (통합 어드민)

| 기능 | 데모 동작 | React 구현 | 확인 |
|---|---|---|---|
| KMS 목록·편집·필터·내보내기·가져오기 미리보기 | 수정/신규/중복/상충/미연결 필터, CSV·엑셀 가져오기 | `Knowledge.tsx`, ImportBox | 기존 구현 유지 |
| 상담유형·검색·학습 설정·사전 | 유형 통계, 슬라이더, 검색 시험, 동의어 | `Types.tsx`, `IndexSettings.tsx` | 기존 구현 유지 |
| 운영 가이드 | 목차, 오늘 점검 체크, .md 내려받기, 인쇄 | `Guide.tsx` (/admin/guide), 본문은 데모 GUIDE 그대로 | ✓ 브라우저 |
| 연동 현황·규격, 계정·권한, 감사 로그 | — | Sys · Users · Roles · Audit | 기존 구현 유지 |

## 남은 차이
- 녹취 오디오 파일 재생·파형 분석은 브라우저 데모 기능이라 옮기지 않았습니다. 운영은 WiseN STT 서버 세그먼트가 같은 자리에 들어옵니다.
- LLM 채점·LLM 코칭 생성은 sLLM(`WISEN_LLM_BASE_URL`) 연결 시 동작하고, 미연결이면 규칙 엔진으로 채점합니다.
- KMS 문서 첨부(pdf·hwp 원문 업로드)는 아직 없습니다.
