/**
 * JWT signing secret: no hardcoded fallback, a 256-bit minimum, and a pinned
 * algorithm. A token signed with the old published default must not verify.
 */

import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';

import { generateToken, verifyToken, resolveJwtSecret } from '../../src/auth/middleware.js';

const user = { id: 'u1', email: 'a@example.com', plan: 'free' };

describe('JWT secret', () => {
  it('does not accept a token signed with the old hardcoded default secret', () => {
    const forged = jwt.sign({ userId: 'u1', email: 'a@example.com', plan: 'enterprise' }, 'look-dev-secret-change-in-production', { expiresIn: '1h' });
    expect(verifyToken(forged)).toBeNull();
  });

  it('round-trips a token signed by this process', () => {
    const payload = verifyToken(generateToken(user));
    expect(payload).toMatchObject({ userId: 'u1', email: 'a@example.com', plan: 'free' });
  });

  it('rejects alg none and a token signed with another HMAC algorithm', () => {
    const none = jwt.sign({ userId: 'u1' }, '', { algorithm: 'none' });
    expect(verifyToken(none)).toBeNull();
    const secret = resolveJwtSecret({ JWT_SECRET: 'x'.repeat(40) });
    const hs512 = jwt.sign({ userId: 'u1' }, secret, { algorithm: 'HS512' });
    expect(jwt.decode(hs512, { complete: true }).header.alg).toBe('HS512');
    expect(verifyToken(hs512)).toBeNull();
  });

  it('refuses to start in production without JWT_SECRET', () => {
    expect(() => resolveJwtSecret({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET is required in production/);
  });

  it('refuses a secret shorter than 256 bits', () => {
    expect(() => resolveJwtSecret({ JWT_SECRET: 'short', NODE_ENV: 'production' })).toThrow(/at least 32 characters/);
    expect(() => resolveJwtSecret({ JWT_SECRET: 'short' })).toThrow(/at least 32 characters/);
  });

  it('uses a configured secret as is', () => {
    const configured = 'c'.repeat(48);
    expect(resolveJwtSecret({ JWT_SECRET: configured, NODE_ENV: 'production' })).toBe(configured);
  });

  it('mints a random 32-byte secret outside production when none is set', () => {
    const a = resolveJwtSecret({});
    const b = resolveJwtSecret({});
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(b).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });
});

describe('generateId', () => {
  it('draws from crypto.randomInt, not Math.random', async () => {
    const { generateId } = await import('../../src/v2/utils.js');
    const original = Math.random;
    Math.random = () => { throw new Error('Math.random must not be used for ids'); };
    try {
      const id = generateId(16);
      expect(id).toMatch(/^[a-z0-9]{16}$/);
    } finally {
      Math.random = original;
    }
  });
});
