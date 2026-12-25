# 데이터베이스 (PostgreSQL)

운영·BMT DB는 PostgreSQL(RFP ECR-013)입니다. PC 데모는 같은 SQL을 내장 H2(PostgreSQL 모드)로 돌립니다.
스키마와 데모 데이터는 모두 Flyway SQL로 관리하고, Hibernate는 엔티티가 스키마와 맞는지 검사만 합니다 (`ddl-auto: validate`).

## 마이그레이션 파일

`backend/src/main/resources/db/migration/`

| 파일 | 내용 |
|---|---|
| `V1__schema.sql` | 테이블 15개와 인덱스 |
| `V2__seed_master.sql` | 계정 19명(상담사 14 · 팀장 3 · QA 1 · 관리자 1)과 역할별 권한, 상담유형 135개, KMS 상담지식 139건, BMT 시연 시나리오 12개(대본 108줄)와 표준 문구, 검색 설정 |
| `V3__seed_calls.sql` | 채점된 과거 평가 통화 308건(상담사 14명 × 최근 6영업일)과 KSQI 기본 평가기준 |
| `V4__engine_link.sql` | 엔진 연동 설정 `engine_link` (POC 연동 서버 주소·API Key·기능별 사용 여부, 키·값) |
| `V5__assist_recommend.sql` | 고객사 12/18 질의답변(SFR-029) 반영: `kms_doc.kind`(faq·doc, FAQ 22건 지정), 상담 스크립트 `assist_script` 25건, 다음 할 일 룰 `nba_rule` 28건, 추천 이력 `recommend_log` |
| `V6__keyword_mask.sql` | 키워드 관리 `keyword`(업무용어 50·제외어 38)와 개인정보 마스킹 규칙 `mask_rule`(고객사 Q23 대상 포함 10개) |

| `V7__kms_baseline.sql` | BMT 원본 스냅숏 `kms_baseline`(지식 139건)·`consult_type_baseline`(상담유형 135개). V1~V6 적용 직후 상태를 복사해 두고, "BMT 원본으로 복구"(`POST /api/v1/kms:restore-baseline`)가 이 표로 `kms_doc`·`consult_type` 을 되돌림. 앱은 읽기만 함 |
| `V17__mask_spoken_numbers.sql` | 마스킹 규칙 보강: 한글로 받아쓴 번호·생년월일, 쉼표로 끊은 카드번호, "다시"로 이은 주민번호, 띄어 말한 여권·계좌. 관리자가 고친 규칙은 건드리지 않음 |
| `V18__risk_score.sql` | 민원 위험도: `risk_rule.weight`(감지 이유별 가중치), `risk_setting`(부정 감정·연속 가산점, 주의·위험 기준, 1행) |
| `V19__kms_candidate.sql` | 신규 지식 후보 `kms_candidate`(배치 초안, 관리자 승인·반려) |

스키마를 바꿀 때는 이미 적용된 파일을 고치지 말고 `V8__설명.sql`처럼 새 파일을 추가합니다.

## 테이블

컬럼별 형식·NOT NULL·기본값·설명과 인덱스는 [테이블 정의서](table-definitions.md)(생성기 `tools/dbdoc/gen.py`, 테이블 23개·컬럼 187개)에 있습니다.

