import { describe, it, expect } from 'vitest';
import { computeBackoff } from '../hooks/useWebSocket.js';

describe('computeBackoff', () => {
  it('starts at 1000ms', () => expect(computeBackoff(0)).toBe(1000));
  it('doubles each attempt', () => expect(computeBackoff(1)).toBe(2000));
  it('caps at 30000ms', () => expect(computeBackoff(10)).toBe(30000));
});
