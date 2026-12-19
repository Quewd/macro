set -euo pipefail

# Copy a release's quewd-desktop archives to Quewd's own download host, which
# serves https://quewd.com/download/quewd-desktop/ . The install scripts and the
# self-updater read only that address.
#
# Needs, from the repository settings:
#   secret QUEWD_DOWNLOADS_SSH_KEY     private key of a deploy user that can write only the
#                                      download folder (forced command: rrsync -wo <folder>)
#   var    QUEWD_DOWNLOADS_HOST        user@host of the edge server
#   var    QUEWD_DOWNLOADS_KNOWN_HOSTS the pinned `known_hosts` line of that host
#
# Archives and checksums go first; `latest.json` goes last, so a client never
# sees a tag whose files are not there yet. Only real release tags are
# published (vYYYY.M.D.N), never branch builds.

case "$TAG" in
  v[0-9]*.[0-9]*.[0-9]*) ;;
  *)
    echo "not a release tag ($TAG); nothing to publish"
    exit 0
    ;;
esac

if [ -z "${QUEWD_DOWNLOADS_HOST:-}" ] || [ -z "${QUEWD_DOWNLOADS_SSH_KEY:-}" ] || [ -z "${QUEWD_DOWNLOADS_KNOWN_HOSTS:-}" ]; then
  echo "Quewd downloads are not configured (QUEWD_DOWNLOADS_HOST / _KNOWN_HOSTS / _SSH_KEY); not publishing" >&2
  exit 1
fi

out=$(mktemp -d)
found=0
for archive in release-artifacts/quewd-desktop-"$TAG"-*.tar.gz release-artifacts/quewd-desktop-"$TAG"-*.zip; do
  [ -e "$archive" ] || continue
  [ -e "$archive.sha256" ] || { echo "missing $archive.sha256" >&2; exit 1; }
  cp "$archive" "$archive.sha256" "$out/"
  found=$((found + 1))
done
[ "$found" -gt 0 ] || { echo "no quewd-desktop archives for $TAG in release-artifacts" >&2; exit 1; }

cp crates/coding_agent_worker/install/install.sh crates/coding_agent_worker/install/install.ps1 "$out/"
printf '{"tag_name":"%s"}\n' "$TAG" > "$out/latest.json.new"

key=$(mktemp)
known=$(mktemp)
trap 'rm -f "$key" "$known"' EXIT
printf '%s\n' "$QUEWD_DOWNLOADS_SSH_KEY" > "$key"
chmod 600 "$key"
printf '%s\n' "$QUEWD_DOWNLOADS_KNOWN_HOSTS" > "$known"
ssh_cmd="ssh -i $key -o IdentitiesOnly=yes -o UserKnownHostsFile=$known -o StrictHostKeyChecking=yes"

# The remote side is locked to the download folder, so the destination is "/".
rsync -e "$ssh_cmd" --archive --exclude latest.json.new "$out"/ "$QUEWD_DOWNLOADS_HOST":/
rsync -e "$ssh_cmd" --archive "$out/latest.json.new" "$QUEWD_DOWNLOADS_HOST":/latest.json
echo "published $found archives for $TAG"
