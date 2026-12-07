#!/usr/bin/env bash
# Ensure the native engine is available for the Claude Code plugin.
# Reuse the universal installer so there is one install path to maintain.
set -euo pipefail

PLUGIN_DIR="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
ENGINE_DIR="${PDF_TO_TEXT_HOME:-$HOME/.pdf-to-text}"
WANT="$(tr -d '[:space:]' < "$PLUGIN_DIR/VERSION" 2>/dev/null || echo latest)"
HAVE="$(cat "$ENGINE_DIR/VERSION" 2>/dev/null || true)"

# Already installed at the plugin's pinned version: nothing to do.
if [ -x "$ENGINE_DIR/bin/pdf-to-text" ] && [ "$HAVE" = "v$WANT" ]; then
  exit 0
fi

mkdir -p "$ENGINE_DIR"
echo "[pdf-to-text] Installing engine v${WANT}..."
if [ -n "$HAVE" ]; then echo "$HAVE" > "$ENGINE_DIR/just-upgraded-from"; fi
bash "$PLUGIN_DIR/install.sh" --engine-only --version "v$WANT"
