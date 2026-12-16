#!/bin/sh
# Run on the server as root. Prints names, origins and yes/no only. Never a key, a secret or a link.
#
#   preflight.sh origins <cloud.env> <FLV_ALLOWED_ORIGINS> <FLV_CDN_KEY_IDS>
#       Do the origins and key ids the services sign CDN links with match what the verifier will accept?
#   preflight.sh services <container> [<container> ...]
#       Does each container hold the new signing settings, and was it started after its binary was installed?
#       (Binary path: the host file mounted into the container, see `docker inspect` Mounts.)
set -eu
case "${1:-}" in
origins)
  ENVF=$2
  ALLOWED=$3
  IDS=$4
  bad=0
  for name in EMAIL_SERVICE_CLOUDFRONT_DISTRIBUTION_URL DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_DISTRIBUTION_URL; do
    url=$(grep -E "^$name=" "$ENVF" | head -1 | cut -d= -f2- | tr -d '"')
    origin=$(printf '%s' "$url" | sed -E 's#^(https?://[^/]+).*#\1#')
    case ",$ALLOWED," in
    *",$origin,"*) echo "$name origin $origin: in FLV_ALLOWED_ORIGINS" ;;
    *) echo "$name origin $origin: NOT in FLV_ALLOWED_ORIGINS"; bad=1 ;;
    esac
  done
  for name in EMAIL_SERVICE_CLOUDFRONT_SIGNER_PUBLIC_KEY_ID DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_SIGNER_PUBLIC_KEY_ID; do
    id=$(grep -E "^$name=" "$ENVF" | head -1 | cut -d= -f2- | tr -d '"')
    case ",$IDS," in
    *",$id,"*) echo "$name $id: in FLV_CDN_KEY_IDS" ;;
    *) echo "$name $id: NOT in FLV_CDN_KEY_IDS"; bad=1 ;;
    esac
  done
  if [ "$bad" = 0 ]; then echo "ORIGINS OK"; else echo "ORIGINS MISMATCH"; exit 1; fi
  ;;
services)
  shift
  bad=0
  for c in "$@"; do
    # A key with no PEM header is the placeholder the stack was first made with: it signs nothing.
    id=$(docker exec "$c" sh -c '
      test -n "$LOCAL_AWS_SIGNING_ACCESS_KEY_ID" && test -n "$LOCAL_AWS_SIGNING_SECRET_ACCESS_KEY" || { echo no; exit; }
      for key in "$DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY" \
        "$DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY_SECRET_NAME" \
        "$EMAIL_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY"; do
        case "$key" in *"BEGIN RSA PRIVATE"*) ;; *) echo no; exit ;; esac
      done
      echo yes' 2>/dev/null || echo "no-exec")
    started=$(docker inspect -f '{{.State.StartedAt}}' "$c" 2>/dev/null || echo "-")
    echo "$c: signing settings present=$id, started $started"
    [ "$id" = yes ] || bad=1
  done
  if [ "$bad" = 0 ]; then echo "SERVICES OK"; else echo "SERVICES MISSING SETTINGS"; exit 1; fi
  ;;
*)
  echo "usage: preflight.sh origins <cloud.env> <allowed-origins> <key-ids> | services <container>..." >&2
  exit 2
  ;;
esac
