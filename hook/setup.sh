#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# AgentGuard Hook Setup
#
# Installs the agentguard-hook binary and configures Claude Code to call it
# before every tool execution.
#
# Usage:
#   ./setup.sh                         # defaults (claude-code, localhost:3001)
#   ./setup.sh --agent=cursor          # label this machine as Cursor
#   ./setup.sh --backend=http://ag.internal:3001
#   ./setup.sh --uninstall             # remove hook and restore settings
#
# What this script does:
#   1. Copies agentguard-hook.js to ~/.local/bin/agentguard-hook (or /usr/local/bin)
#   2. Makes it executable
#   3. Merges AgentGuard hook entries into ~/.claude/settings.json
#
# Idempotent — safe to run multiple times.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

# ── Parse flags ───────────────────────────────────────────────────────────────
AGENT_ID="claude-code"
BACKEND_URL="http://localhost:3001"
UNINSTALL=false

for arg in "$@"; do
  case "$arg" in
    --agent=*)   AGENT_ID="${arg#--agent=}"   ;;
    --backend=*) BACKEND_URL="${arg#--backend=}" ;;
    --uninstall) UNINSTALL=true ;;
  esac
done

# ── Paths ─────────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOK_SOURCE="$SCRIPT_DIR/agentguard-hook.js"

# Prefer ~/.local/bin (no sudo needed); fall back to /usr/local/bin
if [ -d "$HOME/.local/bin" ] || mkdir -p "$HOME/.local/bin" 2>/dev/null; then
  HOOK_DEST="$HOME/.local/bin/agentguard-hook"
else
  HOOK_DEST="/usr/local/bin/agentguard-hook"
fi

CLAUDE_SETTINGS="$HOME/.claude/settings.json"

# ── Colours ───────────────────────────────────────────────────────────────────
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
ok()   { echo -e "${GREEN}✓${NC} $*"; }
warn() { echo -e "${YELLOW}⚠${NC}  $*"; }
err()  { echo -e "${RED}✗${NC} $*"; }

# ── Uninstall ─────────────────────────────────────────────────────────────────
if [ "$UNINSTALL" = true ]; then
  echo "Removing AgentGuard hook..."

  [ -f "$HOOK_DEST" ] && rm "$HOOK_DEST" && ok "Removed $HOOK_DEST"

  if [ -f "$CLAUDE_SETTINGS" ]; then
    # Remove agentguard-hook entries from PreToolUse and PostToolUse
    # Use node to safely manipulate JSON
    node - "$CLAUDE_SETTINGS" <<'JSEOF'
const fs   = require('fs');
const file = process.argv[2];   // argv[1] is '-' (stdin placeholder); file is argv[2]
const cfg  = JSON.parse(fs.readFileSync(file, 'utf8'));

const clean = (arr) =>
  (arr ?? []).filter(entry =>
    !JSON.stringify(entry).includes('agentguard-hook')
  );

if (cfg.hooks) {
  for (const event of Object.keys(cfg.hooks)) {
    cfg.hooks[event] = clean(cfg.hooks[event]);
  }
}

fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
console.log('Cleaned agentguard-hook entries from', file);
JSEOF
    ok "Updated $CLAUDE_SETTINGS"
  fi

  echo ""
  ok "AgentGuard hook uninstalled."
  exit 0
fi

# ── Pre-flight checks ─────────────────────────────────────────────────────────
echo ""
echo "╔══════════════════════════════════════════════╗"
echo "║        AgentGuard Hook Setup                 ║"
echo "╚══════════════════════════════════════════════╝"
echo ""
echo "  Agent ID:    $AGENT_ID"
echo "  Backend URL: $BACKEND_URL"
echo "  Hook dest:   $HOOK_DEST"
echo "  Settings:    $CLAUDE_SETTINGS"
echo ""

# Check node is available
if ! command -v node &>/dev/null; then
  err "Node.js is required but not found in PATH."
  err "Install it from https://nodejs.org/ and try again."
  exit 1
fi
ok "Node.js: $(node --version)"

# Check the hook source exists
if [ ! -f "$HOOK_SOURCE" ]; then
  err "Hook source not found at: $HOOK_SOURCE"
  exit 1
fi

# ── Install the hook binary ───────────────────────────────────────────────────
cp "$HOOK_SOURCE" "$HOOK_DEST"
chmod +x "$HOOK_DEST"

# Prepend shebang if not already set to a node path (the file uses #!/usr/bin/env node)
ok "Installed hook binary → $HOOK_DEST"

# Verify it's in PATH
if ! command -v agentguard-hook &>/dev/null; then
  warn "agentguard-hook is not in your PATH."
  warn "Add this to your shell profile (~/.zshrc or ~/.bashrc):"
  warn "  export PATH=\"\$HOME/.local/bin:\$PATH\""
  HOOK_CMD="$HOOK_DEST"
else
  HOOK_CMD="agentguard-hook"
fi

# ── Update ~/.claude/settings.json ───────────────────────────────────────────
mkdir -p "$(dirname "$CLAUDE_SETTINGS")"

# Use node to safely merge — handles missing file, existing hooks, etc.
HOOK_CMD_ESC="$HOOK_CMD" \
AGENT_ID_ESC="$AGENT_ID" \
BACKEND_URL_ESC="$BACKEND_URL" \
node - "$CLAUDE_SETTINGS" <<'JSEOF'
const fs      = require('fs');
const file    = process.argv[2];   // argv[1] is '-' (stdin placeholder); file is argv[2]
const hookCmd = process.env.HOOK_CMD_ESC;
const agentId = process.env.AGENT_ID_ESC;

// Build the hook command string
const hookCommand = `${hookCmd} --agent=${agentId}`;

// Load or create settings
let cfg = {};
try {
  cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch {
  // File doesn't exist yet — start fresh
}

cfg.hooks = cfg.hooks ?? {};

// Helper: add a hook entry if it's not already present
function addHook(event, entry) {
  cfg.hooks[event] = cfg.hooks[event] ?? [];
  const alreadyExists = cfg.hooks[event].some(e =>
    JSON.stringify(e).includes('agentguard-hook')
  );
  if (!alreadyExists) {
    cfg.hooks[event].push(entry);
  }
}

// PreToolUse — intercepts before every tool call
addHook('PreToolUse', {
  hooks: [{ type: 'command', command: hookCommand }],
});

fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
console.log('Updated', file);
JSEOF

ok "Updated Claude Code settings → $CLAUDE_SETTINGS"

# ── Verify backend is reachable ───────────────────────────────────────────────
echo ""
echo "Checking AgentGuard backend..."
if curl -sf "$BACKEND_URL/health" -o /dev/null 2>&1; then
  ok "Backend reachable at $BACKEND_URL"
else
  warn "Backend not reachable at $BACKEND_URL"
  warn "Start it with: cd agentguard/backend && npm run dev"
fi

# ── Done ──────────────────────────────────────────────────────────────────────
echo ""
echo "╔══════════════════════════════════════════════════════════╗"
echo "║  AgentGuard hook installed successfully.                 ║"
echo "║                                                          ║"
echo "║  Every Claude Code tool call is now evaluated by        ║"
echo "║  AgentGuard before execution.                           ║"
echo "║                                                          ║"
echo "║  Dashboard: http://localhost:3000                        ║"
echo "╚══════════════════════════════════════════════════════════╝"
echo ""
echo "  To test: start a new Claude Code session and run:"
echo "    gh pr merge 1   ← should be intercepted by AgentGuard"
echo ""
echo "  To uninstall: ./setup.sh --uninstall"
echo ""
