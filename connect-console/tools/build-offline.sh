#!/bin/bash
# 서버 없이 여는 단독 HTML 만들기: 서버로 데이터를 뽑고, 화면을 한 파일로 묶어 데이터를 넣는다.
# 사용: tools/build-offline.sh 결과.html   (먼저 backend 에서 mvn -DskipTests package)
set -e
root=$(cd "$(dirname "$0")/.." && pwd); out=$(realpath -m "${1:?결과 파일 경로를 적어 주세요}"); tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
(cd "$tmp" && java -jar "$root"/backend/target/wisen-connect-console-*.jar --server.port=0 --cc.sim.months=0 --cc.export-offline="$tmp/data.json.gz" >"$tmp/log" 2>&1) || { tail -30 "$tmp/log"; exit 1; }
[ -s "$tmp/data.json.gz" ] || { tail -30 "$tmp/log"; exit 1; }
(cd "$root/frontend" && npx tsc --noEmit -p . && npx vite build --mode offline --logLevel warn)
python3 - "$root/frontend/dist-offline/index.html" "$tmp/data.json.gz" "$out" <<'PY'
import base64, sys
html = open(sys.argv[1], encoding='utf-8').read()
data = base64.b64encode(open(sys.argv[2], 'rb').read()).decode()
mark = '<div id="root"></div>'
assert html.count(mark) == 1, '화면 파일 모양이 바뀌었습니다'
html = html.replace(mark, mark + '<script type="text/plain" id="cc-data">' + data + '</script>')
open(sys.argv[3], 'w', encoding='utf-8').write(html)
print(f'{sys.argv[3]}  {len(html.encode())/1048576:.1f} MB')
PY
