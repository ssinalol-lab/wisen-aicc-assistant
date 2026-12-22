#!/usr/bin/env python3
"""테이블 정의서 생성기.

Flyway DDL(backend/src/main/resources/db/migration/V*.sql)을 읽어
docs/table-definitions.md 와 (인자로 경로를 주면) 테이블 정의서 .xlsx 를 만든다.
DDL 에 주석이 없는 컬럼은 아래 DESC 의 설명을 쓴다. 스키마를 바꾸면 DESC 도 함께 고친다.

  python3 tools/dbdoc/gen.py [out.xlsx]
"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from parse import parse, ROOT

AREA = [
    ('계정·권한', ['app_user', 'role_perm', 'audit_log']),
    ('지식·검색', ['consult_type', 'kms_doc', 'search_setting', 'recommend_feedback', 'kms_baseline', 'consult_type_baseline']),
    ('키워드·마스킹', ['keyword', 'mask_rule']),
    ('Agent Assist 추천', ['assist_script', 'nba_rule', 'recommend_log']),
    ('시연 시나리오', ['scenario', 'scenario_line', 'scenario_phrase']),
    ('통화·QA', ['call_record', 'rubric_set', 'rubric_version']),
    ('코칭', ['coaching', 'coach_ack']),
    ('시스템', ['engine_link']),
]
TDESC = {
    'app_user': '사용자(상담사·팀장·QA·관리자)', 'role_perm': '역할별 기능 권한', 'audit_log': '감사 로그(설정·권한·평가기준 변경 등)',
    'consult_type': '상담유형 대 > 중 > 소', 'kms_doc': 'KMS 상담지식(FAQ·업무지식)', 'kms_baseline': 'BMT 원본 KMS 스냅숏(V7, 139건). 전체 복구 기준', 'consult_type_baseline': 'BMT 원본 상담유형 스냅숏(V7, 135개). 전체 복구 기준', 'search_setting': '하이브리드 검색 설정(1행)',
    'recommend_feedback': '추천 지식 피드백 누적 점수', 'assist_script': '등록 상담 스크립트', 'nba_rule': '다음 할 일(NBA) 룰',
    'recommend_log': '추천 이력(건별 추천·근거·클릭·채택)', 'scenario': '시연 시나리오', 'scenario_line': '시연 시나리오 대본 줄',
    'scenario_phrase': '시연 표준 문구', 'call_record': '통화 기록(전사·요약·AI 채점·확정 채점·검수·이의)',
    'rubric_set': '평가기준(루브릭) 세트, 팀별 적용', 'rubric_version': '평가기준 버전 이력', 'coaching': '코칭 과제',
    'coach_ack': '오늘의 코칭 확인 기록', 'engine_link': '엔진 연동 설정(키·값)',
    'keyword': '키워드 관리(업무용어·제외어)', 'mask_rule': '개인정보 마스킹 규칙',
}
DESC = {
    ('keyword', 'id'): '키워드 번호 (업무용어 1~, 제외어 101~ 시드)', ('keyword', 'word'): '키워드 (업무용어·제외어, 60자 이내)',
    ('keyword', 'active'): '사용 여부', ('keyword', 'memo'): '메모', ('keyword', 'updated_at'): '수정 시각', ('keyword', 'updated_by'): '수정자 사번',
    ('mask_rule', 'id'): '규칙 번호', ('mask_rule', 'name'): '규칙 이름 (예: 주민등록번호)', ('mask_rule', 'pattern'): '정규식 (Java·JS 공통 문법)',
    ('mask_rule', 'replacement'): '마스킹 형식 ($1~$9 = 괄호 그룹, 나머지 문자는 그대로)', ('mask_rule', 'active'): '사용 여부',
    ('mask_rule', 'memo'): '메모 (근거·주의)', ('mask_rule', 'updated_at'): '수정 시각', ('mask_rule', 'updated_by'): '수정자 사번',
    ('app_user', 'name'): '이름', ('app_user', 'team'): '소속 팀', ('app_user', 'active'): '사용 여부',
    ('app_user', 'created_at'): '등록 시각', ('app_user', 'updated_at'): '수정 시각',
    ('role_perm', 'role'): '역할 (agent · lead · qa · admin)',
    ('audit_log', 'id'): '일련번호', ('audit_log', 'at'): '발생 시각', ('audit_log', 'actor'): '수행자 사번',
    ('audit_log', 'target'): '대상(메뉴·항목)', ('audit_log', 'message'): '내용',
    ('consult_type', 'code'): '상담유형 코드 (예: CT2000201)', ('consult_type', 'large'): '대분류', ('consult_type', 'middle'): '중분류', ('consult_type', 'small'): '소분류',
    ('kms_doc', 'n'): '지식 번호', ('kms_doc', 'title'): '제목([말머리] 포함)', ('kms_doc', 'answer'): '답변·본문',
    ('kms_doc', 'path'): '분류 경로', ('kms_doc', 'channel'): '적용 채널', ('kms_doc', 'conflict'): '상충·중복 지식 메모',
    ('kms_doc', 'source'): '원본 · 신규 · 수정', ('kms_baseline', 'captured_at'): '스냅숏 시각(V7 적용 시)', ('kms_doc', 'updated_at'): '수정 시각',
    ('search_setting', 'id'): '항상 1', ('search_setting', 'alpha'): '벡터 가중치(0~1, 나머지는 키워드)',
    ('search_setting', 'min_score'): '추천 최소 점수', ('search_setting', 'topk'): '추천 개수',
    ('search_setting', 'synonyms'): '동의어 사전(줄 단위)', ('search_setting', 'terms'): '업무용어(호환용. 새 업무용어는 keyword 테이블)',
    ('recommend_feedback', 'kms_no'): '지식 번호 (kms_doc.n)', ('recommend_feedback', 'score'): '적합 +1 · 부적합 -1 누적',
    ('assist_script', 'id'): '스크립트 번호', ('assist_script', 'title'): '제목', ('assist_script', 'sort_no'): '같은 단계 안 정렬 순번',
    ('assist_script', 'active'): '사용 여부', ('assist_script', 'updated_at'): '수정 시각', ('assist_script', 'updated_by'): '수정자 사번',
    ('nba_rule', 'id'): '룰 번호', ('nba_rule', 'active'): '사용 여부', ('nba_rule', 'updated_at'): '수정 시각', ('nba_rule', 'updated_by'): '수정자 사번',
    ('recommend_log', 'id'): '일련번호', ('recommend_log', 'call_id'): '통화 ID (call_record.id)', ('recommend_log', 'agent_id'): '상담사 사번',
    ('recommend_log', 'title'): '추천 항목 제목', ('recommend_log', 'doc_title'): '근거 문서 제목', ('recommend_log', 'score'): '적합도(0~100)', ('recommend_log', 'clicked_at'): '처음 연 시각', ('recommend_log', 'adopted_at'): '채택 시각',
    ('scenario', 'id'): '시나리오 ID (S01~)', ('scenario', 'title'): '제목', ('scenario', 'sort_no'): '정렬 순번',
    ('scenario_line', 'id'): '일련번호', ('scenario_line', 'scenario_id'): '시나리오 ID', ('scenario_line', 'seq'): '줄 순번', ('scenario_line', 'text'): '발화',
    ('scenario_phrase', 'phrase'): '표준 문구',
    ('call_record', 'id'): '통화 ID (예: C20261222-AC382F)', ('call_record', 'agent_id'): '상담사 사번', ('call_record', 'call_date'): '통화 일자 (YYYY-MM-DD)',
    ('call_record', 'call_time'): '통화 시각 (HH:MM)', ('call_record', 'scenario_id'): '시연 시나리오 ID(녹취·실통화는 비움)', ('call_record', 'title'): '통화 제목(상담유형 등)',
    ('call_record', 'summary_json'): 'AI Summary(문의·처리·결과) 확정본', ('call_record', 'total'): '확정 총점(100점 환산)', ('call_record', 'grade'): '등급 (S·A·B·C·D)',
    ('call_record', 'seed'): '시연용 과거 통화 여부', ('call_record', 'created_at'): '저장 시각', ('call_record', 'rubric_id'): '채점에 쓴 평가기준 (rubric_set.id)',
    ('call_record', 'rubric_version'): '채점에 쓴 평가기준 버전',
    ('rubric_set', 'id'): '평가기준 ID', ('rubric_set', 'name'): '이름', ('rubric_set', 'descr'): '설명', ('rubric_set', 'is_default'): '기본 평가기준 여부',
    ('rubric_set', 'version'): '현재 버전', ('rubric_set', 'json'): '항목·배점·평가 방식·합격 기준(JSON)', ('rubric_set', 'updated_at'): '수정 시각',
    ('rubric_version', 'id'): '일련번호', ('rubric_version', 'set_id'): '평가기준 ID (rubric_set.id)', ('rubric_version', 'version'): '버전',
    ('rubric_version', 'json'): '그 버전의 평가기준(JSON)', ('rubric_version', 'updated_by'): '수정자 사번', ('rubric_version', 'memo'): '변경 메모', ('rubric_version', 'at'): '저장 시각',
    ('coaching', 'id'): '일련번호', ('coaching', 'agent_id'): '대상 상담사 사번', ('coaching', 'coach_id'): '코칭 담당 사번', ('coaching', 'call_id'): '근거 통화 ID',
    ('coaching', 'item_id'): '근거 평가 항목 ID', ('coaching', 'title'): '과제 제목', ('coaching', 'note'): '코칭 내용', ('coaching', 'due'): '기한 (YYYY-MM-DD)',
    ('coaching', 'status'): 'open · ack · done', ('coaching', 'agent_comment'): '상담사 의견', ('coaching', 'result'): '완료 결과',
    ('coaching', 'created_at'): '등록 시각', ('coaching', 'ack_at'): '상담사 확인 시각', ('coaching', 'done_at'): '완료 시각',
    ('coach_ack', 'id'): '상담사·일자 키', ('coach_ack', 'agent_id'): '상담사 사번', ('coach_ack', 'ack_day'): '확인 일자', ('coach_ack', 'ack_at'): '확인 시각', ('coach_ack', 'created_at'): '저장 시각',
    ('engine_link', 'k'): '설정 키 (아래 키 목록)', ('engine_link', 'v'): '값 (API Key 는 화면·API 에서 가려서 보여 줌)',
    ('engine_link', 'updated_at'): '수정 시각', ('engine_link', 'updated_by'): '수정자 사번',
}
# 스냅숏 표(V7)는 원래 표와 같은 컬럼 설명
for (_t, _c), _v in list(DESC.items()):
    if _t in ('kms_doc', 'consult_type'): DESC.setdefault((_t.replace('kms_doc', 'kms_baseline').replace('consult_type', 'consult_type_baseline'), _c), _v)
ENGINE_KEYS = [
    ('poc.base_url', 'POC 연동 서버 주소 (https://…)'), ('poc.api_key', 'X-API-Key (웹 전용 키)'),
    ('poc.stt', 'STT(WS /v1/stt) 사용'), ('poc.classify', '상담유형 분류(/v1/classify) 사용'), ('poc.summarize', '요약(/v1/summarize) 사용'),
    ('poc.sample_rate', 'STT 샘플레이트'), ('poc.customer_channel', '스테레오 녹취의 고객 채널'), ('poc.top_k', '분류 후보 개수'),
    ('poc.classify_ms', '분류 시간 제한(ms)'), ('poc.summarize_ms', '요약 시간 제한(ms)'),
    ('qa.base_url', 'AI QA 채점 서버(AutoQA) 주소'), ('qa.enabled', 'AutoQA 사용'), ('qa.timeout_ms', 'AutoQA 시간 제한(ms)'),
]

def rows():
    t, order, ix = parse()
    seen = [n for _, ns in AREA for n in ns]
    missing = [n for n in order if n not in seen]
    assert not missing, f'AREA 에 없는 테이블: {missing}'
    out = []
    for area, ns in AREA:
        for n in ns:
            tb = t[n]
            for c in tb['cols']:
                d = c['comment'] or DESC.get((n, c['name']), '')
                out.append(dict(area=area, table=n, tdesc=TDESC[n], col=c['name'], type=c['type'], pk='PK' if c['name'] in tb['pk'] else '',
                                nn='Y' if c['nn'] else '', default=c['default'], desc=d, ver=c['ver']))
    return t, ix, out

def md(t, ix, out):
    L = ['# 테이블 정의서', '',
         '`tools/dbdoc/gen.py` 가 Flyway DDL(`backend/src/main/resources/db/migration/V*.sql`)에서 만든 문서입니다. 스키마를 바꾸면 다시 돌립니다. 테이블 개요·시드·연결은 [database.md](database.md)에 있습니다.', '',
         f'테이블 {len(t)}개 · 컬럼 {len(out)}개 · 인덱스 {len(ix)}개 (V1~V{max(int(r["ver"][1:]) for r in out)}). 형식은 PostgreSQL 16 기준이고, PC 데모는 같은 SQL 을 H2(PostgreSQL 모드)로 돌립니다.', '',
         '## 목록', '', '| 영역 | 테이블 | 설명 | 컬럼 수 | 추가 |', '|---|---|---|---|---|']
    for area, ns in AREA:
        for n in ns:
            L.append(f'| {area} | `{n}` | {TDESC[n]} | {len(t[n]["cols"])} | {t[n]["ver"]} |')
    for area, ns in AREA:
        L += ['', f'## {area}']
        for n in ns:
            L += ['', f'### {n} · {TDESC[n]}', '', '| 컬럼 | 형식 | PK | NOT NULL | 기본값 | 설명 |', '|---|---|---|---|---|---|']
            for r in out:
                if r['table'] == n:
                    ver = f' ({r["ver"]} 추가)' if r['ver'] != t[n]['ver'] else ''
                    L.append(f'| `{r["col"]}` | {r["type"]} | {r["pk"]} | {r["nn"]} | {r["default"]} | {r["desc"].replace("|", chr(92) + "|")}{ver} |')
            ii = [i for i in ix if i['table'] == n]
            if ii:
                L += ['', '인덱스: ' + ', '.join(f'`{i["name"]}` ({i["cols"]}{", 유일" if i["unique"] else ""})' for i in ii)]
            if n == 'engine_link':
                L += ['', '| 키 | 내용 |', '|---|---|'] + [f'| `{k}` | {v} |' for k, v in ENGINE_KEYS]
    return '\n'.join(L) + '\n'

def xlsx(path, t, ix, out):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    wb = Workbook(); H = Font(bold=True, color='FFFFFF'); F = PatternFill('solid', fgColor='363635')
    def sheet(ws, head, data, widths):
        ws.append(head)
        for c in ws[1]: c.font = H; c.fill = F
        for r in data: ws.append(r)
        for i, w in enumerate(widths): ws.column_dimensions[chr(65 + i)].width = w
        ws.freeze_panes = 'A2'
    ws = wb.active; ws.title = '테이블 목록'
    sheet(ws, ['영역', '테이블', '설명', '컬럼 수', '추가 버전'], [[a, n, TDESC[n], len(t[n]['cols']), t[n]['ver']] for a, ns in AREA for n in ns], [18, 22, 40, 10, 10])
    sheet(wb.create_sheet('컬럼 정의'), ['영역', '테이블', '컬럼', '형식', 'PK', 'NOT NULL', '기본값', '설명', '추가 버전'],
          [[r['area'], r['table'], r['col'], r['type'], r['pk'], r['nn'], r['default'], r['desc'], r['ver']] for r in out], [16, 20, 18, 26, 6, 10, 10, 60, 10])
    sheet(wb.create_sheet('인덱스'), ['테이블', '인덱스', '컬럼', '유일', '추가 버전'], [[i['table'], i['name'], i['cols'], 'Y' if i['unique'] else '', i['ver']] for i in ix], [20, 26, 26, 8, 10])
    sheet(wb.create_sheet('엔진 연동 키'), ['키', '내용'], [list(x) for x in ENGINE_KEYS], [24, 50])
    wb.save(path)

if __name__ == '__main__':
    t, ix, out = rows()
    blank = [(r['table'], r['col']) for r in out if not r['desc']]
    if blank: print('설명 없는 컬럼:', blank)
    open(os.path.join(ROOT, 'docs/table-definitions.md'), 'w', encoding='utf-8').write(md(t, ix, out))
    if len(sys.argv) > 1: xlsx(sys.argv[1], t, ix, out)
    print(f'tables {len(t)} columns {len(out)} indexes {len(ix)}')
