#!/bin/sh
set -e

OLLAMA_URL="${VIGNA_OLLAMA_BASE_URL:-http://ollama:11434}"
MODEL="${VIGNA_OLLAMA_MODEL:-qwen2.5:1.5b}"

run_cmd() {
  # If already running as non-root (uid != 0), exec directly. Otherwise use su-exec.
  if [ "$(id -u)" != "0" ]; then
    exec "$@"
  else
    exec su-exec vigna "$@"
  fi
}

# When SKIP_OLLAMA_WAIT is true (e.g. sandbox-runner service), start the
# provided command directly without waiting for Ollama. The sandbox-runner
# does not need the application data directory.
if [ "${SKIP_OLLAMA_WAIT:-false}" = "true" ]; then
  echo "[VIGNA] Skipping Ollama wait (SKIP_OLLAMA_WAIT=true). Starting command: $*"
  run_cmd "$@"
fi

echo "[VIGNA] Waiting for Ollama at $OLLAMA_URL..."
until curl -sf "$OLLAMA_URL/api/tags" > /dev/null 2>&1; do
  echo "[VIGNA] Ollama not ready, waiting..."
  sleep 2
done

echo "[VIGNA] Ollama is ready. Pulling model $MODEL..."
curl -sf -X POST "$OLLAMA_URL/api/pull" \
  -H "Content-Type: application/json" \
  -d "{\"name\": \"$MODEL\"}" > /dev/null

echo "[VIGNA] Pull complete. Starting VIGNA server as non-root user..."
mkdir -p "${DATA_DIR:-/app/data}"
chown -R vigna:vigna "${DATA_DIR:-/app/data}"
run_cmd node server/dist/index.js
