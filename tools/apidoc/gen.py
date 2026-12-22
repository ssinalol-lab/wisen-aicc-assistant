#!/usr/bin/env python3
"""API 명세서·OpenAPI 생성기.

실행 중인 백엔드(기본 http://localhost:8080, 시연 데이터)에 실제 요청을 보내 응답 예시를 모으고,
springdoc 이 만든 OpenAPI(/v3/api-docs/app, /v3/api-docs/engine)에 예시를 넣어
docs/openapi/*.yaml 과 docs/api-reference.md 를 다시 만든다.

  python3 tools/apidoc/gen.py [base]            # 서버는 WISEN_AI_MODE=remote, WISEN_AI_BASE_URL=http://localhost:8080/engine-api 권장
  node tools/apidoc/stomp-capture.mjs > /tmp/events.json 를 먼저 돌리면 STOMP 이벤트 예시도 넣는다 (EVENTS 환경 변수).

시연 데이터를 바꾸는 요청(등록·삭제)은 만든 것을 다시 지우는 순서로 보낸다. 운영 서버에 돌리지 않는다.
"""
import copy, io, json, os, re, sys, urllib.request, urllib.error, uuid, datetime

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080').rstrip('/')
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.dirname(__file__))
import yaml  # PyYAML

QA, AG, ADM = 'M0101', 'A1021', None  # QA 담당자, 상담사; ADM 은 아래에서 찾음


