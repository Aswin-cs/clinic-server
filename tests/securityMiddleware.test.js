import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  rejectMongoOperators,
  sanitizeSpreadsheetCell,
  securityHeaders,
} from '../middleware/securityMiddleware.js';

function createMockRes() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    body: null,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('securityHeaders', () => {
  it('sets hardened response headers and calls next()', () => {
    const res = createMockRes();
    let nextCalled = false;
    securityHeaders({}, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['cross-origin-resource-policy'], 'same-site');
  });
});

describe('rejectMongoOperators', () => {
  it('blocks $-prefixed and dotted keys in body/query/params', () => {
    for (const req of [
      { body: { email: { $ne: '' } }, query: {}, params: {} },
      { body: {}, query: { 'patient.role': 'ADMIN' }, params: {} },
      { body: { items: [{ $gt: 0 }] }, query: {}, params: {} },
    ]) {
      const res = createMockRes();
      let nextCalled = false;
      rejectMongoOperators(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 400);
    }
  });

  it('allows normal safe payloads', () => {
    const req = {
      body: { fullName: 'Ananya Sharma', allergies: ['Dust'] },
      query: { search: 't555', page: '1' },
      params: { id: '507f1f77bcf86cd799439011' },
    };
    const res = createMockRes();
    let nextCalled = false;
    rejectMongoOperators(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(res.statusCode, 200);
  });
});

describe('sanitizeSpreadsheetCell', () => {
  it('prefixes dangerous Excel formula characters with a single quote', () => {
    assert.equal(sanitizeSpreadsheetCell('=CMD()'), "'=CMD()");
    assert.equal(sanitizeSpreadsheetCell('+91 9876543210'), "'+91 9876543210");
    assert.equal(sanitizeSpreadsheetCell('-100'), "'-100");
    assert.equal(sanitizeSpreadsheetCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(sanitizeSpreadsheetCell('Ananya Sharma'), 'Ananya Sharma');
    assert.equal(sanitizeSpreadsheetCell(null), '');
  });
});
