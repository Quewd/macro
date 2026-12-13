export PATH="$PATH:/usr/local/bin:$(npm prefix -g)/bin"
mkdir -p out; rm -f out/*; tar xzf .excluded.tgz; R=$PWD; cd apps/web
F=$(cat $R/.changed-src)
( bunx biome check --write $F; echo "biome exit $?" ) > $R/out/biome.txt 2>&1
tar czf $R/out/formatted.tgz $F
( bunx tsc --noEmit --skipLibCheck --project tsconfig.json; echo "tsc exit $?" ) > $R/out/tsc.txt 2>&1 &
if [ "$1" != tsc ]; then
( bunx vitest run --testTimeout=90000 src/components/app src/components/view-shell src/features/home src/features/agents-view src/features/next-soup src/features/q-assistant src/features/explore src/features/settings src/lib/core/util src/lib/core/hotkey src/lib/i18n; echo "vitest exit $?" ) > $R/out/vitest.txt 2>&1 &
fi
wait; [ "$1" = tsc ] || { cd $R; bash .remote-web-build.sh; }
