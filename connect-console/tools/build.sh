#!/bin/bash
# 화면을 묶어 서버 jar 하나에 넣는다. 결과: backend/target/wisen-connect-console-*.jar
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root/frontend"; [ -d node_modules ] || npm ci; npm run build
rm -rf "$root/backend/src/main/resources/static"; cp -r dist "$root/backend/src/main/resources/static"
cd "$root/backend"; mvn -q -DskipTests package; ls -la target/wisen-connect-console-*.jar
