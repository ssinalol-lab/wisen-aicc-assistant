# 테이블 정의서

`tools/dbdoc/gen.py` 가 Flyway DDL(`backend/src/main/resources/db/migration/V*.sql`)에서 만든 문서입니다. 스키마를 바꾸면 다시 돌립니다. 테이블 개요·시드·연결은 [database.md](database.md)에 있습니다.

테이블 23개 · 컬럼 187개 · 인덱스 11개 (V1~V7). 형식은 PostgreSQL 16 기준이고, PC 데모는 같은 SQL 을 H2(PostgreSQL 모드)로 돌립니다.

## 목록

| 영역 | 테이블 | 설명 | 컬럼 수 | 추가 |
|---|---|---|---|---|
| 계정·권한 | `app_user` | 사용자(상담사·팀장·QA·관리자) | 10 | V1 |
| 계정·권한 | `role_perm` | 역할별 기능 권한 | 2 | V1 |
| 계정·권한 | `audit_log` | 감사 로그(설정·권한·평가기준 변경 등) | 5 | V1 |
| 지식·검색 | `consult_type` | 상담유형 대 > 중 > 소 | 5 | V1 |
| 지식·검색 | `kms_doc` | KMS 상담지식(FAQ·업무지식) | 11 | V1 |
| 지식·검색 | `search_setting` | 하이브리드 검색 설정(1행) | 6 | V1 |
| 지식·검색 | `recommend_feedback` | 추천 지식 피드백 누적 점수 | 2 | V1 |
| 지식·검색 | `kms_baseline` | BMT 원본 KMS 스냅숏(V7, 139건). 전체 복구 기준 | 11 | V7 |
| 지식·검색 | `consult_type_baseline` | BMT 원본 상담유형 스냅숏(V7, 135개). 전체 복구 기준 | 5 | V7 |
| 키워드·마스킹 | `keyword` | 키워드 관리(업무용어·제외어) | 10 | V6 |
| 키워드·마스킹 | `mask_rule` | 개인정보 마스킹 규칙 | 11 | V6 |
| Agent Assist 추천 | `assist_script` | 등록 상담 스크립트 | 11 | V5 |
| Agent Assist 추천 | `nba_rule` | 다음 할 일(NBA) 룰 | 11 | V5 |
| Agent Assist 추천 | `recommend_log` | 추천 이력(건별 추천·근거·클릭·채택) | 20 | V5 |
| 시연 시나리오 | `scenario` | 시연 시나리오 | 3 | V1 |
| 시연 시나리오 | `scenario_line` | 시연 시나리오 대본 줄 | 5 | V1 |
| 시연 시나리오 | `scenario_phrase` | 시연 표준 문구 | 2 | V1 |
| 통화·QA | `call_record` | 통화 기록(전사·요약·AI 채점·확정 채점·검수·이의) | 19 | V1 |
| 통화·QA | `rubric_set` | 평가기준(루브릭) 세트, 팀별 적용 | 8 | V1 |
| 통화·QA | `rubric_version` | 평가기준 버전 이력 | 7 | V1 |
| 코칭 | `coaching` | 코칭 과제 | 14 | V1 |
| 코칭 | `coach_ack` | 오늘의 코칭 확인 기록 | 5 | V1 |
| 시스템 | `engine_link` | 엔진 연동 설정(키·값) | 4 | V4 |

## 계정·권한

### app_user · 사용자(상담사·팀장·QA·관리자)

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | varchar(20) | PK | Y |  | 사번 (운영: SSO IF-21 사용자와 맞춤) |
| `name` | varchar(40) |  |  |  | 이름 |
| `team` | varchar(40) |  |  |  | 소속 팀 |
| `role` | varchar(10) |  |  |  | agent · lead · qa · admin |
| `active` | boolean |  | Y | true | 사용 여부 |
| `seed_habits` | varchar(100) |  |  |  | 시드 통화 생성용 취약 습관 코드 (쉼표 구분) |
| `seed_rate` | double precision |  |  |  | 그 습관이 나올 확률 |
| `sort_no` | integer |  |  |  | 목록 정렬 순번 |
| `created_at` | timestamp(6) with time zone |  |  |  | 등록 시각 |
| `updated_at` | timestamp(6) with time zone |  |  |  | 수정 시각 |

### role_perm · 역할별 기능 권한

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `role` | varchar(10) | PK | Y |  | 역할 (agent · lead · qa · admin) |
| `features` | varchar(300) |  |  |  | console,allqa,review,rubric,coach,km,sys,users |

