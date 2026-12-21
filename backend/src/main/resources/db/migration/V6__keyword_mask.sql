-- 키워드 관리 · 마스킹 규칙 관리 (2026-12-22)
--  1) keyword: 업무용어(대화록 밑줄·TA 키워드·STT 사전 내보내기)와 제외어(상담유형·KMS 말머리에서 자동으로 뽑을 때 뺄 말)
--     코드에 박혀 있던 기본 업무용어·제외어를 옮겨 와 관리자가 고칠 수 있게 한다.
--  2) mask_rule: 개인정보 마스킹 규칙. 화면·저장·엔진 전송 전에 순서대로 적용하고, AI QA '개인정보 노출' 판정에도 쓴다.
--     고객사 1차 질의답변 Q23 Mute 대상(주민·여권·운전면허·외국인등록·카드·계좌번호)을 기본 규칙으로 넣는다.

-- ── 1) 키워드 ────────────────────────────────────────────────
CREATE TABLE keyword (
    id          integer      NOT NULL PRIMARY KEY,
    word        varchar(60)  NOT NULL,
    kind        varchar(10)  NOT NULL,                -- term 업무용어 · stop 제외어
    category    varchar(20),                          -- 분류 (상품·주문, 결제·포인트, 배송, 회원·로그인, 기본 등)
    display     varchar(60),                          -- STT 사전 표기(DisplayAs). 비우면 word
    stt         boolean      NOT NULL DEFAULT true,   -- STT 커스텀 어휘 파일로 내보냄 (term 만)
    active      boolean      NOT NULL DEFAULT true,
    memo        varchar(200),
    updated_at  timestamp(6) with time zone,
    updated_by  varchar(20)
);
CREATE UNIQUE INDEX ux_keyword ON keyword (kind, word);

INSERT INTO keyword (id, word, kind, category, memo) VALUES
  (1, '오류', 'term', '기본', NULL), (2, '소멸', 'term', '결제·포인트', NULL), (3, '연동', 'term', '기본', NULL), (4, '유효기간', 'term', '결제·포인트', NULL),
  (5, '패널티', 'term', '기본', NULL), (6, '경찰청', 'term', '기본', NULL), (7, '기본배송지', 'term', '배송', NULL), (8, '재입고', 'term', '상품·주문', NULL),
  (9, '장바구니', 'term', '상품·주문', NULL), (10, '상품평', 'term', '상품·주문', NULL), (11, '적립', 'term', '결제·포인트', NULL), (12, '지급', 'term', '결제·포인트', NULL),
  (13, '배송완료', 'term', '배송', NULL), (14, '비밀번호', 'term', '회원·로그인', NULL), (15, '로그인', 'term', '회원·로그인', NULL), (16, '본인인증', 'term', '회원·로그인', NULL),
  (17, '잠김', 'term', '회원·로그인', NULL), (18, '오류횟수', 'term', '회원·로그인', NULL), (19, '초기화', 'term', '회원·로그인', NULL), (20, '출고지연', 'term', '배송', NULL),
  (21, '적립금', 'term', '결제·포인트', NULL), (22, '제도마감', 'term', '결제·포인트', NULL), (23, '포인트', 'term', '결제·포인트', NULL), (24, '환불', 'term', '결제·포인트', NULL),
  (25, '취소', 'term', '상품·주문', NULL), (26, '반품', 'term', '상품·주문', NULL), (27, '교환', 'term', '상품·주문', NULL), (28, '배송비', 'term', '배송', NULL),
  (29, '미수령', 'term', '배송', NULL), (30, '분실', 'term', '배송', NULL), (31, '택배', 'term', '배송', NULL), (32, '할인쿠폰', 'term', '결제·포인트', NULL),
  (33, '쿠폰', 'term', '결제·포인트', NULL), (34, '수련원', 'term', '복지 서비스', NULL), (35, '이용정지', 'term', '회원·로그인', NULL), (36, '이지웰페이', 'term', '결제·포인트', NULL),
  (37, '결제비밀번호', 'term', '결제·포인트', NULL), (38, '휴대폰결제', 'term', '결제·포인트', NULL), (39, '환불대기', 'term', '결제·포인트', NULL), (40, '계좌', 'term', '결제·포인트', NULL),
  (41, 'H.Point', 'term', '결제·포인트', NULL), (42, '복합결제', 'term', '결제·포인트', NULL), (43, '브랜드몰', 'term', '복지 서비스', NULL), (44, '복지몰', 'term', '복지 서비스', NULL),
  (45, '복지SHOP', 'term', '복지 서비스', NULL), (46, '앱', 'term', '회원·로그인', NULL), (47, '사번', 'term', '회원·로그인', NULL), (48, '불량', 'term', '상품·주문', NULL),
  (49, '주문제작', 'term', '상품·주문', NULL), (50, '계정', 'term', '회원·로그인', NULL);