def req(method, path, user=QA, body=None, query=None, form=None, files=None, raw=False, headers=None):
    url = BASE + path + (('?' + '&'.join(f'{k}={urllib.parse.quote(str(v))}' for k, v in query.items())) if query else '')
    h = {'X-User-Id': user} if user else {}
    h.update(headers or {})
    data = None
    if files or form:
        bnd = uuid.uuid4().hex; b = io.BytesIO()
        for k, v in (form or {}).items(): b.write(f'--{bnd}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
        for k, (fn, content, ct) in (files or {}).items():
            b.write(f'--{bnd}\r\nContent-Disposition: form-data; name="{k}"; filename="{fn}"\r\nContent-Type: {ct}\r\n\r\n'.encode()); b.write(content); b.write(b'\r\n')
        b.write(f'--{bnd}--\r\n'.encode()); data = b.getvalue(); h['Content-Type'] = 'multipart/form-data; boundary=' + bnd
    elif body is not None:
        data = json.dumps(body, ensure_ascii=False).encode(); h['Content-Type'] = 'application/json'
    r = urllib.request.Request(url, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as f:
            c = f.read(); st = f.status; ct = f.headers.get('Content-Type', '')
    except urllib.error.HTTPError as e:
        c = e.read(); st = e.code; ct = e.headers.get('Content-Type', '')
    if raw: return st, c, ct
    try: return st, json.loads(c) if c else None
    except Exception: return st, c.decode('utf-8', 'replace')[:200]


import urllib.parse


def trim(v, depth=0):
    """예시를 읽을 만한 크기로 줄인다: 배열은 앞 1~2개, 깊은 객체는 생략, 긴 문자열은 120자."""
    if isinstance(v, list):
        keep = 2 if depth == 0 else 1
        if len(v) > keep + 1: return [trim(x, depth + 1) for x in v[:keep]] + [f'… 외 {len(v) - keep}건']
        return [trim(x, depth + 1) for x in v]
    if isinstance(v, dict):
        if depth >= 5: return '{…}'
        items = list(v.items())
        out = {k: trim(x, depth + 1) for k, x in items[:30]}
        if len(items) > 30: out['…'] = f'외 {len(items) - 30}개 필드'
        return out
    if isinstance(v, str) and len(v) > 120: return v[:120] + '…'
    return v


EX = {}   # (METHOD, openapi path) -> {req, res, status, note}


def ex(method, tpl, path=None, note=None, **kw):
    st, res = req(method, path or tpl, **kw)
    body = kw.get('body')
    q = kw.get('query'); form = kw.get('form'); files = kw.get('files')
    r = {'status': st, 'res': trim(res) if res is not None else None}
    if body is not None: r['req'] = trim(body)
    if q: r['query'] = q
    if form or files: r['form'] = {**(form or {}), **{k: f'@{v[0]}' for k, v in (files or {}).items()}}
    if note: r['note'] = note
    r['path'] = path or tpl
    EX.setdefault((method, tpl), r)
    return res


def collect():
    global ADM
    st, accts = req('GET', '/api/v1/accounts', user=None)
    ADM = next(a['id'] for a in accts if a['role'] == 'admin')
    # 계정
    ex('GET', '/api/v1/accounts', user=None)
    ex('GET', '/api/v1/me', user=AG)
    ex('GET', '/api/v1/admin/users', user=ADM)
    u = next(a for a in accts if a['id'] == AG)
    ex('PUT', '/api/v1/admin/users/{id}', f'/api/v1/admin/users/{AG}', user=ADM, body={'name': u['name'], 'team': u['team'], 'role': u['role'], 'active': True})
    EX[('POST', '/api/v1/admin/users')] = {'status': 200, 'path': '/api/v1/admin/users', 'req': {'id': 'A1099', 'name': '홍상담', 'team': '복지몰 1팀', 'role': 'agent', 'active': True},
                                           'res': '응답은 PUT /admin/users/{id} 와 같은 사용자 한 건', 'note': '시연 데이터에 사용자가 남으므로 예시는 실행하지 않음'}
    st, roles = req('GET', '/api/v1/admin/roles', user=ADM)
    ex('GET', '/api/v1/admin/roles', user=ADM)
    lead = roles.get('perms', roles).get('lead') if isinstance(roles, dict) else None
    ex('PUT', '/api/v1/admin/roles/{role}', '/api/v1/admin/roles/lead', user=ADM, body={'features': lead or ['console', 'coach']})
    # 상담 지원
    ex('GET', '/api/v1/scenarios', user=AG)
    snap = ex('POST', '/api/v1/calls', user=AG, body={'scenarioId': 'S01', 'variants': []},
              note='variants: 시연 응대 품질. 비우거나 생략하면 모범 응대. noGreet(첫인사 생략)·noVerify(본인 확인 생략)·noEmpathy(공감 표현 생략)·ban(금칙어)·pii(개인정보 낭독)·noClose(끝인사 생략)·dropCond(조건 안내 누락)·vague(모호한 안내). 고른 값은 snapshot.ops 와 통화 기록에 남고, AI QA 감점으로 이어진다')
    cid = snap['callId']
    ex('POST', '/api/v1/calls/{id}:step', f'/api/v1/calls/{cid}:step', user=AG)
    ex('POST', '/api/v1/calls/{id}/utterance', f'/api/v1/calls/{cid}/utterance', user=AG, body={'r': 'c', 't': '앱 로그인이 안 되는데 비밀번호를 여러 번 틀렸어요'})
    ex('POST', '/api/v1/calls/{id}:play', f'/api/v1/calls/{cid}:play', user=AG, body={'speed': 0})
    ex('POST', '/api/v1/calls/{id}:pause', f'/api/v1/calls/{cid}:pause', user=AG)
    ex('POST', '/api/v1/calls/{id}/feedback', f'/api/v1/calls/{cid}/feedback', user=AG, body={'kmsNo': 54, 'vote': 1})
    ex('PUT', '/api/v1/calls/{id}/classification', f'/api/v1/calls/{cid}/classification', user=AG, body={'code': 'CT2000201'}, note='code 를 null 로 보내면 AI 자동 분류로 되돌림. 이후 analysis.classification.selected 에 반영되고, 통화 종료 시 요약·CCAP consultType(by=agent)이 이 유형을 따름')
    ex('POST', '/api/v1/calls/{id}:end', f'/api/v1/calls/{cid}:end', user=AG)
    import time; time.sleep(2.5)
    ex('GET', '/api/v1/calls/{id}/snapshot', f'/api/v1/calls/{cid}/snapshot', user=AG)
    ex('PUT', '/api/v1/calls/{id}/summary', f'/api/v1/calls/{cid}/summary', user=AG, body={'inquiry': '앱 로그인 실패 (비밀번호 오류 횟수 초과)', 'action': '본인 확인 후 비밀번호 초기화 안내', 'result': '고객이 재설정 후 로그인 확인'})
    ex('GET', '/api/v1/calls/{id}/ccap-preview', f'/api/v1/calls/{cid}/ccap-preview', user=AG)
    # Agent Assist 추천 (12/18 질의답변 SFR-029: FAQ·업무지식·스크립트·NBA·근거·이력)
    ex('POST', '/api/v1/calls/{id}/recommend-events', f'/api/v1/calls/{cid}/recommend-events', user=AG, body={'kind': 'doc', 'ref': '54', 'action': 'adopt'},
       note='open = 원문·근거 문서 열기(clicked), adopt = 상담에 활용·복사·처리 완료(adopted), unadopt = 채택 취소, vote = 적합 ±1. 화면에 처음 보인 추천만 이력에 있음')
    ex('GET', '/api/v1/calls/{id}/recommend-logs', f'/api/v1/calls/{cid}/recommend-logs', user=AG)
    ex('GET', '/api/v1/assist/scripts', user=ADM)
    ex('GET', '/api/v1/assist/nba-rules', user=ADM)
    ex('POST', '/api/v1/assist/preview', user=ADM, body={'code': 'CT1700401', 'text': '주문한 지 4일 됐는데 아직 출고가 안 됐어요. 보상 되나요?', 'neg': True})
    ex('GET', '/api/v1/assist/recommend-logs', user=ADM, query={'kind': 'nba', 'limit': 5})
    ex('GET', '/api/v1/assist/recommend-stats', user=ADM, query={'days': 30})
    sc = req('POST', '/api/v1/assist/scripts', user=ADM, body={'stage': 'guide', 'codes': 'CT1700401', 'title': '예시 스크립트', 'body': '{상담사}입니다. 예시 안내 문구입니다.', 'keywords': '예시', 'sortNo': 99, 'active': True})[1]
    EX[('POST', '/api/v1/assist/scripts')] = {'status': 200, 'path': '/api/v1/assist/scripts', 'req': {'stage': 'guide', 'codes': 'CT1700401', 'title': '예시 스크립트', 'body': '{상담사}입니다. 예시 안내 문구입니다.', 'keywords': '예시', 'kmsNo': 10, 'sortNo': 99, 'active': True}, 'res': trim(sc),
        'note': 'stage = open 첫인사·verify 본인확인·empathy 공감·guide 안내·hold 대기·close 마무리. codes 는 유형 코드 접두어(쉼표), 비우면 모든 유형. {상담사} 는 상담사 이름으로 바뀜'}
    if isinstance(sc, dict) and sc.get('id'):
        ex('PUT', '/api/v1/assist/scripts/{id}', f"/api/v1/assist/scripts/{sc['id']}", user=ADM, body={**sc, 'title': '예시 스크립트(수정)'})
        ex('DELETE', '/api/v1/assist/scripts/{id}', f"/api/v1/assist/scripts/{sc['id']}", user=ADM)
    rl = req('POST', '/api/v1/assist/nba-rules', user=ADM, body={'codes': 'CT1700401', 'cond': 'keyword', 'keywords': '예시', 'action': '예시 룰', 'category': '확인', 'priority': 99, 'active': True})[1]
    EX[('POST', '/api/v1/assist/nba-rules')] = {'status': 200, 'path': '/api/v1/assist/nba-rules', 'req': {'codes': 'CT1700401', 'cond': 'keyword', 'keywords': '보상|적립금', 'action': '주문완료일 + 영업일 2일 경과 확인', 'category': '확인', 'kmsNo': 10, 'priority': 10, 'active': True}, 'res': trim(rl),
        'note': 'cond = always(유형이 맞으면 항상)·keyword(고객 발화 키워드, | 구분)·neg(고객 부정 감정). category = 확인·처리·안내·이관·후속. priority 작을수록 먼저, 통화마다 최대 4건'}
    if isinstance(rl, dict) and rl.get('id'):
        ex('PUT', '/api/v1/assist/nba-rules/{id}', f"/api/v1/assist/nba-rules/{rl['id']}", user=ADM, body={**rl, 'action': '예시 룰(수정)'})
        ex('DELETE', '/api/v1/assist/nba-rules/{id}', f"/api/v1/assist/nba-rules/{rl['id']}", user=ADM)
    tk = ex('POST', '/api/v1/auth/sso-ticket', user=AG, note='통합 어드민·CCAP 가 AI Assist 새 창을 열기 직전에 받는다. 60초·1회용. 운영은 SAML 2.0 + AD SSO 와 연결')
    if isinstance(tk, dict) and tk.get('ticket'):
        ex('POST', '/api/v1/auth/sso', user=None, body={'ticket': tk['ticket']}, note='AI Assist 창(/embed?sso=…)이 티켓을 사용자로 바꾼다. 다시 쓰거나 만료되면 400')
    c2 = req('POST', '/api/v1/calls', user=AG, body={'scenarioId': 'NEW'})[1]['callId']
    ex('POST', '/api/v1/calls/{id}/segments:import', f'/api/v1/calls/{c2}/segments:import', user=AG,
       body={'text': '고객: 주문한 지 4일 됐는데 아직 출고가 안 됐어요\n상담사: 불편을 드려 죄송합니다. 주문 내역 확인해 드리겠습니다.'})
    # STT
    wav = open(os.environ.get('WAV', '/tmp/rec/call_stereo.wav'), 'rb').read()
    c3 = req('POST', '/api/v1/calls', user=AG, body={'scenarioId': 'S01'})[1]['callId']
    ex('POST', '/api/v1/calls/{id}/recording', f'/api/v1/calls/{c3}/recording', user=AG, form={'speed': '4'}, files={'file': ('call.wav', wav, 'audio/wav')})
    ex('POST', '/api/v1/calls/{id}/recording:stop', f'/api/v1/calls/{c3}/recording:stop', user=AG)
    ex('POST', '/api/v1/ingest/stt/{callId}/segments', f'/api/v1/ingest/stt/{c2}/segments', user=None,
       body={'speaker': 'customer', 'text': '네 그럼 보상 신청은 어떻게 하나요', 'is_final': True, 'start_ms': 12400, 'end_ms': 14100, 'confidence': 0.91, 'sentiment': 'NEUTRAL'}, headers={'X-Engine-Token': 'demo-token'})
    # 지식
    ex('GET', '/api/v1/kms/search', user=AG, query={'q': '출고지연 보상', 'topK': 3})
    ex('GET', '/api/v1/kms', user=AG, query={'code': 'CT1300401'})
    ex('GET', '/api/v1/kms/{n}', '/api/v1/kms/10', user=AG)
    new = ex('POST', '/api/v1/kms', body={'title': '[예시] 문서 등록 시험', 'answer': '예시 답변입니다.', 'code': 'CT1300401', 'channel': '복지몰', 'conflict': ''})
    n = new.get('n') if isinstance(new, dict) else None
    if n:
        ex('PUT', '/api/v1/kms/{n}', f'/api/v1/kms/{n}', body={'title': '[예시] 문서 수정 시험', 'answer': '수정한 답변입니다.', 'code': 'CT1300401', 'channel': '복지몰', 'conflict': ''})
        ex('DELETE', '/api/v1/kms/{n}', f'/api/v1/kms/{n}')
    ex('POST', '/api/v1/kms/{n}:revert', '/api/v1/kms/10:revert')
    st, xlsx, ct = req('GET', '/api/v1/kms:export', raw=True)
    EX[('GET', '/api/v1/kms:export')] = {'status': st, 'path': '/api/v1/kms:export', 'res': f'(파일) {ct}, {len(xlsx):,} bytes. Content-Disposition: attachment; filename=kms.csv. 첫 줄 머리글 다음 KMS 한 건이 한 줄'}
    pv = ex('POST', '/api/v1/import:preview', form={'kind': 'kms'}, files={'file': ('kms.csv', xlsx, 'text/csv')})
    if isinstance(pv, dict) and pv.get('id'): ex('POST', '/api/v1/import/{id}:apply', f"/api/v1/import/{pv['id']}:apply")
    ex('GET', '/api/v1/consult-types', user=AG)
    ex('POST', '/api/v1/consult-types', body={'code': 'CT9999901', 'large': '예시', 'middle': '예시', 'small': '예시 유형'})
    ex('PUT', '/api/v1/consult-types/{code}', '/api/v1/consult-types/CT9999901', body={'large': '예시', 'middle': '예시', 'small': '예시 유형 (수정)'})
    ex('DELETE', '/api/v1/consult-types/{code}', '/api/v1/consult-types/CT9999901')
    ex('GET', '/api/v1/kms/baseline')
    ex('POST', '/api/v1/kms:restore-baseline')
    s = ex('GET', '/api/v1/search/settings')
    st, sraw = req('GET', '/api/v1/search/settings')
    ex('PUT', '/api/v1/search/settings', body={k: sraw[k] for k in ['alpha', 'topk', 'minScore', 'synonyms', 'terms']})
    ex('GET', '/api/v1/search/index')
    ex('POST', '/api/v1/search/index:rebuild')
    ex('GET', '/api/v1/search/feedback')
    EX[('DELETE', '/api/v1/search/feedback')] = {'status': 200, 'path': '/api/v1/search/feedback', 'res': None, 'note': '본문 없음 (200). 예시는 실행하지 않음'}
    ex('GET', '/api/v1/audit-logs', query={'target': 'kms'})
    # 품질
    st, rows = req('GET', '/api/v1/qa/results')
    rid = next(r['id'] for r in rows if r['agentId'] == AG)
    ex('GET', '/api/v1/qa/results', query={'agentId': AG})
    ex('GET', '/api/v1/qa/stats')
    ex('GET', '/api/v1/qa/results/{id}', f'/api/v1/qa/results/{rid}')
    st, det = req('GET', f'/api/v1/qa/results/{rid}')
    it = det['items'][1]['id']
    ex('POST', '/api/v1/qa/results/{id}/review', f'/api/v1/qa/results/{rid}/review', body={'adjust': {it: det['items'][1]['w']}, 'memo': '공감 표현 확인, 만점 조정'})
    ex('POST', '/api/v1/qa/results/{id}/review:undo', f'/api/v1/qa/results/{rid}/review:undo')
    ex('POST', '/api/v1/qa/results/{id}/appeal', f'/api/v1/qa/results/{rid}/appeal', user=AG, body={'reason': '본인 확인은 통화 앞부분에서 했습니다'})
    st, sets = req('GET', '/api/v1/rubrics')
    other = next((x['id'] for x in sets['list'] if x['id'] != sets['def']), sets['def'])
    ex('POST', '/api/v1/qa/results/{id}/alt-score', f'/api/v1/qa/results/{rid}/alt-score', body={'rubricId': other})
    ex('POST', '/api/v1/qa/results/{id}/llm', f'/api/v1/qa/results/{rid}/llm', note='AI QA 채점 서버(WISEN_AI_QA_BASE_URL), AI 엔진(WISEN_AI_MODE=remote) 또는 sLLM 중 하나가 연결돼 있어야 함. 없으면 400')
    ex('GET', '/api/v1/qa/weak-items', user=AG, query={'agentId': AG})
    ex('GET', '/api/v1/dashboards/me', user=AG)
    # 평가기준
    ex('GET', '/api/v1/rubrics')
    ex('GET', '/api/v1/rubrics/defaults')
    ex('GET', '/api/v1/rubrics/default')
    ex('GET', '/api/v1/rubrics/mine', user=AG)
    ex('GET', '/api/v1/rubrics/{id}/versions', f"/api/v1/rubrics/{sets['def']}/versions")
    ex('GET', '/api/v1/rubrics/{id}/versions/{v}', f"/api/v1/rubrics/{sets['def']}/versions/1")
    ns = ex('POST', '/api/v1/rubrics', body={'name': '예시 루브릭', 'desc': 'API 명세 예시', 'copyFrom': sets['def']})
    nid = (ns.get('set') or {}).get('id') if isinstance(ns, dict) else None
    if not nid:
        st, s2 = req('GET', '/api/v1/rubrics'); nid = next((x['id'] for x in s2['list'] if x['name'] == '예시 루브릭'), None)
    if nid:
        ex('PUT', '/api/v1/rubrics/{id}/meta', f'/api/v1/rubrics/{nid}/meta', body={'name': '예시 루브릭', 'desc': '이름·설명 변경 예시'})
        ex('PUT', '/api/v1/rubrics/{id}/teams', f'/api/v1/rubrics/{nid}/teams', body={'teams': []})
        st, rb = req('GET', f'/api/v1/rubrics/{nid}/versions/1')
        if st != 200: st, rb = req('GET', '/api/v1/rubrics/defaults')
        ex('PUT', '/api/v1/rubrics/{id}', f'/api/v1/rubrics/{nid}', body={'rubric': rb, 'memo': '판정 기준 조정'})
        EX[('POST', '/api/v1/rubrics/{id}/default')] = {'status': 200, 'path': '/api/v1/rubrics/{id}/default', 'res': '응답은 GET /rubrics 와 같은 세트 목록', 'note': '기본 루브릭이 바뀌므로 예시는 실행하지 않음'}
        ex('DELETE', '/api/v1/rubrics/{id}', f'/api/v1/rubrics/{nid}')
    st, rb0 = req('GET', '/api/v1/rubrics/defaults')
    ex('POST', '/api/v1/rubrics/test', body={'rubric': rb0, 'scenarioId': 'S01', 'variants': ['noVerify']})
    ex('POST', '/api/v1/rubrics/rescore')
    # 코칭
    ex('GET', '/api/v1/coachings/acks')
    ex('POST', '/api/v1/coachings/acks', user=AG, body={'day': datetime.date.today().isoformat()})
    co = ex('POST', '/api/v1/coachings', body={'agentId': AG, 'callId': rid, 'itemId': 'empathy', 'title': '공감 표현 연습', 'note': '고객 불편 직후 공감 한 문장', 'due': (datetime.date.today() + datetime.timedelta(days=7)).isoformat()})
    ex('GET', '/api/v1/coachings', query={'agentId': AG})
    if isinstance(co, dict) and co.get('id'):
        ex('POST', '/api/v1/coachings/{id}:ack', f"/api/v1/coachings/{co['id']}:ack", user=AG, body={'comment': '확인했습니다'})
        ex('POST', '/api/v1/coachings/{id}:done', f"/api/v1/coachings/{co['id']}:done", body={'result': '다음 통화부터 이행 확인'})
    # 시나리오
    ex('GET', '/api/v1/admin/scenarios')
    ex('GET', '/api/v1/admin/scenarios/{id}', '/api/v1/admin/scenarios/S01')
    txt = '상담사: 감사합니다. 이지웰 고객센터입니다.\n고객: 포인트 사용 기간이 궁금해요.\n상담사: 확인해 드리겠습니다.'
    ex('POST', '/api/v1/admin/scenarios/parse', body={'text': txt})
    ex('POST', '/api/v1/admin/scenarios', body={'id': 'S90', 'title': '예시 시나리오', 'text': txt})
    ex('PUT', '/api/v1/admin/scenarios/{id}', '/api/v1/admin/scenarios/S90', body={'title': '예시 시나리오 (수정)', 'text': txt})
    ex('DELETE', '/api/v1/admin/scenarios/{id}', '/api/v1/admin/scenarios/S90')
    # 시스템·엔진
    ex('GET', '/api/v1/system/status')
    ex('GET', '/api/v1/system/interfaces')
    ex('GET', '/api/v1/system/engines')
    ex('GET', '/api/v1/admin/engine-link', user='S0001')
    # 키워드·마스킹
    ex('GET', '/api/v1/keywords', user=ADM)
    ex('GET', '/api/v1/keywords/effective', user=ADM)
    ex('GET', '/api/v1/keywords/stt-vocabulary', user=ADM)
    kw = ex('POST', '/api/v1/keywords', user=ADM, body={'word': '이지체크', 'kind': 'term', 'category': '복지 서비스', 'display': '', 'stt': True, 'active': True, 'memo': '예시'})
    if isinstance(kw, dict) and kw.get('id'):
        ex('PUT', '/api/v1/keywords/{id}', f"/api/v1/keywords/{kw['id']}", user=ADM, body={**kw, 'memo': '예시(수정)'})
        ex('DELETE', '/api/v1/keywords/{id}', f"/api/v1/keywords/{kw['id']}", user=ADM)
    bk = ex('POST', '/api/v1/keywords:bulk', user=ADM, body={'kind': 'stop', 'words': '문의드려요, 네네', 'category': '자동 추출 제외'})
    for k in req('GET', '/api/v1/keywords', user=ADM)[1]:
        if k['word'] in ('문의드려요', '네네') and k['kind'] == 'stop': req('DELETE', f"/api/v1/keywords/{k['id']}", user=ADM)
    ex('GET', '/api/v1/admin/mask-rules', user=ADM)
    ex('POST', '/api/v1/admin/mask-rules/test', user=ADM, body={'text': '주민번호 900101-1234567, 카드 1234-5678-9012-3456, 연락처 010-1234-5678 입니다'})
    mr = ex('POST', '/api/v1/admin/mask-rules', user=ADM, body={'name': '회원번호', 'pattern': '(EZ)\\d{8}', 'replacement': '$1********', 'sample': '회원번호 EZ12345678', 'sortNo': 5, 'qaPii': True, 'active': True, 'memo': '예시'})
    if isinstance(mr, dict) and mr.get('id'):
        ex('PUT', '/api/v1/admin/mask-rules/{id}', f"/api/v1/admin/mask-rules/{mr['id']}", user=ADM, body={**mr, 'memo': '예시(수정)'})
        ex('DELETE', '/api/v1/admin/mask-rules/{id}', f"/api/v1/admin/mask-rules/{mr['id']}", user=ADM)
    job = ex('POST', '/api/v1/admin/kms-index', body={'kms_nos': [10, 54], 'force': False})
    time.sleep(1)
    if isinstance(job, dict) and job.get('job_id'): ex('GET', '/api/v1/admin/kms-index/{jobId}', f"/api/v1/admin/kms-index/{job['job_id']}")
    # 오류 예시
    EX[('ERR', 'forbidden')] = {'res': req('POST', '/api/v1/rubrics/rescore', user=AG)[1], 'status': 403}
    EX[('ERR', 'notfound')] = {'res': req('GET', '/api/v1/calls/NOPE/snapshot', user=AG)[1], 'status': 404}
    EX[('ERR', 'bad')] = {'res': req('POST', f'/api/v1/calls/{c2}/utterance', user=AG, body={'r': 'c', 't': ''})[1], 'status': 400}


ENG = {}


def collect_engine():
    H = [{'agent': '감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?'}, {'customer': '주문한 지 4일 됐는데 아직 출고가 안 됐어요. 보상 받을 수 있나요?'}]
    cid = 'C20261217-DOC001'

    def e(method, tpl, path=None, body=None):
        st, res = req(method, '/engine-api' + (path or tpl), user=None, body=body)
        ENG[(method, tpl)] = {'status': st, 'req': trim(body) if body is not None else None, 'res': trim(res)}
        return res
    ta = e('POST', '/ta/analyze', body={'conversation_id': cid, 'history': H, 'with_candidates': True})
    code = ((ta or {}).get('category') or {}).get('code') or 'CT1100101'
    cn = H[-1]['customer']
    rec = e('POST', '/assist/recommend', body={'conversation_id': cid, 'cntnt': cn, 'history': H, 'type_code': code, 'top_k': 3})
    nos = [s.get('kms_no') for s in (rec or {}).get('sources', [])][:3] or [10]
    e('POST', '/assist/answer', body={'conversation_id': cid, 'cntnt': cn, 'history': H, 'kms_nos': nos})
    H2 = H + [{'agent': '불편을 드려 죄송합니다. 주문 완료 후 2영업일이 지나 출고지연 보상 신청이 가능합니다.'}, {'customer': '네 그럼 신청할게요. 감사합니다.'}, {'agent': '더 궁금하신 점 있으신가요? 감사합니다. 좋은 하루 되세요.'}]
    e('POST', '/summary/consult', body={'conversation_id': cid, 'history': H2, 'kms_refs': nos})
    e('POST', '/qa/score', body={'conversation_id': cid, 'history': H2, 'rubric': {'id': 'ksqi', 'version': 3, 'items': [
        {'id': 'greet', 'area': '맞이인사', 'name': '첫인사 (인사·소속·이름)', 'weight': 10, 'method': 'kw_all', 'scope': 'first', 'scope_count': 1, 'keywords': '감사합니다|안녕하세요\n이지웰|고객센터\n상담사', 'tip': '', 'critical': False},
        {'id': 'empathy', 'area': '상담태도', 'name': '공감·쿠션 표현', 'weight': 10, 'method': 'kw_any', 'scope': 'all', 'scope_count': 1, 'keywords': '불편을 드려|죄송합니다|많이 불편', 'tip': '', 'critical': False},
        {'id': 'close', 'area': '종료태도', 'name': '추가 문의 확인·끝인사', 'weight': 10, 'method': 'kw_all', 'scope': 'last', 'scope_count': 2, 'keywords': '궁금하신|다른 문의\n감사합니다|좋은 하루', 'tip': '', 'critical': False}]},
        'kms_refs': nos, 'rule_scores': [], 'model': None})
    e('POST', '/kms/search', body={'query': '출고지연 보상', 'top_k': 3})
    e('GET', '/kms/{kmsNo}', '/kms/10')
    j = e('POST', '/kms/index', body={'kms_nos': [10], 'force': False})
    import time; time.sleep(1)
    if isinstance(j, dict) and j.get('job_id'): e('GET', '/kms/index/{jobId}', f"/kms/index/{j['job_id']}")
    e('GET', '/health')
    ENG[('ERR', 'CONTENT_REQUIRED')] = {'res': req('POST', '/engine-api/ta/analyze', user=None, body={'conversation_id': cid, 'history': []})[1]}
    ENG[('ERR', 'KMS_NOT_FOUND')] = {'res': req('GET', '/engine-api/kms/99999', user=None)[1]}
    ENG[('ERR', 'VALIDATION_ERROR')] = {'res': req('POST', '/engine-api/qa/score', user=None, body={'conversation_id': cid, 'history': H, 'rubric': {'items': []}})[1]}


# ---------------------------------------------------------------- OpenAPI
def openapi():
    app = json.loads(urllib.request.urlopen(BASE + '/v3/api-docs/app').read())
    eng = json.loads(urllib.request.urlopen(BASE + '/v3/api-docs/engine').read())
    app['info'] = {'title': 'WiseN AICC 어시스턴트 응용 API', 'version': '1.0.0-bmt',
                   'description': '화면(응용 앱·통합 어드민) ↔ WiseN 백엔드 REST API. 실시간 이벤트는 STOMP /ws → /topic/call/{callId}. '
                                  '인증: 시연은 X-User-Id 헤더, 운영은 SSO 액세스 토큰(Authorization: Bearer). 오류 본문 {code, message, traceId}. '
                                  '사람이 읽는 명세는 docs/api-reference.md.'}
    app['servers'] = [{'url': 'http://localhost:8080', 'description': 'PC 데모'}]
    app['tags'] = [{'name': t} for t in TAG_ORDER]  # Swagger UI 에서 업무 순서대로 묶어 보이게
    app.setdefault('components', {}).setdefault('schemas', {})['ApiError'] = {'type': 'object', 'properties': {'code': {'type': 'string', 'example': 'forbidden'}, 'message': {'type': 'string'}, 'traceId': {'type': 'string'}}}
    app['components']['securitySchemes'] = {'demoUser': {'type': 'apiKey', 'in': 'header', 'name': 'X-User-Id', 'description': '시연 계정 ID (예: A1021 상담사, M0101 QA 담당자)'},
                                            'sso': {'type': 'http', 'scheme': 'bearer', 'description': '운영: 발주사 SSO 액세스 토큰'}}
    app['security'] = [{'demoUser': []}, {'sso': []}]
    err = lambda d: {'description': d, 'content': {'application/json': {'schema': {'$ref': '#/components/schemas/ApiError'}}}}
    for p, ops in app['paths'].items():
        for m, o in ops.items():
            x = EX.get((m.upper(), p))
            o.setdefault('responses', {})
            o['responses'].setdefault('400', err('bad_request: 입력 오류')); o['responses'].setdefault('403', err('forbidden: 권한 없음'))
            if '{' in p: o['responses'].setdefault('404', err('not_found: 대상 없음'))
            if not x: continue
            r200 = o['responses'].get('200') or o['responses'].setdefault('200', {'description': 'OK'})
            if isinstance(x.get('res'), (dict, list)):
                for ct in (r200.get('content') or {'application/json': {}}).keys():
                    r200.setdefault('content', {}).setdefault(ct, {})['example'] = x['res']
            if x.get('req') is not None and o.get('requestBody'):
                for ct in o['requestBody'].get('content', {}):
                    o['requestBody']['content'][ct]['example'] = x['req']
    # 엔진: /engine-api 접두어를 빼고 엔진 서버 기준으로
    paths = {}
    order = ['/ta/analyze', '/assist/recommend', '/assist/answer', '/summary/consult', '/qa/score', '/kms/search', '/kms/{kmsNo}', '/kms/index', '/kms/index/{jobId}', '/health']
    for p in order:
        v = eng['paths'].get('/engine-api' + p)
        if v: paths[p] = v
    eng['paths'] = paths
    eng['info'] = {'title': 'WiseN AI 엔진 API (TA·Assist·Summary·QA·KMS)', 'version': '1.0.0-draft',
                   'description': '현대이지웰 BMT Mock API 명세서 1차안과 같은 경로·필드 (snake_case). /qa/score·/health 는 AutoQA 채점 API 명세서 v1.0.0(2026-12-17)과 같고, AI QA 채점 서버를 따로 두면 WISEN_AI_QA_BASE_URL 로 그 서버만 부른다. '
                                  'WiseN 백엔드가 클라이언트(WISEN_AI_MODE=remote, WISEN_AI_BASE_URL). 백엔드 내장 구현은 /engine-api 아래에 같은 계약으로 열려 있음. '
                                  '오류 본문 {"detail":{"error_code","message","conversation_id"}}, sLLM 실패는 HTTP 200 + status=fallback.'}
    eng['servers'] = [{'url': 'http://ai-engine:36061', 'description': 'AI 엔진 서버 (예시)'}, {'url': 'http://localhost:8080/engine-api', 'description': 'WiseN 내장 엔진 (같은 계약)'}]
    sch = eng.setdefault('components', {}).setdefault('schemas', {})
    sch['ErrorDetail'] = {'type': 'object', 'properties': {'error_code': {'type': 'string', 'enum': ['CONTENT_REQUIRED', 'CONTENT_TOO_LONG', 'KMS_NOT_FOUND', 'JOB_NOT_FOUND', 'VALIDATION_ERROR', 'INTERNAL_ERROR']}, 'message': {'type': 'string'}, 'conversation_id': {'type': 'string'}}}
    sch['ErrorBody'] = {'type': 'object', 'properties': {'detail': {'$ref': '#/components/schemas/ErrorDetail'}}}
    eerr = lambda d: {'description': d, 'content': {'application/json': {'schema': {'$ref': '#/components/schemas/ErrorBody'}}}}
    errs = {'/ta/analyze': {'400': 'CONTENT_REQUIRED · CONTENT_TOO_LONG', '422': 'VALIDATION_ERROR'}, '/assist/recommend': {'400': 'CONTENT_REQUIRED', '422': 'VALIDATION_ERROR'},
            '/assist/answer': {'400': 'CONTENT_REQUIRED', '404': 'KMS_NOT_FOUND', '422': 'VALIDATION_ERROR'}, '/summary/consult': {'400': 'CONTENT_REQUIRED · CONTENT_TOO_LONG', '422': 'VALIDATION_ERROR'},
            '/qa/score': {'400': 'CONTENT_REQUIRED · CONTENT_TOO_LONG (history 20,000자)', '404': 'KMS_NOT_FOUND (kms_refs)', '422': 'VALIDATION_ERROR (rubric.items 없음·method 오류)'},
            '/kms/search': {'400': 'CONTENT_REQUIRED', '422': 'VALIDATION_ERROR'}, '/kms/{kmsNo}': {'404': 'KMS_NOT_FOUND'}, '/kms/index': {'422': 'VALIDATION_ERROR'}, '/kms/index/{jobId}': {'404': 'JOB_NOT_FOUND'}}
    for p, ops in eng['paths'].items():
        for m, o in ops.items():
            for c, d in errs.get(p, {}).items(): o['responses'][c] = eerr(d)
            x = ENG.get((m.upper(), p))
            if x:
                for ct in o['responses'].get('200', o['responses'].get('202', {})).get('content', {}): (o['responses'].get('200') or o['responses'].get('202'))['content'][ct]['example'] = x['res']
                if x.get('req') is not None and o.get('requestBody'):
                    for ct in o['requestBody']['content']: o['requestBody']['content'][ct]['example'] = x['req']
    if '/qa/score' in eng['paths']:
        q = eng['paths']['/qa/score']['post']
        q['summary'] = 'AI QA 채점: 루브릭 항목별 점수·사유·근거 발화 (통화 종료 후·재채점)'
        q['description'] = ('AutoQA 채점 API 명세서 v1.0.0 과 같은 계약 (채점 전용 서버는 WISEN_AI_QA_BASE_URL). 통화 종료 후 백엔드가 규칙 채점(rule_scores)과 함께 보낸다. 엔진은 항목별 score(0~weight)·reason·evidence(history 순번)를 돌려준다. '
                            '개인정보(pii)·IPCC 연동 항목은 백엔드가 직접 판정하므로 보내지 않는다. score 가 null 인 항목이 있으면 status=partial. '
                            "keywords 는 줄바꿈(\\n)으로 그룹을, '|' 로 같은 그룹의 대체 표현을 나눈다 (kw_all = 모든 그룹 충족). "
                            'method: kw_all·kw_any·kw_ban·order·kms·cond, scope: all·first·last (scope_count = 범위 발화 수). '
                            '검사 순서: 형식(422) → 발화 유무(400) → 길이 20,000자(400) → 평가 항목 유무(422) → KMS(404). '
                            '보정: score 0.5점 단위·0~weight, evidence 범위 안·중복 제거·오름차순·최대 8개, reason·comment 200자, total = Σscore×100÷Σweight. '
                            'LLM 실패는 200 + status=fallback (백엔드는 쓰지 않고 sLLM 직접 호출·규칙 채점으로 넘어감). 기본 시간 제한 30초(qa-ms).')
    es = eng['components']['schemas']
    if 'TaRequest' in es: es['TaRequest']['properties'].setdefault('with_candidates', {})['description'] = (
        'true 면 candidates 를 confidence 내림차순으로 최소 2개(가능하면 3개) 돌려준다. 앱은 상위 2개를 1·2순위로 보여 주고, 1개만 오면 2순위를 내장 검색 분류로 채워 "보조"로 표시한다')
    if 'TaResponse' in es and 'candidates' in es['TaResponse']['properties']:
        es['TaResponse']['properties']['candidates'].update({'description': '상담유형 후보. confidence(0~100) 내림차순, with_candidates=true 일 때 최소 2개', 'minItems': 2})
    if 'SummaryResponse' in es and 'follow_ups' in es['SummaryResponse']['properties']:
        es['SummaryResponse']['properties']['follow_ups']['description'] = '선택. 상담사가 고객에게 약속한 후속 조치 (예: "판매사 확인 후 내일까지 회신"). 최대 5건. 없으면 백엔드가 규칙으로 뽑는다'
    dump = lambda o, f: open(os.path.join(ROOT, f), 'w').write(yaml.safe_dump(o, allow_unicode=True, sort_keys=False, width=200))
    dump(app, 'docs/openapi/wisen-app-api.yaml'); dump(eng, 'docs/openapi/wisen-ai-engine-api.yaml')
    # Swagger UI 의 "명세서(예시 포함)" 정의: 화면 정적 파일로 함께 배포한다 (/openapi/*.yaml)
    import shutil; os.makedirs(os.path.join(ROOT, 'frontend/public/openapi'), exist_ok=True)
    for f in ('docs/openapi/wisen-app-api.yaml', 'docs/openapi/wisen-ai-engine-api.yaml', 'docs/asyncapi/wisen-stt-stream.yaml'): shutil.copy(os.path.join(ROOT, f), os.path.join(ROOT, 'frontend/public/openapi', os.path.basename(f)))
    return app, eng


# ---------------------------------------------------------------- Markdown
CHANGES = '''**2026-12-22 판 변경점 (2026-12-19 판 대비)**

| 구분 | 변경 |
|---|---|
| 엔진 연동 설정 (POC 연동 서버) | `GET·PUT /api/v1/admin/engine-link`, `POST /api/v1/admin/engine-link/test` 추가. POC 서버(상담 분석 API v1: WS /v1/stt, /v1/classify, /v1/summarize) 주소·API Key·기능별 사용 여부를 화면에서 저장하면 재시작 없이 적용. 키는 끝 4자리만 보여 줌 |
| AI QA 채점 서버 (AutoQA) | 같은 설정에 `qaBaseUrl`·`qa`·`qaMs` (DB `qa.base_url`·`qa.enabled`·`qa.timeout_ms`, 환경 변수보다 우선, 차단기 `autoqa`). `POST /api/v1/admin/engine-link/qa-test` 로 /health 와 예시 /qa/score 확인 |
| Agent Assist 추천 (고객사 12/18 답변, SFR-029) | `/assist/scripts`·`/assist/nba-rules` 등록·수정·삭제, `/assist/preview`, 추천 이력 `/calls/{id}/recommend-events`·`/calls/{id}/recommend-logs`·`/assist/recommend-logs`, 통계 `/assist/recommend-stats`. analysis 이벤트에 `faq`·`scripts`·`nba`, 추천마다 근거 문서·단락 |
| KMS 종류 | kms 응답에 `kind`(faq 질문·답변 쌍 · doc 업무지식), `GET /api/v1/kms?kind=` |
| AI Assist 창 SSO | `POST /api/v1/auth/sso-ticket` (60초·1회용) → `POST /api/v1/auth/sso`. iFrame 대신 별도 창 |
| `:step` | 상담 지원 화면의 [한 줄] 버튼을 없앰. API 는 시험·자동화용으로 남김 |
| 키워드 관리 | `/keywords`(목록·추가·수정·삭제), `/keywords:bulk`, `/keywords/effective`(출처별 적용 업무용어·제외된 후보), `/keywords/stt-vocabulary`(Contact Lens 커스텀 어휘 txt). 업무용어는 `search_setting.terms` 대신 DB `keyword` |
| BMT 원본 복구 | `GET /api/v1/kms/baseline`(원본과 다른 지식·상담유형 번호), `POST /api/v1/kms:restore-baseline`(지식 139건·상담유형 135개 원본으로 복구, AI 엔진 재색인). DB `kms_baseline`·`consult_type_baseline`(V7) |
| AI 엔진 계약 | `DELETE /kms/{kmsNo}`(엔진 색인에서 삭제) 추가. 백엔드가 KMS 등록·수정·삭제·복구 때 엔진 `/kms/index`·`DELETE /kms/{n}`, 상담유형 변경 때 `/kms/sync` 를 부름 |
| 개인정보 마스킹 | `/admin/mask-rules`(목록·추가·수정·삭제, 수정은 sys), `/admin/mask-rules/test`. 전사 마스킹과 AI QA 개인정보 판정이 DB `mask_rule` 규칙을 씀(고객사 Q23 대상 포함 10개) |

**2026-12-19 판 변경점 (2026-12-16 판 대비)**

| 구분 | 변경 |
|---|---|
| 상담유형 상담사 지정 | `PUT /api/v1/calls/{id}/classification` 추가 (code, null 이면 AI 자동). analysis.classification 에 `candidates`(AI 후보 1·2순위, 최대 2개)·`selected`(상담사 확정) 추가. 통화 종료 후 바꿔도 analysis 이벤트와 요약·CCAP `consultType`(by = agent·ai)을 함께 갱신 |
| 상담유형 후보 (엔진) | `/ta/analyze` `with_candidates=true` 면 후보 최소 2개(confidence 내림차순). 1개만 오면 2순위를 내장 분류로 채우고 `aux: true` |
| 시연 응대 품질 | `POST /api/v1/calls` 에 `variants` (noGreet·noVerify·noEmpathy·ban·pii·noClose·dropCond·vague). snapshot `ops`, 통화 기록에 저장 |
| AI QA 결과 | snapshot `qa` 에 `rubric`(id·name·version·기준점·항목별 방식·기준 문구)·`llm`(AI 채점 여부). KMS 일치 사유 문구를 쉬운 문장으로 |
| AI Summary | summary 에 `followUps`(약속·후속 조치)·`durationSec`·`kmsDocs`(참조 KMS). 엔진 `/summary/consult` 응답에 선택 필드 `follow_ups` |
| CCAP 연동 AI Assist | `/embed` 화면(CCAP 에서 SSO 로 여는 별도 창, iFrame 미사용), `/wisen-dock.js` 창 열기·자석 스크립트, SSO 티켓 `POST /auth/sso-ticket` → `POST /auth/sso`. CSP `frame-ancestors 'self'`. postMessage 계약은 설계서 4.2.1 |
| AI QA 채점 `/qa/score` | AutoQA 채점 API 명세서 v1.0.0 과 정합. 검사 순서 형식(422) → 발화(400) → 길이(400) → 평가 항목(422) → KMS(404). id·weight·scope·scope_count·conversation_id 형식 검사, 500 INTERNAL_ERROR 오류 본문 |
| AI QA 결과 보정 | score 0.5점 단위·0~weight, evidence 범위 안·중복 제거·오름차순·최대 8개, reason·comment 200자. score null(status=partial) 항목은 규칙 채점 점수 유지 |
| AI QA 채점 서버 주소 | `WISEN_AI_QA_BASE_URL` (채점만 별도 서버로). `GET /api/v1/system/engines` 에 `aiQa` |
| `GET /health` | `model` 필드 추가 |
| STOMP `recording`·`partial` | `done` 에 `stopped`, 정지 시 `position` = 실제 보낸 위치. partial 은 화자별 표시, 그 화자의 `segment` 가 오면 지움 |
'''

TAG_ORDER = ['계정·권한', '상담 지원', 'STT 연동', '지식 관리', '키워드·마스킹', '품질 관리', '평가기준', '코칭', '시연 시나리오', '시스템', '엔진 상태']


def pretty(v, lvl=0):
    """짧은 객체·배열은 한 줄로, 긴 것만 줄을 나눠 읽기 쉽게."""
    one = json.dumps(v, ensure_ascii=False)
    if len(one) + 2 * lvl <= 100 or not isinstance(v, (dict, list)) or not v: return one
    sp, end = '  ' * (lvl + 1), '  ' * lvl
    if isinstance(v, dict): body = [f'{sp}{json.dumps(k, ensure_ascii=False)}: {pretty(x, lvl + 1)}' for k, x in v.items()]; return '{\n' + ',\n'.join(body) + '\n' + end + '}'
    return '[\n' + ',\n'.join(sp + pretty(x, lvl + 1) for x in v) + '\n' + end + ']'


def js(v): return '```json\n' + pretty(v) + '\n```'



def md(app, eng, events):
    L = []; w = L.append
    sha = os.popen(f'git -C {ROOT} rev-parse --short HEAD').read().strip()
    w('# WiseN AICC 어시스턴트 API 명세서\n')
    w(f'기준: main `{sha}` · {datetime.date.today().isoformat()} · 예시는 PC 데모 서버에 실제로 보낸 요청과 받은 응답입니다 (긴 배열은 앞 2건만, 긴 문장은 160자에서 자름).\n')
    w(CHANGES)
    w('기계가 읽는 계약은 같은 내용의 OpenAPI·AsyncAPI 파일입니다: `docs/openapi/wisen-app-api.yaml` (응용 REST), `docs/openapi/wisen-ai-engine-api.yaml` (AI 엔진), `docs/asyncapi/wisen-stt-stream.yaml` (STT 스트리밍). '
      '서버 실행 중에는 `/swagger-ui.html` 에서 바로 호출해 볼 수 있습니다. 이 문서는 `tools/apidoc/gen.py` 로 다시 만듭니다.\n')
    w('## 1. 경계와 공통 규칙\n')
    w('| 경계 | 방향 | 방식 | 이 문서 |\n|---|---|---|---|')
    w('| 응용 REST | 화면 → WiseN 백엔드 | HTTPS JSON, `/api/v1` | 2장 |')
    w('| 실시간 이벤트 (IF-10) | 백엔드 → 화면 | STOMP over WebSocket `/ws`, `/topic/call/{callId}` | 3장 |')
    w('| STT 스트리밍 (IF-06) | 백엔드 → STT 서버 | WebSocket (백엔드가 클라이언트) | 4장 |')
    w('| STT 결과 수신 (push 대안) | STT 게이트웨이 → 백엔드 | REST `POST /api/v1/ingest/stt/{callId}/segments` | 4장 |')
    w('| AI 엔진 (TA·Assist·Summary·QA·KMS) | 백엔드 → AI 엔진 서버 | REST JSON (Mock API 명세서 1차안) | 5장 |')
    w('| sLLM 직접 호출 (대체 경로) | 백엔드 → vLLM | OpenAI 호환 `/v1/chat/completions` | 6장 |\n')
    w('**인증.** 시연은 `X-User-Id` 헤더에 계정 ID(상담사 `A1021`, QA 담당자 `M0101` 등, `GET /api/v1/accounts`)를 넣습니다. 운영은 발주사 SSO 액세스 토큰을 `Authorization: Bearer` 로 보내고 서버가 같은 계정·역할로 바꿉니다.\n')
    w('**권한.** 역할마다 기능 키 묶음이 있고(통합 어드민 > 사용자·권한에서 바꿈), API 는 아래 키로 검사합니다. 각 API 의 "권한" 은 필요한 키입니다. "로그인" 은 활성 계정이면 됨, 조회 범위는 역할별로 서버가 줄입니다 (상담사는 본인, 팀장은 팀).\n')
    w('| 기능 키 | 뜻 | 기본 역할 |\n|---|---|---|')
    for k, d, r in [('console', '상담 지원 사용', '상담사·팀장·QA·관리자'), ('allqa', '전체 AI QA 결과·재채점', 'QA·관리자'), ('review', '2차 검수', 'QA·관리자'), ('rubric', '평가기준 편집·재채점', 'QA·관리자'),
                    ('coach', '코칭 과제 관리', '팀장·QA·관리자'), ('km', '지식 관리·시연 시나리오', 'QA·관리자'), ('sys', '시스템 관리', '관리자'), ('users', '사용자·권한', '관리자')]:
        w(f'| `{k}` | {d} | {r} |')
    w('\n**오류.** 응용 API 오류 본문은 `{code, message, traceId}` 입니다. 400 `bad_request` 입력 오류, 403 `forbidden` 권한 없음, 404 `not_found` 대상 없음.\n')
    for k in ['bad', 'forbidden', 'notfound']:
        x = EX.get(('ERR', k));
        if x: w(f"HTTP {x['status']}\n{js(x['res'])}\n")
    w('**형식.** 시각은 Asia/Seoul ISO-8601, 통화 ID 는 `C{yyyyMMdd}-{6자리}`, 평가 통화 ID 는 `{상담사}-{날짜}-{순번}`. 동작 API 는 `:play` 처럼 경로 끝에 동사를 붙입니다.\n')

    w('## 2. 응용 REST API\n')
    w('응답에는 데모에서 옮겨 온 짧은 필드 이름이 남아 있습니다. 자주 나오는 것은 다음과 같습니다.\n')
    w('| 필드 | 뜻 | 필드 | 뜻 |\n|---|---|---|---|')
    for a1, b1, a2, b2 in [('r', '화자 (c 고객 · a 상담사)', 't', '발화 문장 (마스킹본)'), ('n', 'KMS 번호 또는 항목 이름', 'a', '평가 영역'), ('w', '배점', 'sc', '점수 (null = 판정 대기)'),
                           ('why', '판정 사유', 'ev', '근거 발화 순번 (segments idx)'), ('crit', '중대 항목 (감점 시 2차 검수)', 'pend', '통화 중이라 아직 판정 전'),
                           ('m', '평가 방식 (kw_all·kw_any·kw_ban·order·kms·cond·pii·ipcc)', 's · k', '범위 (all·first·last) · 범위 발화 수'), ('kw', '키워드 (줄바꿈 = 그룹, | = 대체 표현)', 'tip', '모범 화법'),
                           ('th', '판정 기준 {pass 합격, review 검수 기준, conf 신뢰도 하한, S·A·B·C 등급 하한}', 'conf', 'AI 판단 신뢰도 (%)')]:
        w(f'| `{a1}` | {b1} | `{a2}` | {b2} |')
    w('')
    by = {}
    for p, ops in app['paths'].items():
        for m, o in ops.items(): by.setdefault((o.get('tags') or ['기타'])[0], []).append((m.upper(), p, o))
    # 태그 재분류: summary 앞 태그는 OPS 기준
    import ops as OPSMOD
    regroup = {}
    for t, lst in by.items():
        for m, p, o in lst:
            tag = OPSMOD.OPS.get((m, p), (t,))[0]; regroup.setdefault(tag, []).append((m, p, o))
    tags = [t for t in TAG_ORDER if t in regroup] + [t for t in regroup if t not in TAG_ORDER]
    w('| 분류 | 메서드 · 경로 | 용도 | 권한 |\n|---|---|---|---|')
    for t in tags:
        for m, p, o in sorted(regroup[t], key=lambda x: (x[1], ['GET', 'POST', 'PUT', 'DELETE'].index(x[0]))):
            perm = (o.get('description') or '').split('권한:')[-1].split('.')[0].strip() if '권한:' in (o.get('description') or '') else ''
            w(f"| {t} | `{m} {p}` | {o.get('summary', '')} | {perm} |")
    w('')
    for i, t in enumerate(tags, 1):
        w(f'### 2.{i} {t}\n')
        for m, p, o in sorted(regroup[t], key=lambda x: (x[1], ['GET', 'POST', 'PUT', 'DELETE'].index(x[0]))):
            desc = o.get('description') or ''
            w(f"#### `{m} {p}`\n")
            w(f"{o.get('summary', '')}. {desc}\n" if desc else f"{o.get('summary', '')}\n")
            ps = [x for x in o.get('parameters', []) if x.get('in') in ('query',)]
            if ps:
                w('| 쿼리 | 형식 | 필수 |\n|---|---|---|')
                for x in ps: w(f"| `{x['name']}` | {x.get('schema', {}).get('type', '')} | {'예' if x.get('required') else ''} |")
                w('')
            x = EX.get((m, p))
            if x:
                if x.get('note'): w(f"참고: {x['note']}\n")
                line = f"요청: `{m} {x['path']}" + ('?' + '&'.join(f'{k}={v}' for k, v in x['query'].items()) if x.get('query') else '') + '`'
                w(line + '\n')
                if x.get('form'): w('multipart: ' + ', '.join(f'`{k}={v}`' for k, v in x['form'].items()) + '\n')
                if x.get('req') is not None: w(js(x['req']) + '\n')
                if isinstance(x.get('res'), (dict, list)): w(f"응답 {x['status']}\n{js(x['res'])}\n")
                elif x.get('res'): w(f"응답: {x['res']}\n")
                else: w(f"응답 {x['status']}: 본문 없음\n")
    w('## 3. 실시간 이벤트 (STOMP, IF-10)\n')
    w('화면은 SockJS 없이 `ws(s)://{host}/ws` 에 STOMP 로 연결하고, 통화를 만들거나 고르면 `/topic/call/{callId}` 를 구독합니다. 연결이 끊기면 다시 붙은 뒤 `GET /api/v1/calls/{id}/snapshot` 으로 상태를 한 번에 채웁니다. '
      '모든 이벤트는 같은 봉투 `{type, callId, seq, at, data}` 를 쓰고, `seq` 는 통화 안에서 1씩 늘어 빠진 이벤트를 알아챌 수 있습니다.\n')
    w('| type | 보내는 시점 | data 주요 필드 |\n|---|---|---|')
    rows = [('status', '재생·일시정지·통화 상태가 바뀔 때', 'status, playing, position, customer, source'), ('partial', 'STT 부분 결과 (endPoint=false, 저장 안 함, 화자별로 따로 표시하고 그 화자의 segment 가 오면 지움)', 'r(c·a), t (마스킹)'),
            ('segment', '확정 발화마다 (마스킹 후)', 'idx, r, t, at, src, maskCount, terms[], sent, sttMs, audioMs, confidence'),
            ('analysis', '발화마다 분석 결과 (내장 엔진 먼저, AI 엔진 응답이 오면 같은 이벤트를 덮어 보냄)', 'classification, keywords, ta{emotion,trend,negCount,intents}, recommendations[], similar[], nextAction, checks[], maskTotal, timing, engine{ta,recommend,answer}'),
            ('notice', '엔진 연결 실패·대체 등 알림', 'message, level'), ('recording', '녹취 송출 시작·진행(1초마다)·완료', 'state(streaming·done), seconds, position, finals, elapsedMs, stopped (done 에서 true 면 정지: position = 실제 보낸 위치)'),
            ('summary_draft', '통화 종료 후 요약 초안', 'inquiry, action, result, keywords[], recommendedKms[], by(engine·llm·rule)'),
            ('qa_result', '규칙 채점 직후, AI 채점 완료 후 한 번 더', 'total, grade, status(auto·review), items[{id,n,a,w,sc,why,ev}], reasons[], engine(rule·llm), conf'),
            ('call_ended', '통화 종료', 'durationSec')]
    for r in rows: w(f'| `{r[0]}` | {r[1]} | {r[2]} |')
    w('')
    for t, e in (events or {}).items(): w(f'`{t}` 예시\n{js(trim(e))}\n')
    w('## 4. STT 스트리밍 (IF-06)\n')
    w('BMT 구조: 녹취 파일(화면의 상담 지원 > 녹취 파일, 또는 `POST /api/v1/calls/{id}/recording`)을 백엔드가 채널별 PCM 으로 바꿔 STT 서버 WebSocket 에 실시간 속도로 보냅니다. '
      '기준은 STT 서버 WebSocket 가이드 v2.0.3 (변경 가능)입니다. 방향(direction)마다 WebSocket 1개: TX = 상담사 채널, RX = 고객 채널. 모노 녹취는 RX 한 세션입니다.\n')
    w('| 순서 | 방향 | 메시지 |\n|---|---|---|')
    for r in [('1', '백엔드 → STT', 'WebSocket 연결 (`wisen.engine.stt.ws-url`, 선택 `Authorization: Bearer`)'), ('2', '백엔드 → STT', 'CALLSTART (Text)'), ('3', 'STT → 백엔드', 'CALLSTART 응답, `result=true` 면 수신 준비. 3초(control-timeout-ms) 안에 없으면 실패'),
              ('4', '백엔드 → STT', '음성 패킷 (Binary) 200ms 마다'), ('5', 'STT → 백엔드', 'TEXT 결과 (4와 병행). `endPoint=false` 부분, `true` 최종'), ('6', '백엔드 → STT', 'CALLEND (Text)'),
              ('7', 'STT → 백엔드', 'CALLEND 응답 (남은 결과를 다 보낸 뒤). 10초(final-timeout-ms) 대기'), ('8', '백엔드', 'WebSocket 종료')]: w(f'| {r[0]} | {r[1]} | {r[2]} |')
    w('\nCALLSTART\n' + js({'requestType': 'CALLSTART', 'uid': 'C20261217-3BDB39', 'ext': 'A1021', 'conId': 'IN', 'direction': 'TX', 'division': '', 'tag1': 'A1021', 'tag2': 'S01', 'tag3': 'bmt-recording'}))
    w('\nCALLSTART 응답\n' + js({'responseType': 'CALLSTART', 'uid': 'C20261217-3BDB39', 'ext': 'A1021', 'conId': 'IN', 'direction': 'TX', 'result': True}))
    w('\n음성 패킷: `"PVO"`(3바이트) + JSON 길이(4자리 ASCII, 예 `0058`) + JSON + PCM. PCM 은 signed 16-bit little-endian 모노, 서버 샘플레이트(기본 8,000Hz), WAV 헤더 없음. '
      'payloadSize 는 세션 안에서 고정(기본 3,200바이트 = 200ms)이라 마지막 패킷은 0으로 채웁니다.\n' + js({'id': 'C20261217-3BDB39', 'direction': 'TX', 'payloadSize': 3200}))
    w('\nTEXT 결과\n' + js({'uid': 'C20261217-3BDB39', 'direction': 'RX', 'responseType': 'TEXT', 'transcripts': [{'text': '주문한 지 4일 됐는데 아직 출고가 안 됐어요', 'endPoint': True, 'startTime': 3.8, 'endTime': 6.5,
                                                                                                                  'words': [{'word': '주문한', 'startTime': 3.8, 'endTime': 4.2, 'confidence': '0.92'}, '…']}]}))
    w('\nCALLEND / 응답\n' + js({'requestType': 'CALLEND', 'uid': 'C20261217-3BDB39', 'direction': 'TX'}) + '\n' + js({'responseType': 'CALLEND', 'uid': 'C20261217-3BDB39', 'direction': 'TX', 'result': True}))
    w('\n| close code | 뜻 | 백엔드 처리 |\n|---|---|---|')
    for r in [('1000', '정상 종료 (CALLEND 전이면 인식 엔진 오류일 수 있음)', '화면 알림'), ('1001', '무수신 타임아웃', '화면 알림, 차단기 실패 기록'), ('1002', '전송 계층 오류', '같음'), ('1011', '제어 메시지 처리 오류', '같음'), ('1013', '동시 접속 한도 초과 또는 라이선스 만료', '같음')]:
        w(f'| {r[0]} | {r[1]} | {r[2]} |')
    w('\n최종 결과는 마스킹 후 `segment` 이벤트로 화면에 가고, 고객 발화면 분류·추천·실시간 QA 를 돌립니다. STT 확정 지연 = 결과 `endTime` 에 해당하는 패킷을 보낸 시각부터 결과를 받은 시각까지(목표 1.5초), 상담 화면 응답시간 탭에 표시합니다. '
      '3번 연속 실패하면 30초 동안 STT 연결을 막습니다.\n')
    w('**내장 STT 시뮬레이터.** STT 서버가 설정되지 않으면(`WISEN_STT_MODE` ≠ `wisen`) 백엔드는 같은 프로토콜의 내장 시뮬레이터 `ws://127.0.0.1:{port}/stt-sim/stream` 로 보냅니다. 음성은 인식하지 않고, 음량으로 발화 구간을 나눠 구간마다 선택한 시나리오의 다음 문장을 돌려줍니다. '
      '모노 녹취는 CALLSTART `tag3` 에 `mono` 를 붙이고, 시뮬레이터는 `transcripts[].speaker` (`agent`·`customer`, 시뮬레이터 전용)로 화자를 알립니다.\n')
    w('**push 대안 (STT 게이트웨이가 결과를 보내는 경우).** `POST /api/v1/ingest/stt/{callId}/segments`, 헤더 `X-Engine-Token` (`WISEN_INGEST_TOKEN`). 예시는 2장 STT 연동 참고.\n')
    w('## 5. AI 엔진 API\n')
    w('기준은 현대이지웰 BMT Mock API 명세서 1차안이고 경로·필드가 같습니다 (snake_case). `/qa/score` 와 `/health` 는 AutoQA 채점 API 명세서 v1.0.0 (2026-12-17)과 같습니다. 백엔드가 클라이언트이며(`WISEN_AI_MODE=remote`, `WISEN_AI_BASE_URL`), AI QA 채점 서버를 따로 두면 `WISEN_AI_QA_BASE_URL` 로 채점만 그 서버에 보냅니다 (차단기 `ai-qa`, 상태는 `/api/v1/system/engines` 의 `aiQa`). 내장 엔진도 같은 계약을 `/engine-api/...` 로 엽니다. '
      '아래 예시는 내장 엔진 응답입니다.\n')
    w('공통: `conversation_id` = WiseN 통화 ID, `history` = `[{"customer":"…"} | {"agent":"…"}]` 시간 순, 개인정보는 마스킹한 문장. 응답의 `status` 는 `ok`·`partial`·`fallback`, `elapsed_ms` 와 `timing` 으로 단계별 지연을 돌려줍니다.\n')
    w('| 기능 | 메서드 · 경로 | 백엔드가 부르는 시점 | 시간 제한 (설정 키) |\n|---|---|---|---|')
    for r in [('TA', 'POST /ta/analyze', '고객 발화가 확정될 때마다', '1.5초 (ta-ms)'), ('지식 추천', 'POST /assist/recommend', 'TA 직후, type_code = TA 소분류', '1.5초 (recommend-ms)'), ('추천 답변', 'POST /assist/answer', '추천 직후, kms_nos = 추천 출처 (최대 5)', '3초 (answer-ms)'),
              ('AI Summary', 'POST /summary/consult', '통화 종료 1회', '5초 (summary-ms)'), ('AI QA 채점', 'POST /qa/score', '통화 종료 후 비동기, 품질관리 재채점', '30초 (qa-ms)'), ('KMS 검색', 'POST /kms/search', '상담사가 검색할 때', '3초 (search-ms)'),
              ('KMS 원문', 'GET /kms/{kms_no}', '—', '2초'), ('사전 처리', 'POST /kms/index, GET /kms/index/{job_id}', '운영자 (POST /api/v1/admin/kms-index)', '10초 (index-ms)'), ('상태', 'GET /health', '엔진 상태 화면', '2초')]:
        w(f'| {r[0]} | `{r[1]}` | {r[2]} | {r[3]} |')
    w('\n대체 규칙: 연결 실패·시간 초과·5xx 면 내장 엔진 결과를 `status=fallback` 으로 쓰고 차단기에 기록, 3번 연속 실패하면 30초 동안 내장 엔진만 씁니다. 4xx 는 입력 문제라 대체하지 않고 화면에 알립니다. '
      'AI QA 채점은 엔진이 실패하면 sLLM 직접 호출, 그것도 없으면 규칙 채점 결과를 유지합니다.\n')
    for p, ops in eng['paths'].items():
        for m, o in ops.items():
            w(f"### `{m.upper()} {p}`\n\n{o.get('summary', '')}\n")
            if o.get('description'): w(o['description'] + '\n')
            x = ENG.get((m.upper(), p))
            if x:
                if x.get('req') is not None: w('요청\n' + js(x['req']) + '\n')
                w(f"응답 {x['status']}\n" + js(x['res']) + '\n')
            er = {c: r['description'] for c, r in o['responses'].items() if c[0] in '45'}
            if er: w('오류: ' + ', '.join(f'{c} {d}' for c, d in er.items()) + '\n')
    w('### 오류 본문\n')
    for k in ['CONTENT_REQUIRED', 'KMS_NOT_FOUND', 'VALIDATION_ERROR']:
        x = ENG.get(('ERR', k))
        if x: w(js(x['res']) + '\n')
    w('## 6. sLLM 직접 호출 (대체 경로)\n')
    w('AI 엔진이 없거나 실패할 때 AI QA 채점에 쓰는 경로입니다. 백엔드가 vLLM OpenAI 호환 `POST {WISEN_LLM_BASE_URL}/v1/chat/completions` 를 부르고 JSON 으로만 답하게 합니다 (`WISEN_LLM_MODEL`, `WISEN_LLM_API_KEY`, `WISEN_LLM_TIMEOUT_MS` 기본 30초, '
      '`WISEN_LLM_SYSTEM_AS_USER=true` 면 system 메시지를 user 메시지 앞에 붙임). 3번 연속 실패하면 30초 동안 막습니다.\n')
    w('채점 응답 형식\n' + js({'items': [{'id': 'empathy', 'sc': 10, 'why': '불편 직후 사과 표현', 'ev': [2]}], 'conf': 85, 'comment': '공감 표현이 자연스럽습니다'}))
    w('\n서버는 점수를 0.5점 단위·배점 안으로 자르고, 개인정보 노출 항목은 규칙으로만 판정하며, 총점·검수 대상 판정은 루브릭 기준으로 다시 계산합니다.\n')
    open(os.path.join(ROOT, 'docs/api-reference.md'), 'w').write('\n'.join(L) + '\n')


if __name__ == '__main__':
    collect(); collect_engine()
    app, eng = openapi()
    ev = json.load(open(os.environ['EVENTS']))['events'] if os.environ.get('EVENTS') else {}
    md(app, eng, ev)
    print('examples', len(EX), 'engine', len(ENG))
    miss = [(m, p) for p, ops in app['paths'].items() for m in ops if (m.upper(), p) not in EX]
    print('no example:', miss)