### audit_log · 감사 로그(설정·권한·평가기준 변경 등)

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint identity | PK | Y |  | 일련번호 |
| `at` | timestamp(6) with time zone |  |  |  | 발생 시각 |
| `actor` | varchar(20) |  |  |  | 수행자 사번 |
| `target` | varchar(30) |  |  |  | 대상(메뉴·항목) |
| `message` | varchar(2000) |  |  |  | 내용 |

인덱스: `ix_audit_log_at` (at)

## 지식·검색

### consult_type · 상담유형 대 > 중 > 소

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `code` | varchar(20) | PK | Y |  | 상담유형 코드 (예: CT2000201) |
| `large` | varchar(100) |  |  |  | 대분류 |
| `middle` | varchar(100) |  |  |  | 중분류 |
| `small` | varchar(100) |  |  |  | 소분류 |
| `source` | varchar(10) |  |  |  | 원본 · 신규 · 수정 |

### kms_doc · KMS 상담지식(FAQ·업무지식)

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `n` | integer | PK | Y |  | 지식 번호 |
| `title` | varchar(1000) |  |  |  | 제목([말머리] 포함) |
| `answer` | varchar(1000000) |  |  |  | 답변·본문 |
| `path` | varchar(500) |  |  |  | 분류 경로 |
| `code` | varchar(20) |  |  |  | consult_type.code |
| `channel` | varchar(50) |  |  |  | 적용 채널 |
| `conflict` | varchar(1000) |  |  |  | 상충·중복 지식 메모 |
| `source` | varchar(10) |  |  |  | 원본 · 신규 · 수정 |
| `original` | varchar(1000000) |  |  |  | 가져온 원문 (JSON) |
| `updated_at` | timestamp(6) with time zone |  |  |  | 수정 시각 |
| `kind` | varchar(10) |  | Y | 'doc' | faq: 질문·답변 쌍 · doc: KMS·매뉴얼·공지 문서형 지식 (V5 추가) |

### search_setting · 하이브리드 검색 설정(1행)

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | integer | PK | Y |  | 항상 1 |
| `alpha` | double precision |  | Y |  | 벡터 가중치(0~1, 나머지는 키워드) |
| `min_score` | double precision |  | Y |  | 추천 최소 점수 |
| `topk` | integer |  | Y |  | 추천 개수 |
| `synonyms` | varchar(100000) |  |  |  | 동의어 사전(줄 단위) |
| `terms` | varchar(100000) |  |  |  | 업무용어(호환용. 새 업무용어는 keyword 테이블) |

### recommend_feedback · 추천 지식 피드백 누적 점수

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `kms_no` | integer | PK | Y |  | 지식 번호 (kms_doc.n) |
| `score` | integer |  | Y |  | 적합 +1 · 부적합 -1 누적 |

### kms_baseline · BMT 원본 KMS 스냅숏(V7, 139건). 전체 복구 기준

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `n` | integer | PK | Y |  | 지식 번호 |
| `title` | varchar(1000) |  |  |  | 제목([말머리] 포함) |
| `answer` | varchar(1000000) |  |  |  | 답변·본문 |
| `path` | varchar(500) |  |  |  | 분류 경로 |
| `code` | varchar(20) |  |  |  |  |
| `channel` | varchar(50) |  |  |  | 적용 채널 |
| `conflict` | varchar(1000) |  |  |  | 상충·중복 지식 메모 |
| `source` | varchar(10) |  |  |  | 원본 · 신규 · 수정 |
| `original` | varchar(1000000) |  |  |  |  |
| `kind` | varchar(10) |  | Y | 'doc' |  |
| `captured_at` | timestamp(6) with time zone |  |  |  | 스냅숏 시각(V7 적용 시) |

### consult_type_baseline · BMT 원본 상담유형 스냅숏(V7, 135개). 전체 복구 기준

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `code` | varchar(20) | PK | Y |  | 상담유형 코드 (예: CT2000201) |
| `large` | varchar(100) |  |  |  | 대분류 |
| `middle` | varchar(100) |  |  |  | 중분류 |
| `small` | varchar(100) |  |  |  | 소분류 |
| `source` | varchar(10) |  |  |  |  |

## 키워드·마스킹

