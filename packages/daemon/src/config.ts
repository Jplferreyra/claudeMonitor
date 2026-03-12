export const config = {
  port: parseInt(process.env.CLAUDE_MONITOR_PORT ?? '40000', 10),
  ringBufferSize: parseInt(process.env.CLAUDE_MONITOR_BUFFER ?? '500', 10),
  claudeProjectsDir: process.env.CLAUDE_PROJECTS_DIR
    ?? `${process.env.HOME ?? process.env.USERPROFILE}/.claude/projects`,
  syncReplayCount: 50,
} as const;
