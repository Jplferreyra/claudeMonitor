import { describe, it, expect } from 'vitest';
import { parseJsonlLines } from '../src/fileWatcher.js';

describe('parseJsonlLines', () => {
  it('parses complete lines and returns new offset', () => {
    const content = '{"a":1}\n{"b":2}\n';
    const { lines, newOffset } = parseJsonlLines(content, 0);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({ a: 1 });
    expect(newOffset).toBe(content.length);
  });

  it('skips incomplete last line (no trailing newline)', () => {
    const content = '{"a":1}\n{"b":2}';
    const { lines, newOffset } = parseJsonlLines(content, 0);
    expect(lines).toHaveLength(1);
    expect(newOffset).toBe('{"a":1}\n'.length);
  });

  it('resumes from byte offset', () => {
    const content = '{"a":1}\n{"b":2}\n';
    const offset = '{"a":1}\n'.length;
    const { lines, newOffset } = parseJsonlLines(content, offset);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({ b: 2 });
    expect(newOffset).toBe(content.length);
  });

  it('returns empty when no new complete lines', () => {
    const { lines } = parseJsonlLines('{"a":1}', 0);
    expect(lines).toHaveLength(0);
  });

  it('silently skips malformed JSON lines', () => {
    const content = 'bad json\n{"a":1}\n';
    const { lines } = parseJsonlLines(content, 0);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({ a: 1 });
  });
});
