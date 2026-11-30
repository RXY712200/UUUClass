#!/usr/bin/env bash
# Install the project token-tool adapter or owner-provided official executable.
set -euo pipefail
TOOL="${1:?usage: install-token-tool.sh <token-tool-executable>}"
test -x "$TOOL" || { echo "not executable" >&2; exit 1; }
install -d -m 700 /opt/uuuclass/private/bin
install -m 700 "$TOOL" /opt/uuuclass/private/bin/token-tool
echo "TOKEN_TOOL_INSTALLED /opt/uuuclass/private/bin/token-tool"
