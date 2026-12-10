#!/usr/bin/env bash
# Start the 资源汇总站 box mirror.
# Usage:  ./start.sh          (port 3003)
#         PORT=8080 ./start.sh
set -e
cd "$(dirname "$0")"
export PORT="${PORT:-3003}"
exec node server.js
