import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { authorize, protect } from '../middleware/authMiddleware.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('protect middleware', () => {
  it('returns 401 when neither cookie nor Bearer token is provided', async () => {
    const req = { cookies: {}, headers: {} };
    const res = createMockRes();
    let nextCalled = false;

    await protect(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.match(res.body.message, /no token/i);
  });
});

describe('authorize middleware', () => {
  it('calls next() when staff role is permitted', () => {
    const req = { staff: { role: 'DOCTOR' } };
    const res = createMockRes();
    let nextCalled = false;

    authorize('ADMIN', 'DOCTOR')(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(res.statusCode, 200);
  });

  it('returns 403 when staff role is missing or disallowed', () => {
    const req = { staff: { role: 'RECEPTIONIST' } };
    const res = createMockRes();
    let nextCalled = false;

    authorize('ADMIN')(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.match(res.body.message, /forbidden/i);

    const noStaffRes = createMockRes();
    authorize('ADMIN')({}, noStaffRes, () => {
      nextCalled = true;
    });
    assert.equal(noStaffRes.statusCode, 403);
  });
});
