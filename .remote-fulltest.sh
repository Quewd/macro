export PATH="$PATH:/usr/local/bin:$(npm prefix -g)/bin" TZ=UTC NODE_OPTIONS=--max-old-space-size=24000
mkdir -p out; rm -f out/*; tar xzf .excluded.tgz; R=$PWD; cd apps/web
bunx tsc --noEmit --skipLibCheck --project tsconfig.json > $R/out/tsc.txt 2>&1; echo "tsc $?"
D=$(ls src/features | sed 's#^#src/features/#'); i=0
for g in "src/lib src/components src/routes" "$(echo $D | tr ' ' '\n' | awk 'NR%3==0' | tr '\n' ' ')" "$(echo $D | tr ' ' '\n' | awk 'NR%3==1' | tr '\n' ' ')" "$(echo $D | tr ' ' '\n' | awk 'NR%3==2' | tr '\n' ' ')"; do i=$((i+1)); bunx vitest run --testTimeout=90000 $g > $R/out/vitest$i.txt 2>&1; echo "part $i exit $?"; sed 's/\x1b\[[0-9;]*m//g' $R/out/vitest$i.txt | grep -E "^ FAIL|  Tests|Test Files|heap" | sort -u | head -20; done
