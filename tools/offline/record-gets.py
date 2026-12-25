#!/usr/bin/env python3
"""단독 HTML 데모용: 화면이 읽는 GET 응답을 계정별로 녹화한다 (같은 응답은 한 번만 저장).
python3 tools/offline/record-gets.py [base] > gets.json   # 시연 데이터를 새로 띄운 서버(rebuild fresh)에서 실행"""
import json, sys, hashlib, urllib.request, urllib.error
BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080').rstrip('/') + '/api/v1'
def get(p, u):
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE + p, headers={'X-User-Id': u}), timeout=60) as f: return f.status, f.read().decode()
    except urllib.error.HTTPError as e: return e.code, e.read().decode()
bodies, keys = {}, {}
def rec(p, u):
    st, b = get(p, u)
    h = hashlib.sha1(b.encode()).hexdigest()[:12]; bodies[h] = [st, b]; keys[u + ' ' + p] = h
    return st, b
accs = json.loads(get('/accounts', 'S0001')[1])
COMMON = ['/accounts', '/me', '/scenarios', '/consult-types', '/system/status', '/system/interfaces', '/system/engines', '/search/settings', '/search/feedback',
          '/search/index', '/rubrics', '/rubrics/defaults', '/rubrics/default', '/qa/stats', '/qa/results?full=true', '/kms', '/dashboards/me', '/coachings',
          '/coachings/acks', '/audit-logs?target=', '/audit-logs?target=rubric', '/audit-logs', '/admin/users', '/admin/roles', '/admin/scenarios',
          '/assist/scripts', '/assist/nba-rules', '/assist/recommend-stats?days=7', '/assist/recommend-stats?days=30', '/assist/recommend-stats?days=90', '/assist/recommend-logs?limit=300']
for a in accs:
    u = a['id']
    for p in COMMON: rec(p, u)
    rec('/rubrics/mine?agentId=' + u, u)
for a in accs:
    if a['role'] == 'agent':
        for u in ('L1001', 'M0101', 'S0001'): rec('/qa/weak-items?agentId=' + a['id'], u)
sets = json.loads(get('/rubrics', 'M0101')[1])
for s in sets.get('list', []):
    st, vs = rec(f"/rubrics/{s['id']}/versions", 'M0101')
    try:
        for v in json.loads(vs): rec(f"/rubrics/{s['id']}/versions/{v.get('version', v) if isinstance(v, dict) else v}", 'M0101')
    except Exception: pass
# 키워드·마스킹 규칙 (관리자 권한 GET 이라 관리자로 한 번만 녹화, 다른 계정도 이 값을 씀)
for p in ('/keywords', '/admin/mask-rules'): rec(p, 'S0001')
# 신규 지식 후보: 배치를 한 번 돌린 뒤 목록을 녹화한다 (단독 HTML 에서는 이 초안을 고치고 승인한다)
urllib.request.urlopen(urllib.request.Request(BASE + '/admin/kms-candidates/run', data=b'{}', method='POST', headers={'X-User-Id': 'M0101', 'Content-Type': 'application/json'}), timeout=300).read()
rec('/admin/kms-candidates', 'M0101')
for s in json.loads(get('/admin/scenarios', 'S0001')[1]): rec(f"/admin/scenarios/{s['id']}", 'S0001')
for r in json.loads(get('/qa/results?full=true', 'M0101')[1]): rec(f"/qa/results/{r['id']}", 'M0101')
print(json.dumps({'bodies': bodies, 'keys': keys}, ensure_ascii=False))
print('keys', len(keys), 'bodies', len(bodies), 'bytes', sum(len(b[1]) for b in bodies.values()), file=sys.stderr)
