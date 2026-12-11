#!/usr/bin/env sh
# Run the full test suite.
set -eu
cd "$(dirname "$0")/.."
exec npm test
