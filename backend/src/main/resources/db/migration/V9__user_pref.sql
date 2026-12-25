-- V9: 사용자별 화면 설정 (상담 지원 화면 블록 배치 등). 본인 것만 읽고 쓴다.
CREATE TABLE user_pref (
    user_id     varchar(20)   NOT NULL,
    pref_key    varchar(50)   NOT NULL,
    value_json  varchar(20000) NOT NULL,
    updated_at  timestamp(6) with time zone,
    PRIMARY KEY (user_id, pref_key)
);