### keyword · 키워드 관리(업무용어·제외어)

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | integer | PK | Y |  | 키워드 번호 (업무용어 1~, 제외어 101~ 시드) |
| `word` | varchar(60) |  | Y |  | 키워드 (업무용어·제외어, 60자 이내) |
| `kind` | varchar(10) |  | Y |  | term 업무용어 · stop 제외어 |
| `category` | varchar(20) |  |  |  | 분류 (상품·주문, 결제·포인트, 배송, 회원·로그인, 기본 등) |
| `display` | varchar(60) |  |  |  | STT 사전 표기(DisplayAs). 비우면 word |
| `stt` | boolean |  | Y | true | STT 커스텀 어휘 파일로 내보냄 (term 만) |
| `active` | boolean |  | Y | true | 사용 여부 |
| `memo` | varchar(200) |  |  |  | 메모 |
| `updated_at` | timestamp(6) with time zone |  |  |  | 수정 시각 |
| `updated_by` | varchar(20) |  |  |  | 수정자 사번 |

인덱스: `ux_keyword` (kind,word, 유일)

### mask_rule · 개인정보 마스킹 규칙

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | integer | PK | Y |  | 규칙 번호 |
| `name` | varchar(40) |  | Y |  | 규칙 이름 (예: 주민등록번호) |
| `pattern` | varchar(500) |  | Y |  | 정규식 (Java·JS 공통 문법) |
| `replacement` | varchar(100) |  | Y |  | 마스킹 형식 ($1~$9 = 괄호 그룹, 나머지 문자는 그대로) |
| `sample` | varchar(200) |  |  |  | 예시 문장. 저장할 때 이 예시가 실제로 마스킹되는지 검사 |
| `sort_no` | integer |  | Y | 0 | 작을수록 먼저 |
| `qa_pii` | boolean |  | Y | true | AI QA '개인정보 노출' 항목 판정에 씀 |
| `active` | boolean |  | Y | true | 사용 여부 |
| `memo` | varchar(300) |  |  |  | 메모 (근거·주의) |
| `updated_at` | timestamp(6) with time zone |  |  |  | 수정 시각 |
| `updated_by` | varchar(20) |  |  |  | 수정자 사번 |

## Agent Assist 추천

### assist_script · 등록 상담 스크립트

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | integer | PK | Y |  | 스크립트 번호 |
| `codes` | varchar(200) |  |  |  | 적용 상담유형 코드 접두어 (쉼표 구분, 비우면 모든 유형) |
| `stage` | varchar(10) |  | Y |  | open 첫인사 · verify 본인확인 · empathy 공감 · guide 안내 · hold 대기 · close 마무리 |
| `title` | varchar(100) |  | Y |  | 제목 |
| `body` | varchar(1000) |  | Y |  | {상담사} 는 상담사 이름으로 바뀐다 |
| `keywords` | varchar(300) |  |  |  | 고객 발화에 이 말이 나오면 우선 (\| 구분) |
| `kms_no` | integer |  |  |  | 근거 지식 (kms_doc.n) |
| `sort_no` | integer |  | Y | 0 | 같은 단계 안 정렬 순번 |
| `active` | boolean |  | Y | true | 사용 여부 |
| `updated_at` | timestamp(6) with time zone |  |  |  | 수정 시각 |
| `updated_by` | varchar(20) |  |  |  | 수정자 사번 |

### nba_rule · 다음 할 일(NBA) 룰

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | integer | PK | Y |  | 룰 번호 |
| `codes` | varchar(200) |  |  |  | 적용 상담유형 코드 접두어 (쉼표 구분, 비우면 모든 유형) |
| `cond` | varchar(10) |  | Y |  | always 유형이 맞으면 · keyword 고객 발화에 키워드 · neg 고객 부정 감정 |
| `keywords` | varchar(300) |  |  |  | cond=keyword 일 때 (\| 구분) |
| `action` | varchar(300) |  | Y |  | 상담사가 다음에 처리할 일 |
| `category` | varchar(10) |  | Y |  | 확인 · 처리 · 안내 · 이관 · 후속 |
| `kms_no` | integer |  |  |  | 근거 지식 (kms_doc.n) |
| `priority` | integer |  | Y | 50 | 작을수록 먼저 |
| `active` | boolean |  | Y | true | 사용 여부 |
| `updated_at` | timestamp(6) with time zone |  |  |  | 수정 시각 |
| `updated_by` | varchar(20) |  |  |  | 수정자 사번 |

