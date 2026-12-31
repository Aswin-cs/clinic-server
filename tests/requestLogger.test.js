import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { requestLogger } from '../middleware/requestLogger.js';

function runLogger({ method, url, statusCode, staff = null }) {
  const logs = [];
  const warns = [];
  const errors = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;

  console.log = (msg) => logs.push(msg);
  console.warn = (msg) => warns.push(msg);
  console.error = (msg) => errors.push(msg);

  const req = { method, originalUrl: url, staff };
  const res = new EventEmitter();
  res.statusCode = statusCode;
  let nextCalled = false;

  try {
    requestLogger(req, res, () => {
      nextCalled = true;
    });
    res.emit('finish');
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
  }

  return { logs, warns, errors, nextCalled };
}

describe('requestLogger', () => {
  it('logs 2xx responses with console.log and caller info', () => {
    const out = runLogger({
      method: 'GET',
      url: '/api/clinic/patients',
      statusCode: 200,
      staff: { role: 'ADMIN', email: 'admin@careplus.clinic' },
    });
    assert.equal(out.nextCalled, true);
    assert.equal(out.logs.length, 1);
    assert.match(out.logs[0], /GET \/api\/clinic\/patients -> 200/);
    assert.match(out.logs[0], /ADMIN: admin@careplus\.clinic/);
  });

  it('logs 4xx with console.warn and 5xx with console.error', () => {
    const warnOut = runLogger({
      method: 'POST',
      url: '/api/auth/login',
      statusCode: 401,
    });
    assert.equal(warnOut.warns.length, 1);
    assert.match(warnOut.warns[0], /\[guest\]/);

    const errOut = runLogger({
      method: 'POST',
      url: '/api/ai/chat',
      statusCode: 500,
    });
    assert.equal(errOut.errors.length, 1);
    assert.match(errOut.errors[0], /-> 500/);
  });
});
