#!/bin/sh
# Mints CDN links with the private key (the way the email service does) and asks the verifier about them.
# Prints only HTTP codes. Expect: genuine 200, other file 403, other origin 403, PUT 403.
#
#   cdn-link-check.sh <private-key.pem> <origin> <key-id> <verifier host:port>
#
# <origin> must be the origin the email service signs with: the origin of EMAIL_SERVICE_CLOUDFRONT_DISTRIBUTION_URL.
set -eu
KEY=$1
ORIGIN=$2
KEYID=$3
VERIFIER=$4
P=/local-storage/macro-email-attachments/macro%7Ca%40b.com%2Fcheck%2F1
NOW=$(date +%s)
EXP=$((NOW + 300))

sign() {
  printf '{"Statement":[{"Resource":"%s","Condition":{"DateLessThan":{"AWS:EpochTime":%s}}}]}' "$1" "$EXP" \
    | openssl dgst -sha1 -sign "$KEY" | openssl base64 -A | tr '+=/' '-_~'
}

ask() {
  curl -s -o /dev/null -w '%{http_code}' -H "X-Forwarded-Method: $1" -H "X-Forwarded-Uri: $2" "http://$VERIFIER/verify"
}

SIG=$(sign "$ORIGIN$P")
echo "genuine link, signed for $ORIGIN: $(ask GET "$P?Expires=$EXP&Signature=$SIG&Key-Pair-Id=$KEYID")"
echo "same signature, other file:       $(ask GET "${P}9?Expires=$EXP&Signature=$SIG&Key-Pair-Id=$KEYID")"
OTHER=$(sign "https://not-the-origin.example$P")
echo "signed for another origin:        $(ask GET "$P?Expires=$EXP&Signature=$OTHER&Key-Pair-Id=$KEYID")"
echo "genuine link used for PUT:        $(ask PUT "$P?Expires=$EXP&Signature=$SIG&Key-Pair-Id=$KEYID")"
