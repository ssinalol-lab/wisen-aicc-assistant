-- 인력 운영(WFM) 메뉴 권한. 휴가 신청·승인 내용은 cc_ops 에 kind='wfm_timeoff'·'wfm_balance' 로 둔다
UPDATE cc_account SET perms=perms || ',wfm' WHERE id IN ('admin','partner') AND perms<>'' AND perms NOT LIKE '%wfm%';
UPDATE cc_ops SET data=replace(data, '"perms":["live"', '"perms":["wfm","live"') WHERE kind='account' AND id IN ('admin','partner') AND data NOT LIKE '%"wfm"%';