UPDATE keyword SET display = 'H.Point' WHERE id = 41;
-- STT 사전(Contact Lens 커스텀 어휘)에 넣을 수 없는 표기(숫자·공백·점 앞뒤 등)는 내보낼 때 화면에서 알려 준다

INSERT INTO keyword (id, word, kind, category, stt, memo) VALUES
  (101, '문의', 'stop', '자동 추출 제외', false, NULL), (102, '방법', 'stop', '자동 추출 제외', false, NULL), (103, '관련', 'stop', '자동 추출 제외', false, NULL),
  (104, '가이드', 'stop', '자동 추출 제외', false, NULL), (105, '처리', 'stop', '자동 추출 제외', false, NULL), (106, '기준', 'stop', '자동 추출 제외', false, NULL),
  (107, '확인', 'stop', '자동 추출 제외', false, NULL), (108, '안내', 'stop', '자동 추출 제외', false, NULL), (109, '가능', 'stop', '자동 추출 제외', false, NULL),
  (110, '여부', 'stop', '자동 추출 제외', false, NULL), (111, '어떻게', 'stop', '자동 추출 제외', false, NULL), (112, '있나요', 'stop', '자동 추출 제외', false, NULL),
  (113, '하나요', 'stop', '자동 추출 제외', false, NULL), (114, '되나요', 'stop', '자동 추출 제외', false, NULL), (115, '언제', 'stop', '자동 추출 제외', false, NULL),
  (116, '무엇', 'stop', '자동 추출 제외', false, NULL), (117, '경우', 'stop', '자동 추출 제외', false, NULL), (118, '고객', 'stop', '자동 추출 제외', false, NULL),
  (119, '기타', 'stop', '자동 추출 제외', false, NULL), (120, '상담', 'stop', '자동 추출 제외', false, NULL), (121, '내역', 'stop', '자동 추출 제외', false, NULL),
  (122, '서비스', 'stop', '자동 추출 제외', false, NULL), (123, '변경', 'stop', '자동 추출 제외', false, NULL), (124, '수단', 'stop', '자동 추출 제외', false, NULL),
  (125, '이용', 'stop', '자동 추출 제외', false, NULL), (126, '지연', 'stop', '자동 추출 제외', false, NULL), (127, '신청', 'stop', '자동 추출 제외', false, NULL),
  (128, '현황', 'stop', '자동 추출 제외', false, NULL), (129, '알림', 'stop', '자동 추출 제외', false, NULL), (130, '상담사', 'stop', '자동 추출 제외', false, NULL),
  (131, '시스템', 'stop', '자동 추출 제외', false, NULL), (132, '불만', 'stop', '자동 추출 제외', false, NULL), (133, '사이트', 'stop', '자동 추출 제외', false, NULL),
  (134, '이미지', 'stop', '자동 추출 제외', false, NULL), (135, '제휴', 'stop', '자동 추출 제외', false, NULL), (136, '수량', 'stop', '자동 추출 제외', false, NULL),
  (137, '정보', 'stop', '자동 추출 제외', false, NULL), (138, '컨텐츠', 'stop', '자동 추출 제외', false, NULL);

