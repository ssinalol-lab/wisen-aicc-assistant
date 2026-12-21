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

스키마를 바꿀 때는 이미 적용된 파일을 고치지 말고 `V4__설명.sql`처럼 새 파일을 추가합니다.

## 테이블

| 영역 | 테이블 | 설명 |
|---|---|---|
| 계정·권한 | `app_user` | 사용자. `seed_habits`·`seed_rate`는 데모 통화 생성용 상담사 습관 |
| | `role_perm` | 역할별 기능 권한 (console, allqa, review, rubric, coach, km, sys, users) |
| | `audit_log` | 감사 로그 |
| 지식·검색 | `consult_type` | 상담유형 대 > 중 > 소 |
| | `kms_doc` | KMS 상담지식 (원문은 `original`에 JSON) |
| | `search_setting` | 하이브리드 검색 가중치·추천 개수·최소 점수·동의어·업무용어 |
| | `recommend_feedback` | 추천 지식 피드백 점수 |
| 시연 시나리오 | `scenario`, `scenario_line`, `scenario_phrase` | 상담 화면에서 재생하는 대본. 통합 어드민 > 지식 관리 > 시연 시나리오에서 녹취 전사를 붙여 넣어 추가·편집 |
| 통화·QA | `call_record` | 통화 전사, 요약, AI 채점 원본, 확정 채점, 2차 검수·이의 |
| | `rubric_set`, `rubric_version` | 평가기준 세트(팀별 적용)와 버전 이력 |
| 코칭 | `coaching` | 코칭 과제 |
| | `coach_ack` | 오늘의 코칭 확인 기록 |
| 시스템 | `engine_link` | 엔진 연동 설정 (k·v·updated_at·updated_by). 키: `poc.base_url`, `poc.api_key`, `poc.stt`, `poc.classify`, `poc.summarize`, `poc.sample_rate`, `poc.customer_channel`, `poc.top_k`, `poc.classify_ms`, `poc.summarize_ms`. 통합 어드민 > 시스템 > 엔진 연동 설정에서 저장 |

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

## 연결

| 환경 | `DB_URL` |
|---|---|
| PC 데모 (기본) | `jdbc:h2:file:./data/wisen-pg;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;...` |
| Docker Compose | `jdbc:postgresql://db:5432/wisen` |
| BMT·운영 | `jdbc:postgresql://<host>:5432/wisen` + `DB_USER`, `DB_PASSWORD` |
