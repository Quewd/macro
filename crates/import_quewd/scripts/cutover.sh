#!/usr/bin/env bash
# Chat + recording cutover runner. ONE script for rehearsal and the real run: only TARGET changes.
#   TARGET=local  -> docker exec on this Mac (container macro-postgres-1, db macrodb)
#   TARGET=prod   -> ssh ubuntu@3.17.116.114, same docker exec there. NEVER run prod without Eric's yes.
# Usage: OWNER='macro|<email>' TARGET=local|prod ./cutover.sh STEP      (STEPs in order below)
# Reports carry counts and ids only. Message text exists only in the generated SQL on the pipe.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET="${TARGET:?set TARGET=local or prod}"
OWNER="${OWNER:?set OWNER=macro|<email>}"
SNAP="${SNAP:-$HOME/.config/quewd/cutover-chat/out}"
LEGACY_URL_FILE="$HOME/.config/quewd/supabase-target.url"
PGUSER_V2="${PGUSER_V2:-user}"; DB="${DB:-macrodb}"; CONTAINER=macro-postgres-1
PROD_HOST="${PROD_HOST:-ubuntu@3.17.116.114}"
# key from ~/.ssh/quewd-v2; BatchMode + timeout so a failure stops at once and never prompts
SSH_OPTS=(-i "$HOME/.ssh/quewd-v2" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10)
BACKUP_DIR="${BACKUP_DIR:-cutover-backup}"   # on the machine that runs the container
# pg_dump patterns (lowercase = case-folded; ?hare?ermission matches the mixed-case "SharePermission")
DUMP_T="-t public.comms_channels -t public.comms_channel_participants -t public.comms_messages -t public.comms_message_threads -t public.comms_reactions -t public.comms_activity -t public.call_entities -t public.call_entity_sources -t public.call_entity_transcripts -t public.call_entity_transcript_segments -t public.entity_access -t 'public.?hare?ermission' -t public.foreign_entity"

# DELETE statements for the 13 tables, as shell words (FK triggers are off inside the restore transaction)
DELETES="'DELETE FROM public.comms_channels;' 'DELETE FROM public.comms_channel_participants;' 'DELETE FROM public.comms_messages;' 'DELETE FROM public.comms_message_threads;' 'DELETE FROM public.comms_reactions;' 'DELETE FROM public.comms_activity;' 'DELETE FROM public.call_entities;' 'DELETE FROM public.call_entity_sources;' 'DELETE FROM public.call_entity_transcripts;' 'DELETE FROM public.call_entity_transcript_segments;' 'DELETE FROM public.entity_access;' 'DELETE FROM public.\"SharePermission\";' 'DELETE FROM public.foreign_entity;'"
# run a command on the V2 side; stdin is passed through (use </dev/null where nothing is piped)
v2() { if [ "$TARGET" = prod ]; then ssh "${SSH_OPTS[@]}" "$PROD_HOST" "$*"; else bash -c "$*"; fi; }
psql_v2() { v2 "docker exec -i $CONTAINER psql -U $PGUSER_V2 -d $DB -X -q -v ON_ERROR_STOP=1 $*"; }
load() { python3 -I "$HERE/$1" "$SNAP" "$OWNER" "${@:2}"; }