### recommend_log · 추천 이력(건별 추천·근거·클릭·채택)

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint identity | PK | Y |  | 일련번호 |
| `call_id` | varchar(40) |  | Y |  | 통화 ID (call_record.id) |
| `agent_id` | varchar(20) |  |  |  | 상담사 사번 |
| `shown_at` | timestamp(6) with time zone |  |  |  | 처음 추천된 시각 |
| `call_date` | varchar(10) |  |  |  | 통계용 날짜 (Asia/Seoul) |
| `kind` | varchar(10) |  | Y |  | doc 업무지식 · faq · script 스크립트 · nba 다음 할 일 |
| `ref` | varchar(20) |  | Y |  | kms_doc.n · assist_script.id · nba_rule.id |
| `title` | varchar(300) |  |  |  | 추천 항목 제목 |
| `doc_no` | integer |  |  |  | 근거 문서 (kms_doc.n) |
| `doc_title` | varchar(300) |  |  |  | 근거 문서 제목 |
| `evidence` | varchar(1000) |  |  |  | 근거 단락 (검색 단계의 청크) |
| `type_code` | varchar(20) |  |  |  | 추천 당시 상담유형 |
| `rnk` | integer |  |  |  | 처음 추천된 순위 (1부터) |
| `score` | integer |  |  |  | 적합도(0~100) |
| `clicked` | boolean |  | Y | false | 원문 보기 · 근거 문서 열기 |
| `adopted` | boolean |  | Y | false | 상담에 활용 · 복사 · 처리 완료 |
| `vote` | integer |  | Y | 0 | 적합 +1 · 부적합 -1 |
| `clicked_at` | timestamp(6) with time zone |  |  |  | 처음 연 시각 |
| `adopted_at` | timestamp(6) with time zone |  |  |  | 채택 시각 |
| `seed` | boolean |  | Y | false | 시연용으로 시드 통화에서 만든 이력 |

인덱스: `ux_recommend_log` (call_id,kind,ref, 유일), `ix_recommend_log_date` (call_date), `ix_recommend_log_type` (type_code)

## 시연 시나리오

### scenario · 시연 시나리오

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | varchar(10) | PK | Y |  | 시나리오 ID (S01~) |
| `title` | varchar(200) |  |  |  | 제목 |
| `sort_no` | integer |  | Y |  | 정렬 순번 |

### scenario_line · 시연 시나리오 대본 줄

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint identity | PK | Y |  | 일련번호 |
| `scenario_id` | varchar(10) |  |  |  | 시나리오 ID |
| `seq` | integer |  | Y |  | 줄 순번 |
| `role` | varchar(1) |  |  |  | a 상담사 · c 고객 |
| `text` | varchar(2000) |  |  |  | 발화 |

인덱스: `ix_scenario_line_seq` (scenario_id,seq)

### scenario_phrase · 시연 표준 문구

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `phrase_key` | varchar(20) | PK | Y |  | greeting · verify · closing |
| `phrase` | varchar(500) |  |  |  | 표준 문구 |

## 통화·QA

### call_record · 통화 기록(전사·요약·AI 채점·확정 채점·검수·이의)

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | varchar(40) | PK | Y |  | 통화 ID (예: C20261222-AC382F) |
| `agent_id` | varchar(20) |  |  |  | 상담사 사번 |
| `call_date` | varchar(10) |  |  |  | 통화 일자 (YYYY-MM-DD) |
| `call_time` | varchar(5) |  |  |  | 통화 시각 (HH:MM) |
| `scenario_id` | varchar(10) |  |  |  | 시연 시나리오 ID(녹취·실통화는 비움) |
| `title` | varchar(200) |  |  |  | 통화 제목(상담유형 등) |
| `ops` | varchar(500) |  |  |  | 대본 변형(습관) 코드 |
| `lines_json` | varchar(200000) |  |  |  | 전사 대화 |
| `summary_json` | varchar(100000) |  |  |  | AI Summary(문의·처리·결과) 확정본 |
| `qa_json` | varchar(200000) |  |  |  | 확정 채점 |
| `review_json` | varchar(50000) |  |  |  | 2차 검수·이의 |
| `total` | double precision |  | Y |  | 확정 총점(100점 환산) |
| `grade` | varchar(2) |  |  |  | 등급 (S·A·B·C·D) |
| `seed` | boolean |  | Y |  | 시연용 과거 통화 여부 |
| `status` | varchar(10) |  |  |  | auto · review · appeal · done |
| `created_at` | timestamp(6) with time zone |  |  |  | 저장 시각 |
| `ai_qa_json` | varchar(200000) |  |  |  | AI 자동 채점 원본 |
| `rubric_id` | varchar(30) |  |  |  | 채점에 쓴 평가기준 (rubric_set.id) |
| `rubric_version` | integer |  |  |  | 채점에 쓴 평가기준 버전 |

