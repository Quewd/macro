#!/bin/bash
# production web bundles for v2.quewd.com and quewd.com
export PATH="$PATH:/usr/local/bin:$(npm prefix -g)/bin"
mkdir -p out; rm -f out/*; tar xzf .excluded.tgz; R=$PWD
[ -d .git ] || { git init -q . && git -c user.name=b -c user.email=b@b commit -q --allow-empty -m build; } || true
cd apps/web; bun run dev:prepare > $R/out/prepare.log 2>&1; echo "prepare exit $?"
rc=0
for H in v2.quewd.com quewd.com; do
  env -u VITE_LOCAL_BACKEND_ORIGIN -u VITE_LOCAL_SERVERS -u VITE_LOCAL_STACK VITE_QUEWD_BACKEND_ORIGIN=https://$H VITE_AI_EDITING_WORKER_URL=/ai-editing VITE_ENABLE_BROWSER_OTEL=false VITE_REVIEW_MODE=off NODE_ENV=production NODE_OPTIONS=--max-old-space-size=32768 \
    node ../../node_modules/vite/bin/vite.js build -c vite.config.ts --mode production --outDir /root/prod-$H --emptyOutDir > $R/out/build-$H.log 2>&1
  x=$?; echo "build $H exit $x"; [ $x = 0 ] && [ -f /root/prod-$H/index.html ] || { rc=1; tail -20 $R/out/build-$H.log; continue; }
  echo "$1" > /root/prod-$H/.sha; find /root/prod-$H -name '*.map' -delete
  echo "origin in $(grep -rlF "https://$H" /root/prod-$H --include=*.js | wc -l) files; [D] marker in $(grep -rlF '[D] ' /root/prod-$H --include=*.js | wc -l); $(du -sh /root/prod-$H | cut -f1)"
  tar czf $R/out/web-$H.tgz -C /root/prod-$H .
done
exit $rc
