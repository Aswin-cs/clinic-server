import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  aiLimiter,
  apiLimiter,
  authLimiter,
  exportLimiter,
  otpLimiter,
} from '../middleware/rateLimitMiddleware.js';

describe('rateLimitMiddleware', () => {
  it('exports valid Express middleware functions for every limiter', () => {
    for (const limiter of [apiLimiter, authLimiter, otpLimiter, aiLimiter, exportLimiter]) {
      assert.equal(typeof limiter, 'function');
    }
  });

  it('attaches standard RateLimit headers and skips /health', async () => {
    const app = express();
    app.use('/api', apiLimiter);
    app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
    app.get('/api/ping', (req, res) => res.json({ pong: true }));

    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });

    try {
      const { port } = server.address();

      const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get('ratelimit-limit'), null);

      const pingRes = await fetch(`http://127.0.0.1:${port}/api/ping`);
      assert.equal(pingRes.status, 200);
      assert.equal(pingRes.headers.get('ratelimit-limit'), '120');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('returns 429 JSON once exportLimiter threshold (10/min) is exceeded', async () => {
    const app = express();
    app.get('/export', exportLimiter, (req, res) => res.json({ ok: true }));

    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });

    try {
      const { port } = server.address();
      for (let i = 0; i < 10; i += 1) {
        const res = await fetch(`http://127.0.0.1:${port}/export`);
        assert.equal(res.status, 200);
      }

      const blocked = await fetch(`http://127.0.0.1:${port}/export`);
      assert.equal(blocked.status, 429);
      const body = await blocked.json();
      assert.match(body.message, /too many excel export requests/i);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
