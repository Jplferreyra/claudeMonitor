import fs from 'fs';
import path from 'path';
import chokidar from 'chokidar';
import { SessionStore } from './sessionStore.js';
import { config } from './config.js';

export interface ParseResult {
  lines: unknown[];
  newOffset: number;
}

/** Pure function: parses complete JSONL lines from a string starting at byteOffset */
export function parseJsonlLines(content: string, byteOffset: number): ParseResult {
  const slice = content.slice(byteOffset);
  const lastNewline = slice.lastIndexOf('\n');
  if (lastNewline === -1) return { lines: [], newOffset: byteOffset };

  const complete = slice.slice(0, lastNewline);
  const newOffset = byteOffset + lastNewline + 1;

  const lines: unknown[] = [];
  for (const line of complete.split('\n')) {
    if (!line.trim()) continue;
    try {
      lines.push(JSON.parse(line));
    } catch {
      // skip malformed lines
    }
  }
  return { lines, newOffset };
}

/** Reads a session's JSONL file from byte 0 and returns all parsed lines */
export function readFullJsonl(filePath: string): unknown[] {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return parseJsonlLines(content, 0).lines;
  } catch {
    return [];
  }
}

/** Starts chokidar watcher and feeds new JSONL lines into the store */
export function startFileWatcher(store: SessionStore): void {
  const offsets = new Map<string, number>();

  const handleFile = (filePath: string) => {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const offset = offsets.get(filePath) ?? 0;
      const { lines, newOffset } = parseJsonlLines(content, offset);
      offsets.set(filePath, newOffset);

      const sessionId = path.basename(filePath, '.jsonl');
      // track the full file path so the Audit HTTP endpoint can read it
      store.setFilePath(sessionId, filePath);

      for (const line of lines as Record<string, unknown>[]) {
        // Extract parent session id from first metadata line if present
        if (line.type === 'meta' && typeof line.parentSessionId === 'string') {
          store.setParent(sessionId, line.parentSessionId);
        }
        if (line.type === 'meta' && typeof line.cwd === 'string') {
          store.setWorkingDir(sessionId, line.cwd);
        }
        if (line.type === 'user' && typeof line.content === 'string') {
          store.addEvent(sessionId, {
            type: 'user_message',
            summary: line.content.slice(0, 120),
            fullContent: line.content as string,
            timestamp: typeof line.ts === 'number' ? line.ts : Date.now(),
          });
        }
        if (line.type === 'assistant' && typeof line.content === 'string') {
          store.addEvent(sessionId, {
            type: 'agent_message',
            summary: (line.content as string).split('\n')[0].slice(0, 120),
            fullContent: line.content as string,
            timestamp: typeof line.ts === 'number' ? line.ts : Date.now(),
          });
        }
      }
    } catch {
      // file read errors are transient; ignore
    }
  };

  chokidar
    .watch(`${config.claudeProjectsDir}/**/*.jsonl`, { ignoreInitial: false })
    .on('add', handleFile)
    .on('change', handleFile);
}
