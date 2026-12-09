/**
 * API key routes: create, list and revoke run against the real SQLite schema
 * and the real Express router. The routes were written with CommonJS require()
 * calls inside an ES module, which throws ReferenceError at request time.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { initDatabase, getDatabase, User } from '../../src/db/index.js';
import { generateToken } from '../../src/auth/middleware.js';
import authRouter from '../../src/auth/routes.js';

describe('auth API key routes', () => {
  let server;
  let baseUrl;
  let tmpDir;
  let authHeaders;

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'look-auth-'));
    initDatabase(join(tmpDir, 'test.db'));

    const user = User.create({
      email: 'keys@example.com',
      passwordHash: 'not-used',
      name: 'Key Owner'
    });
    getDatabase().prepare("UPDATE users SET plan = 'pro' WHERE id = ?").run(user.id);
    authHeaders = {
      authorization: `Bearer ${generateToken({ ...user, plan: 'pro' })}`,
      'content-type': 'application/json'
    };

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/auth', authRouter);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    getDatabase().close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates an API key and returns the secret exactly once', async () => {
    const res = await fetch(`${baseUrl}/auth/api-keys`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: 'ci' })
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.key).toMatch(/^lk_live_[0-9a-f]{48}$/);
    expect(body.keyPrefix).toBe(body.key.substring(0, 12));
  });

  it('lists keys without exposing the secret, then revokes one', async () => {
    const listRes = await fetch(`${baseUrl}/auth/api-keys`, { headers: authHeaders });
    expect(listRes.status).toBe(200);
    const { keys } = await listRes.json();
    expect(keys.length).toBeGreaterThan(0);
    expect(keys[0]).not.toHaveProperty('key');

    const delRes = await fetch(`${baseUrl}/auth/api-keys/${keys[0].id}`, {
      method: 'DELETE',
      headers: authHeaders
    });
    expect(delRes.status).toBe(200);

    const after = await (await fetch(`${baseUrl}/auth/api-keys`, { headers: authHeaders })).json();
    expect(after.keys.find((k) => k.id === keys[0].id)).toBeUndefined();
  });
});
