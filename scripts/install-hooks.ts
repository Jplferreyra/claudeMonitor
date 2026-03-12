import fs from 'fs';
import os from 'os';
import path from 'path';

const PORT = process.env.CLAUDE_MONITOR_PORT ?? '40000';
const SETTINGS_PATH = path.join(os.homedir(), '.claude', 'settings.json');
const HOOK_COMMAND = 'claudemonitor-hook';
const IS_WINDOWS = process.platform === 'win32';

// ── 1. Patch ~/.claude/settings.json ─────────────────────────────────────

let settings: Record<string, unknown> = {};
if (fs.existsSync(SETTINGS_PATH)) {
  settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
}

const hooks = (settings.hooks ?? {}) as Record<string, unknown[]>;
const HOOK_EVENTS = ['PreToolUse', 'PostToolUse', 'Stop', 'Notification'];
const HOOK_ENTRY = { type: 'command', command: HOOK_COMMAND };

for (const event of HOOK_EVENTS) {
  if (!hooks[event]) hooks[event] = [];
  const existing = hooks[event] as Array<Record<string, unknown>>;
  // idempotent: skip if already present
  const alreadyPresent = existing.some(e =>
    Array.isArray(e.hooks) &&
    (e.hooks as Array<Record<string, unknown>>).some(h => h.command === HOOK_COMMAND)
  );
  if (!alreadyPresent) {
    const matcher = event === 'PreToolUse' || event === 'PostToolUse'
      ? { matcher: '*', hooks: [HOOK_ENTRY] }
      : { hooks: [HOOK_ENTRY] };
    existing.push(matcher);
  }
}

settings.hooks = hooks;
fs.mkdirSync(path.dirname(SETTINGS_PATH), { recursive: true });
fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2));
console.log(`✓ Patched ${SETTINGS_PATH}`);

// ── 2. Install hook script to PATH ───────────────────────────────────────

const scriptDir = path.join(os.homedir(), '.local', 'bin');
fs.mkdirSync(scriptDir, { recursive: true });

if (IS_WINDOWS) {
  const src = path.resolve('scripts/claudemonitor-hook.ps1');
  const dest = path.join(scriptDir, 'claudemonitor-hook.ps1');
  const content = fs.readFileSync(src, 'utf8').replace('__PORT__', PORT);
  fs.writeFileSync(dest, content);
  console.log(`✓ Installed ${dest}`);
} else {
  const src = path.resolve('scripts/claudemonitor-hook.sh');
  const dest = path.join(scriptDir, HOOK_COMMAND);
  const content = fs.readFileSync(src, 'utf8').replace('__PORT__', PORT);
  fs.writeFileSync(dest, content, { mode: 0o755 });
  console.log(`✓ Installed ${dest}`);
}

console.log(`\nclaudeMonitor hooks installed. Start the daemon with: npm start`);
