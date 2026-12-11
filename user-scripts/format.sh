#!/usr/bin/env sh
# Write Prettier formatting. Use `npm run format:check` to check only.
set -eu
cd "$(dirname "$0")/.."
exec npm run format
