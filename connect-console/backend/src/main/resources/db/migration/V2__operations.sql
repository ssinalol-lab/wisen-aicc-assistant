-- 채널·호전환·통화망 품질·만족도 통계 항목
ALTER TABLE cc_contact ADD COLUMN xfer_to varchar(64);             -- 전환 받은 상담그룹 ID, 외부 번호는 EXT
ALTER TABLE cc_contact ADD COLUMN xfer_center varchar(64);
ALTER TABLE cc_contact ADD COLUMN latency_ms int;
ALTER TABLE cc_contact ADD COLUMN jitter_ms int;
ALTER TABLE cc_contact ADD COLUMN loss_pct numeric(5,2);
ALTER TABLE cc_contact ADD COLUMN csat_sent boolean DEFAULT false NOT NULL;
ALTER TABLE cc_contact ADD COLUMN csat int;
ALTER TABLE cc_contact ADD COLUMN txt_wait int DEFAULT 0 NOT NULL;  -- 채팅·메일 첫 응답까지 초
ALTER TABLE cc_contact ADD COLUMN txt_sec int DEFAULT 0 NOT NULL;   -- 채팅·메일 처리 시간 초
-- 모의 기록은 새 항목까지 채워 다시 만든다. 실제 상담 기록은 그대로 둔다
DELETE FROM cc_contact WHERE contact_id LIKE 'SIM-%';

-- 운영 설정·배치·문자·전광판. 종류(kind)별 항목 정의는 ops.json 에 있다
CREATE TABLE cc_ops (
    kind varchar(20) NOT NULL, id varchar(40) NOT NULL, center_id varchar(64), data text NOT NULL,
    updated_by varchar(100), updated_at timestamp NOT NULL, PRIMARY KEY (kind, id));

-- 기존 CTI 통계 (이관 데이터). 새 통계와 합치지 않고 따로 조회한다
CREATE TABLE cc_legacy (
    ymd date NOT NULL, queue varchar(60) NOT NULL, inbound int NOT NULL, answered int NOT NULL, abandoned int NOT NULL,
    in_sl int NOT NULL, wait_sec bigint NOT NULL, talk_sec bigint NOT NULL, PRIMARY KEY (ymd, queue));

INSERT INTO cc_alarm_rule (kind, name, warn, crit, hold_sec, channels, receivers, enabled) VALUES
  ('QUALITY', '통화 품질 저하',   12, 25, 300, '대시보드,Teams,메일',      '통신 담당', true),
  ('TRUNK',   '회선 사용률 초과', 70, 85, 60,  '대시보드,Teams,문자,메일', '통신 담당', true);
UPDATE cc_account SET perms='live,event,contact,stats,report,export,monitor,rule,setting,ops,batch,msg,wall' WHERE id='admin';
UPDATE cc_account SET perms='live,event,contact,stats,report,export,monitor,ops,wall' WHERE id='partner';