인덱스: `ix_call_record_agent` (agent_id), `ix_call_record_date` (call_date)

### rubric_set · 평가기준(루브릭) 세트, 팀별 적용

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | varchar(30) | PK | Y |  | 평가기준 ID |
| `name` | varchar(60) |  |  |  | 이름 |
| `descr` | varchar(300) |  |  |  | 설명 |
| `teams` | varchar(1000) |  |  |  | 적용 팀 (쉼표 구분) |
| `is_default` | boolean |  | Y |  | 기본 평가기준 여부 |
| `version` | integer |  | Y |  | 현재 버전 |
| `json` | varchar(50000) |  |  |  | 항목·배점·평가 방식·합격 기준(JSON) |
| `updated_at` | timestamp(6) with time zone |  |  |  | 수정 시각 |

### rubric_version · 평가기준 버전 이력

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint identity | PK | Y |  | 일련번호 |
| `set_id` | varchar(30) |  |  |  | 평가기준 ID (rubric_set.id) |
| `version` | integer |  | Y |  | 버전 |
| `json` | varchar(50000) |  |  |  | 그 버전의 평가기준(JSON) |
| `updated_by` | varchar(20) |  |  |  | 수정자 사번 |
| `memo` | varchar(300) |  |  |  | 변경 메모 |
| `at` | timestamp(6) with time zone |  |  |  | 저장 시각 |

인덱스: `ix_rubric_version_set` (set_id,version)

## 코칭

### coaching · 코칭 과제

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | bigint identity | PK | Y |  | 일련번호 |
| `agent_id` | varchar(20) |  |  |  | 대상 상담사 사번 |
| `coach_id` | varchar(20) |  |  |  | 코칭 담당 사번 |
| `call_id` | varchar(40) |  |  |  | 근거 통화 ID |
| `item_id` | varchar(20) |  |  |  | 근거 평가 항목 ID |
| `title` | varchar(100) |  |  |  | 과제 제목 |
| `note` | varchar(2000) |  |  |  | 코칭 내용 |
| `due` | varchar(10) |  |  |  | 기한 (YYYY-MM-DD) |
| `status` | varchar(10) |  |  |  | open · ack · done |
| `agent_comment` | varchar(1000) |  |  |  | 상담사 의견 |
| `result` | varchar(1000) |  |  |  | 완료 결과 |
| `created_at` | timestamp(6) with time zone |  |  |  | 등록 시각 |
| `ack_at` | timestamp(6) with time zone |  |  |  | 상담사 확인 시각 |
| `done_at` | timestamp(6) with time zone |  |  |  | 완료 시각 |

인덱스: `ix_coaching_agent` (agent_id), `ix_coaching_status` (status)

### coach_ack · 오늘의 코칭 확인 기록

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `id` | varchar(40) | PK | Y |  | 상담사·일자 키 |
| `agent_id` | varchar(20) |  |  |  | 상담사 사번 |
| `ack_day` | varchar(10) |  |  |  | 확인 일자 |
| `ack_at` | varchar(16) |  |  |  | 확인 시각 |
| `created_at` | timestamp(6) with time zone |  |  |  | 저장 시각 |

## 시스템

### engine_link · 엔진 연동 설정(키·값)

| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |
|---|---|---|---|---|---|
| `k` | varchar(60) | PK | Y |  | 설정 키 (아래 키 목록) |
| `v` | text |  |  |  | 값 (API Key 는 화면·API 에서 가려서 보여 줌) |
| `updated_at` | timestamp |  |  |  | 수정 시각 |
| `updated_by` | varchar(40) |  |  |  | 수정자 사번 |

| 키 | 내용 |
|---|---|
| `poc.base_url` | POC 연동 서버 주소 (https://…) |
| `poc.api_key` | X-API-Key (웹 전용 키) |
| `poc.stt` | STT(WS /v1/stt) 사용 |
| `poc.classify` | 상담유형 분류(/v1/classify) 사용 |
| `poc.summarize` | 요약(/v1/summarize) 사용 |
| `poc.sample_rate` | STT 샘플레이트 |
| `poc.customer_channel` | 스테레오 녹취의 고객 채널 |
| `poc.top_k` | 분류 후보 개수 |
| `poc.classify_ms` | 분류 시간 제한(ms) |
| `poc.summarize_ms` | 요약 시간 제한(ms) |
| `qa.base_url` | AI QA 채점 서버(AutoQA) 주소 |
| `qa.enabled` | AutoQA 사용 |
| `qa.timeout_ms` | AutoQA 시간 제한(ms) |
