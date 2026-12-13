#!/bin/bash
# Score the chat merge check with the real fast model. Never prints a key.
#   tests/merge_judgement/run.sh [held_out|tuning|all]
# The key: OPENROUTER_API_KEY or ANTHROPIC_API_KEY from the environment, or from
# the dotenv file AI_KEYS_FILE names.
set -euo pipefail
cd "$(dirname "$0")/../.."

if [ -n "${AI_KEYS_FILE:-}" ]; then
  # Read once, so it may also be a pipe.
  keys=$(cat "$AI_KEYS_FILE")
  for name in OPENROUTER_API_KEY ANTHROPIC_API_KEY; do
    value=$(sed -n "s/^\(export \)\{0,1\}$name=//p" <<<"$keys" | tail -1 | tr -d "\"'\r")
    if [ -n "$value" ]; then export "$name=$value"; fi
  done
  unset keys value
fi
if [ -z "${OPENROUTER_API_KEY:-}${ANTHROPIC_API_KEY:-}" ]; then
  echo "Set OPENROUTER_API_KEY or ANTHROPIC_API_KEY, or AI_KEYS_FILE to a file that has one." >&2
  exit 2
fi

# The model router wants every provider's key to exist; only the one above is used.
for name in ANTHROPIC_API_KEY OPENAI_API_KEY CEREBRAS_API_KEY FIREWORK_API_KEY GOOGLE_GENERATIVE_AI_API_KEY; do
  if [ -z "${!name:-}" ]; then export "$name=unused"; fi
done
export MERGE_EVAL_SET="${1:-held_out}" SQLX_OFFLINE=true
cargo test -p agent_session --test merge_judgement -- --ignored --nocapture
