-- V7: BMT 원본 KMS·상담유형 스냅숏.
-- 시연·BMT 중에 지식을 추가·수정·삭제해도 "BMT 원본으로 전체 복구"(POST /api/v1/kms:restore-baseline)로 언제든 이 상태로 되돌린다.
-- V1~V6 적용 직후의 kms_doc 전체(업무지식 117 + FAQ 22 = 139건)를 그대로 복사한다. 앱은 이 표를 읽기만 한다.
CREATE TABLE kms_baseline (
    n             integer      NOT NULL PRIMARY KEY,
    title         varchar(1000),
    answer        varchar(1000000),
    path          varchar(500),
    code          varchar(20),
    channel       varchar(50),
    conflict      varchar(1000),
    source        varchar(10),
    original      varchar(1000000),
    kind          varchar(10)  DEFAULT 'doc' NOT NULL,
    captured_at   timestamp(6) with time zone
);
INSERT INTO kms_baseline (n, title, answer, path, code, channel, conflict, source, original, kind, captured_at)
SELECT n, title, answer, path, code, channel, conflict, source, original, kind, CURRENT_TIMESTAMP FROM kms_doc;

-- 상담유형(소분류 코드) 원본 135개도 같은 방식으로 보관한다.
CREATE TABLE consult_type_baseline (
    code          varchar(20)  NOT NULL PRIMARY KEY,
    large         varchar(100),
    middle        varchar(100),
    small         varchar(100),
    source        varchar(10)
);
INSERT INTO consult_type_baseline (code, large, middle, small, source) SELECT code, large, middle, small, source FROM consult_type;
