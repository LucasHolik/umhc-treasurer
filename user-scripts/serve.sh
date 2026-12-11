#!/usr/bin/env sh
# Serve the repository root at http://localhost:8000.
set -eu
cd "$(dirname "$0")/.."
if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server 8000
fi
if command -v python >/dev/null 2>&1; then
  exec python -m http.server 8000
fi
exec npx -y serve . -l 8000