-- ── 2) 마스킹 규칙 ───────────────────────────────────────────
-- pattern 은 Java 와 JavaScript 에서 같게 동작하는 정규식만 쓴다 (단독 HTML 데모가 같은 규칙을 브라우저에서 돌림).
-- replacement 는 $1~$9 그룹 참조와 일반 글자(* 등)만. 긴 번호부터 먼저 가리도록 sort_no 순서로 적용한다.
CREATE TABLE mask_rule (
    id          integer      NOT NULL PRIMARY KEY,
    name        varchar(40)  NOT NULL,
    pattern     varchar(500) NOT NULL,
    replacement varchar(100) NOT NULL,
    sample      varchar(200),                         -- 예시 문장. 저장할 때 이 예시가 실제로 마스킹되는지 검사
    sort_no     integer      NOT NULL DEFAULT 0,      -- 작을수록 먼저
    qa_pii      boolean      NOT NULL DEFAULT true,   -- AI QA '개인정보 노출' 항목 판정에 씀
    active      boolean      NOT NULL DEFAULT true,
    memo        varchar(300),
    updated_at  timestamp(6) with time zone,
    updated_by  varchar(20)
);

INSERT INTO mask_rule (id, name, pattern, replacement, sample, sort_no, memo) VALUES
  (1, '카드번호', '(?<!\d)(\d{4})[- ]?(\d{4})[- ]?(\d{4})[- ]?(\d{4})(?!\d)', '$1-****-****-$4', '카드번호는 1234-5678-9012-3456 입니다', 10, '고객사 Q23. 16자리, 하이픈·공백 허용'),
  (2, '주민등록번호', '(?<!\d)(\d{2})\d{4}[- ]?([1-4])\d{6}(?!\d)', '$1****-$2******', '주민번호 900101-1234567 이요', 20, '고객사 Q23. 생년월일 6자리도 함께 마스킹'),
  (3, '외국인등록번호', '(?<!\d)(\d{2})\d{4}[- ]?([5-8])\d{6}(?!\d)', '$1****-$2******', '외국인등록번호 900101-5234567', 30, '고객사 Q23'),
  (4, '운전면허번호', '(?<!\d)(\d{2})[- ](\d{2})[- ]\d{6}[- ]\d{2}(?!\d)', '$1-$2-******-**', '면허번호 11-23-456789-01', 40, '고객사 Q23. 지역 2 + 연도 2 + 일련 6 + 2. 숫자만 12자리는 계좌번호와 겹쳐 구분자(- 또는 공백)가 있을 때만 적용'),
  (5, '휴대폰 번호', '(01[016789])[- ]?(\d{3,4})[- ]?(\d{4})', '$1-****-$3', '010-1234-5678 로 연락 주세요', 50, NULL),
  (6, '계좌번호 (하이픈)', '(?<!\d)(\d{3,6})-(\d{2,6})-(\d{4,8})(?:-\d{1,3})?(?!\d)', '$1-****-****', '계좌 110-123-456789 로 환불', 60, '고객사 Q23. 은행별 자리 수가 달라 하이픈으로 나눈 번호. 날짜(2026-12-22)는 제외'),
  (7, '계좌번호 (숫자만)', '(?<!\d)(\d{3})\d{7,11}(?!\d)', '$1*******', '계좌 110123456789 이요', 70, '고객사 Q23. 숫자만 10~14자리 (휴대폰·카드는 앞 규칙이 먼저 마스킹)'),
  (8, '여권번호', '(?<![A-Za-z0-9])([A-Z])(\d{3})(?:[A-Z]\d{4}|\d{5})(?![A-Za-z0-9])', '$1$2*****', '여권번호 M12345678', 80, '고객사 Q23. 구형 M12345678, 신형 M123A4567'),
  (9, '생년월일 6자리', '(?<![A-Za-z0-9_])(\d{2})(\d{4})(?![A-Za-z0-9_])', '$1****', '생년월일 900101 입니다', 90, '본인 확인 때 말하는 생년월일'),
  (10, '사번', '(?<![A-Za-z0-9_])([A-Z])(\d{2})(\d{3})(?![A-Za-z0-9_])', '$1$2***', '사번 A12345 입니다', 100, '기업 고객 임직원 사번 (영문 1 + 숫자 5)');
