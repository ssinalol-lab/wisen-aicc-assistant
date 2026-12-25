-- V14: 위험 감지 단어 다듬기 (평범한 말 오감지 줄이기) + 제외 표현 + 시연 고객 이름 변경
ALTER TABLE risk_rule ADD COLUMN excludes varchar(2000) NOT NULL DEFAULT '';
UPDATE risk_rule SET keywords = '씨발|씨8|개새끼|병신|미친놈|미친년|꺼져|닥쳐|죽을래|또라이|지랄', excludes = '' WHERE name = '폭언';
UPDATE risk_rule SET keywords = '목소리 섹시|목소리가 섹시|애인 있어요|남자친구 있어요|여자친구 있어요|만나 줄래|따로 만나|데이트 하자|데이트 할래|사귀자|사귈래', excludes = '업데이트' WHERE name = '성희롱';
UPDATE risk_rule SET keywords = '죽여버|죽여 버|찾아가서 가만|가만 안 둬|가만두지 않|두고 보자|불 질러|불 지를|칼 들고', excludes = '' WHERE name = '협박';
UPDATE risk_rule SET keywords = '소송 걸|소송할|고소할|고소하겠|변호사 선임|소비자원에|소비자보호원|금감원에|금융감독원에|공정위에|공정거래위원회에|언론에 제보|기사 내겠|기사 낼 거|민원 넣|민원 제기|국민신문고', excludes = '고소한|분실 신고' WHERE name = '민원·소송';
UPDATE risk_rule SET keywords = '책임자 바꿔|책임자 연결|책임자 나오|윗사람 바꿔|윗사람 나오|상급자 연결|상급자 바꿔|팀장 바꿔|팀장 연결|팀장 나오|담당자 바꿔', excludes = '' WHERE name = '책임자 요구';
UPDATE scenario_line SET text = '오민재, 791108이요.' WHERE scenario_id = 'S13' AND seq = 4;
