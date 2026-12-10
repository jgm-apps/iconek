#!/usr/bin/env bash
# Run Conek on this Mac or Linux computer. Needs Node.js 22.13+ from https://nodejs.org
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Conek needs Node.js. Download the LTS version from https://nodejs.org, install it, then run this again."
  exit 1
fi
exec node scripts/start-local.mjs "$@"
