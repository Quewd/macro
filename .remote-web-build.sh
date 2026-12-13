#!/bin/bash
export PATH="$PATH:/usr/local/bin:$(npm prefix -g)/bin"
set -e
mkdir -p out; tar xzf .excluded.tgz; R=$PWD
[ -d .git ] || { git init -q . && git -c user.name=b -c user.email=b@b commit -q --allow-empty -m build; } || true
cd apps/web
export VITE_LOCAL_BACKEND_ORIGIN=same-origin VITE_LOCAL_SERVERS=ALL VITE_LOCAL_STACK=true VITE_AI_EDITING_WORKER_URL=/ai-editing VITE_ENABLE_BROWSER_OTEL=false VITE_REVIEW_MODE=off
MODE=development NODE_ENV=production NODE_OPTIONS=--max-old-space-size=32768 node ../../node_modules/vite/bin/vite.js build -c vite.config.ts --outDir $R/web-out --emptyOutDir > $R/out/build.log 2>&1
test -f $R/web-out/index.html
tar czf $R/out/web.tgz -C $R/web-out .
