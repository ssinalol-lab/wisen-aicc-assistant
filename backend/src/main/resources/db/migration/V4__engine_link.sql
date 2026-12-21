-- 엔진 연동 설정 (통합 어드민 > 시스템 > 엔진 연동 설정). 키·값으로 저장하고 저장 즉시 백엔드에 적용한다.
-- POC 연동 서버(상담 분석 API v1: /v1/classify · /v1/summarize · /v1/stt)의 주소·API Key·기능별 사용 여부.
CREATE TABLE engine_link (
    k           varchar(60)  NOT NULL PRIMARY KEY,
    v           text,
    updated_at  timestamp,
    updated_by  varchar(40)
);
