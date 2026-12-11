#!/usr/bin/env sh
# Install the development dependencies for the app.
set -eu
cd "$(dirname "$0")/.."
exec npm install
