-- V18: 민원 위험도 점수 (고객사 12/18 답변: 가중치·임계값을 관리자가 설정)
-- 점수(0~100) = 감지 이유 가중치 + 부정 감정(강도 반영, 상한 있음) + 부정 감정 연속
ALTER TABLE risk_rule ADD COLUMN weight integer NOT NULL DEFAULT 30;   -- 이 이유가 감지되면 더하는 점수 (0~100)
UPDATE risk_rule SET weight = 40 WHERE name = '폭언';
UPDATE risk_rule SET weight = 50 WHERE name = '성희롱';
UPDATE risk_rule SET weight = 60 WHERE name = '협박';
UPDATE risk_rule SET weight = 35 WHERE name = '민원·소송';
UPDATE risk_rule SET weight = 20 WHERE name = '책임자 요구';

CREATE TABLE risk_setting (
    id           integer     NOT NULL PRIMARY KEY,          -- 항상 1 (한 줄)
    neg_point    integer     NOT NULL,                      -- 고객 부정 발화 1건 점수 (감정 강도 2단계 기준, 1단계는 절반·3단계는 1.5배)
    neg_cap      integer     NOT NULL,                      -- 부정 감정 점수 상한
    streak_n     integer     NOT NULL,                      -- 부정 감정이 몇 번 이어지면 '심한 불만'으로 볼지
    streak_point integer     NOT NULL,                      -- 이어졌을 때 더하는 점수
    repeat_point integer     NOT NULL,                      -- 같은 이유가 다른 발화에서 또 나올 때 더하는 점수 (최대 3번)
    warn_at      integer     NOT NULL,                      -- 이 점수부터 '주의'
    high_at      integer     NOT NULL,                      -- 이 점수부터 '위험'
    alert_level  varchar(10) NOT NULL,                      -- 팀장에게 알릴 단계: warn 주의부터 · high 위험만 · off 알리지 않음
    updated_at   timestamp(6) with time zone,
    updated_by   varchar(20)
);
INSERT INTO risk_setting (id, neg_point, neg_cap, streak_n, streak_point, repeat_point, warn_at, high_at, alert_level) VALUES (1, 8, 30, 3, 15, 10, 30, 60, 'high');
