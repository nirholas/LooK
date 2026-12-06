import { describe, it, expect, vi, afterEach } from 'vitest';
import { newLiveSessionId } from '../../src/v2/security.js';

// The live session id is the only thing that addresses
// /api/live/:sessionId/{pause,resume,stop}, so it must not be guessable.
describe('newLiveSessionId', () => {
  afterEach(() => vi.restoreAllMocks());

  it('never calls Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    newLiveSessionId();
    expect(spy).not.toHaveBeenCalled();
  });

  it('carries a full random UUID after the live- prefix', () => {
    expect(newLiveSessionId()).toMatch(/^live-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 2000 }, () => newLiveSessionId()));
    expect(seen.size).toBe(2000);
  });
});
