#!/usr/bin/env python3
"""단독 HTML 데모 마무리: vite offline 빌드 결과에 녹화 데이터(gzip+base64)와 로고를 넣어 파일 하나로 만든다.
  python3 tools/offline/record-gets.py > /tmp/gets.json        (시연 데이터를 새로 띄운 서버에서 먼저)
  node tools/offline/record-calls.mjs > /tmp/calls.json
  (cd frontend && npx vite build --mode offline)
  python3 tools/offline/build.py /tmp/gets.json /tmp/calls.json "out.html"
"""
import base64, gzip, json, os, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
gets, calls = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
seen, keep = set(), []
for r in calls:
    if not r['events'] and r['scenarioId'] in seen: continue  # 빈 대본(NEW)은 한 벌만
    seen.add(r['scenarioId']); keep.append(r)
data = base64.b64encode(gzip.compress(json.dumps({'gets': gets, 'calls': keep}, ensure_ascii=False, separators=(',', ':')).encode(), 9)).decode()
html = open(os.path.join(ROOT, 'frontend/dist-offline/index.html'), encoding='utf-8').read()
logo = 'data:image/png;base64,' + base64.b64encode(open(os.path.join(ROOT, 'frontend/public/brand/hyundaiezwel.png'), 'rb').read()).decode()
html = html.replace('/brand/hyundaiezwel.png', logo)
html = html.replace('<title>', '<!-- WiseN AICC 단독 HTML 데모: 서버 없이 이 파일만 열면 됩니다. 데이터는 시연 서버에서 녹화한 것입니다. -->\n<title>', 1)
html = html.replace('</body>', f'<script id="wisen-data" type="application/octet-stream">{data}</script>\n</body>', 1)
open(sys.argv[3], 'w', encoding='utf-8').write(html)
print('calls', len(keep), 'data', len(data), 'html', len(html))