case "${1:?STEP}" in
  owner-check)  # 1a. stop unless OWNER exists and owns the imported quewd.com files (read-only)
    psql_v2 -v "$(printf %q "owner=$OWNER")" < "$HERE/cutover-owner-check.sql" ;;
  counts)       # 1b. read-only row counts (before/after)
    psql_v2 -A -t -F, < "$HERE/cutover-counts.sql" ;;
  snapshot)     # 2. fresh legacy snapshot (read-only, SELECT in a read-only txn); text stays in $SNAP, outside git
    mkdir -p "$SNAP"; cd "$(dirname "$SNAP")"
    psql "$(cat "$LEGACY_URL_FILE")" -X -q -f "$HERE/chat-snapshot.sql"
    psql "$(cat "$LEGACY_URL_FILE")" -X -q -f "$HERE/recording-snapshot.sql" ;;
  dry-run)      # 3. counts of the FRESH snapshot (no database, no text)
    load load_chat.py --dry-run; load load_recordings.py --dry-run ;;
  plan)         # 4. read-only: how many snapshot ids are already in V2
    load load_chat.py --plan | psql_v2; load load_recordings.py --plan | psql_v2 ;;
  backup)       # 5. dump every table the loaders write to, on the V2 side, with checksum. Writes to .partial, checks all 13
                # tables are in it, and only then renames it and writes the checksum: a failed dump leaves nothing behind.
    v2 "set -euo pipefail; mkdir -p ~/$BACKUP_DIR; cd ~/$BACKUP_DIR; F=cutover-\$(date -u +%Y%m%dT%H%M%SZ).dump; trap 'rm -f \$F.partial' EXIT; \
      docker exec $CONTAINER pg_dump -U $PGUSER_V2 -d $DB -Fc $DUMP_T > \$F.partial </dev/null; \
      n=\$(docker exec -i $CONTAINER pg_restore -l < \$F.partial | grep -c 'TABLE DATA'); [ \$n -eq 13 ] || { echo \"backup incomplete: \$n of 13 tables\" >&2; exit 5; }; \
      mv \$F.partial \$F; sha256sum \$F | tee \$F.sha256; ls -l \$F; echo tables=\$n" ;;
  import)       # 6. one transaction per loader, ON CONFLICT DO NOTHING, ledgered
    load load_chat.py | psql_v2; load load_recordings.py | psql_v2 ;;
  verify)       # 7. ledger counts must equal the fresh snapshot's counts; second plan must show everything present
    exp=$(mktemp); act=$(mktemp)
    { load load_chat.py --dry-run | sed 's/^channel:/L quewd-chat channel,/;s/^participant:/L quewd-chat participant,/;s/^message:/L quewd-chat message,/;s/^like:/L quewd-chat like,/'
      load load_recordings.py --dry-run | sed 's/^call:/L quewd-recording call,/;s/^transcript:/L quewd-recording transcript,/;/^segment:/d'; } | tr -d ' ' | sed 's/Lquewd-chat/L quewd-chat /;s/Lquewd-recording/L quewd-recording /' | sort > "$exp"
    psql_v2 -A -t -F, < "$HERE/cutover-counts.sql" | grep -E '^L ' | sed 's/,/ , /;s/ , /,/' | sort > "$act"
    echo "expected (fresh snapshot):"; cat "$exp"; echo "actual (ledger in V2):"; cat "$act"
    diff <(sed 's/ //g' "$exp") <(sed 's/ //g' "$act") && echo "VERIFY ledger == snapshot: OK" || { echo "VERIFY MISMATCH"; exit 4; }
    echo "plan (second look, must show every snapshot id present):"; load load_chat.py --plan | psql_v2 -A -t -F,; load load_recordings.py --plan | psql_v2 -A -t -F, ;;
  rollback)     # 8a. remove only ledgered rows (keeps anything with V2-native content)
    load load_chat.py --rollback | psql_v2; load load_recordings.py --rollback | psql_v2 ;;
  restore-help) # 8b. prints the exact command; read the warning first
    echo "LAST RESORT, only with Eric's yes: puts these 13 tables back to the backup, so rows other people added to them after the backup are lost."
    echo "Normal undo is ./cutover.sh rollback. Run:  ./cutover.sh restore <dump file name in ~/$BACKUP_DIR>" ;;
  restore)      # 8b. data-only, one transaction: checksum, then the whole restore SQL is written to a file and only fed to psql
                # when pg_restore finished (set -e, pipefail). A failure at any point leaves the tables untouched and exits non-zero.
    F="${2:?dump file name}"
    v2 "set -euo pipefail; cd ~/$BACKUP_DIR; sha256sum -c $F.sha256; T=\$(mktemp restore-sql.XXXXXX); trap 'rm -f \$T' EXIT; \
      { printf '%s\n' 'BEGIN;' 'SET LOCAL session_replication_role = replica;' $DELETES; \
        docker exec -i $CONTAINER pg_restore --data-only -f - < $F; echo 'COMMIT;'; } > \$T; \
      tail -n 1 \$T | grep -qx 'COMMIT;'; \
      docker exec -i $CONTAINER psql -U $PGUSER_V2 -d $DB -X -q -v ON_ERROR_STOP=1 < \$T" ;;
  *) echo "unknown step" >&2; exit 2 ;;
esac