| 영역 | 테이블 | 설명 |
|---|---|---|
| 계정·권한 | `app_user` | 사용자. `seed_habits`·`seed_rate`는 데모 통화 생성용 상담사 습관 |
| | `role_perm` | 역할별 기능 권한 (console, allqa, review, rubric, coach, km, sys, users) |
| | `audit_log` | 감사 로그 |
| 지식·검색 | `consult_type` | 상담유형 대 > 중 > 소 |
| | `kms_doc` | KMS 상담지식 (원문은 `original`에 JSON). `kind` = faq(질문·답변 쌍) · doc(업무지식: KMS·매뉴얼·공지) |
| | `kms_baseline`, `consult_type_baseline` | BMT 원본 스냅숏(V7). 시연 중 추가·수정·삭제한 지식·상담유형을 한 번에 원본으로 되돌릴 때 기준 |
| | `search_setting` | 하이브리드 검색 가중치·추천 개수·최소 점수·동의어 (업무용어 `terms` 는 호환용으로만 읽음) |
| 키워드·마스킹 | `keyword` | 키워드 관리: kind = term(업무용어: 대화록 밑줄·TA 키워드·STT 커스텀 어휘) · stop(제외어: 자동 추출에서 뺌), category, display(STT DisplayAs), stt(STT 사전 포함), active. (kind, word) 유일 |
| | `mask_rule` | 개인정보 마스킹 규칙: pattern(Java·JS 공통 정규식), replacement($1~$9 + 문자), sample(저장 시 마스킹 확인), sort_no(작은 것부터 적용), qa_pii(AI QA 개인정보 판정 포함), active |
| | `recommend_feedback` | 추천 지식 피드백 점수 |
| Agent Assist 추천 | `assist_script` | 등록 상담 스크립트: codes(유형 코드 접두어, 쉼표·비우면 모든 유형), stage(open·verify·empathy·guide·hold·close), title, body(`{상담사}` 치환), keywords(\| 구분), kms_no(근거 지식), sort_no, active |
| | `nba_rule` | 다음 할 일 룰: codes, cond(always·keyword·neg), keywords, action, category(확인·처리·안내·이관·후속), kms_no, priority(작을수록 먼저), active |
| | `recommend_log` | 추천 이력: call_id, agent_id, shown_at, call_date, kind(doc·faq·script·nba), ref, title, doc_no·doc_title·evidence(근거), type_code, rnk, score, clicked·adopted·vote(+시각), seed(시연용 시드). (call_id, kind, ref) 유일 |
| 민원 위험 | `risk_setting` | 위험도 계산 설정 1행. 점수는 저장하지 않고 통화 중에 계산(`ops/RiskScore`) |
| 지식 후보 | `kms_candidate` | 배치가 만든 지식 초안. 승인하면 `kms_doc` 에 등록하고 번호를 남김 |
| 시연 시나리오 | `scenario`, `scenario_line`, `scenario_phrase` | 상담 화면에서 재생하는 대본. 통합 어드민 > 지식 관리 > 시연 시나리오에서 녹취 전사를 붙여 넣어 추가·편집 |
| 통화·QA | `call_record` | 통화 전사, 요약, AI 채점 원본, 확정 채점, 2차 검수·이의 |
| | `rubric_set`, `rubric_version` | 평가기준 세트(팀별 적용)와 버전 이력 |
| 코칭 | `coaching` | 코칭 과제 |
| | `coach_ack` | 오늘의 코칭 확인 기록 |
| 시스템 | `engine_link` | 엔진 연동 설정 (k·v·updated_at·updated_by). 키: `poc.base_url`, `poc.api_key`, `poc.stt`, `poc.classify`, `poc.summarize`, `poc.sample_rate`, `poc.customer_channel`, `poc.top_k`, `poc.classify_ms`, `poc.summarize_ms`, AI QA 채점 서버 `qa.base_url`, `qa.enabled`, `qa.timeout_ms`. 통합 어드민 > 시스템 > 엔진 연동 설정에서 저장 |

## 시연 시나리오 테이블의 위치

시나리오 대본은 실제 STT 연동 전까지 통화를 흉내 내는 재생용 데이터입니다. 운영에서는 실시간 STT 전사가 그 자리를 대신하고, 전사 결과는 `call_record`에 저장됩니다. 운영 단계에서 `scenario*` 테이블은 데모·교육용으로만 남깁니다.

## 시드 통화 날짜

`V3`의 통화 날짜는 SQL을 만든 시점 기준입니다. 서버가 기동할 때 시드 통화(`seed = true`)의 날짜를 오늘 기준 최근 6영업일로 옮겨, 데모를 언제 열어도 최근 데이터로 보입니다. 끄려면 `wisen.seed.shift-dates=false`. 운영 통화(`seed = false`)는 건드리지 않습니다.

## 시드 통화 다시 만들기

평가 엔진이나 시나리오를 바꿔 `V3`를 다시 뽑을 때:

```bash
createdb wisen_gen
DB_URL=jdbc:postgresql://localhost:5432/wisen_gen ./mvnw spring-boot:run \
  -Dspring-boot.run.arguments="--wisen.seed.generate=true --spring.flyway.target=2"
pg_dump --data-only --column-inserts --rows-per-insert=20 \
  -t call_record -t rubric_set -t rubric_version wisen_gen > V3_raw.sql
```

`public.` 접두사와 `SET`·`setval` 줄을 지우고 끝에 `ALTER TABLE rubric_version ALTER COLUMN id RESTART WITH 2;`를 붙입니다 (H2에서도 돌게).

## 추천 이력 시드

`recommend_log` 의 시연용 이력(seed = true)은 SQL 로 넣지 않고, 서버가 뜰 때마다(Bootstrap) 지우고 다시 만듭니다. 과거 평가 통화마다 대화로 다시 검색해 업무지식 3·FAQ 1·스크립트·NBA 를 기록하고 클릭·채택은 통화 ID 기반 고정 난수로 채웁니다(약 2,400건). 실제 상담에서 생긴 이력(seed = false)은 그대로 둡니다.

## 연결

| 환경 | `DB_URL` |
|---|---|
| PC 데모 (기본) | `jdbc:h2:file:./data/wisen-pg;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;...` |
| Docker Compose | `jdbc:postgresql://db:5432/wisen` |
| BMT·운영 | `jdbc:postgresql://<host>:5432/wisen` + `DB_USER`, `DB_PASSWORD` |
