import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaginationMeta,
  buildPatientSearchOr,
  escapeRegex,
  formatIsoDate,
  generateDatedCode,
  getBillAmounts,
  parseIndianPhone,
  parsePagination,
  pickDefinedFields,
  sanitizeStringList,
} from '../utils/validators.js';

describe('parseIndianPhone', () => {
  it('accepts valid 10-digit Indian mobile numbers and trims whitespace', () => {
    assert.equal(parseIndianPhone(' 9876543210 '), '9876543210');
    assert.equal(parseIndianPhone('6000000001'), '6000000001');
  });

  it('throws a 400 error for invalid phone numbers', () => {
    for (const bad of ['', '12345', '5876543210', '98765432101', 'abcdefghij']) {
      assert.throws(
        () => parseIndianPhone(bad),
        (err) => err.statusCode === 400
      );
    }
  });
});

describe('escapeRegex', () => {
  it('escapes regex metacharacters safely', () => {
    assert.equal(escapeRegex('a+b*(c)?[d].$'), 'a\\+b\\*\\(c\\)\\?\\[d\\]\\.\\$');
    assert.equal(escapeRegex(null), '');
  });
});

describe('pickDefinedFields', () => {
  it('picks only allowlisted keys whose values are not undefined', () => {
    const result = pickDefinedFields(
      { name: 'Dr. Nair', role: 'DOCTOR', password: 'secret', extra: undefined },
      ['name', 'role', 'extra', 'missing']
    );
    assert.deepEqual(result, { name: 'Dr. Nair', role: 'DOCTOR' });
  });
});

describe('sanitizeStringList', () => {
  it('trims entries, removes blanks, and returns [] for non-arrays', () => {
    assert.deepEqual(sanitizeStringList([' Dust ', '', '   ', 'Peanuts']), [
      'Dust',
      'Peanuts',
    ]);
    assert.deepEqual(sanitizeStringList('not-an-array'), []);
  });
});

describe('formatIsoDate & generateDatedCode', () => {
  it('formats valid dates as YYYY-MM-DD and returns empty string for invalid values', () => {
    assert.equal(formatIsoDate('2026-12-30T10:00:00.000Z'), '2026-12-30');
    assert.equal(formatIsoDate(null), '');
    assert.equal(formatIsoDate('invalid'), '');
  });

  it('generates prefixed date-stamped uppercase hex codes', () => {
    const code = generateDatedCode('INV', 2);
    assert.match(code, /^INV-\d{8}-[0-9A-F]{4}$/);
    const uhid = generateDatedCode('CLN', 3);
    assert.match(uhid, /^CLN-\d{8}-[0-9A-F]{6}$/);
  });
});

describe('buildPatientSearchOr', () => {
  it('returns null for empty input and escaped 3-field $or array otherwise', () => {
    assert.equal(buildPatientSearchOr('   '), null);
    assert.deepEqual(buildPatientSearchOr('a+b'), [
      { fullName: { $regex: 'a\\+b', $options: 'i' } },
      { phone: { $regex: 'a\\+b', $options: 'i' } },
      { uhid: { $regex: 'a\\+b', $options: 'i' } },
    ]);
  });
});

describe('getBillAmounts', () => {
  it('returns explicit totals and clamps negative dueAmount to 0', () => {
    assert.deepEqual(
      getBillAmounts({ grandTotal: 900, amountPaid: 300, dueAmount: 600 }),
      { grandTotal: 900, paidAmt: 300, dueAmt: 600 }
    );
    assert.deepEqual(
      getBillAmounts({ grandTotal: 900, amountPaid: 900, dueAmount: -20 }),
      { grandTotal: 900, paidAmt: 900, dueAmt: 0 }
    );
  });

  it('falls back to paymentStatus when amountPaid/dueAmount are omitted', () => {
    assert.deepEqual(
      getBillAmounts({ grandTotal: 450, paymentStatus: 'Paid' }),
      { grandTotal: 450, paidAmt: 450, dueAmt: 0 }
    );
    assert.deepEqual(
      getBillAmounts({ grandTotal: 450, paymentStatus: 'Pending' }),
      { grandTotal: 450, paidAmt: 0, dueAmt: 450 }
    );
  });
});

describe('parsePagination & buildPaginationMeta', () => {
  it('parses bounded page, limit, and skip values', () => {
    assert.deepEqual(parsePagination({ page: '3', limit: '20' }, 50, 100), {
      page: 3,
      limit: 20,
      skip: 40,
    });
    assert.deepEqual(parsePagination({ page: '-1', limit: '999' }, 20, 50), {
      page: 1,
      limit: 50,
      skip: 0,
    });
  });

  it('builds pagination metadata with minimum 1 totalPages', () => {
    assert.deepEqual(buildPaginationMeta(0, 1, 20), {
      total: 0,
      page: 1,
      limit: 20,
      totalPages: 1,
    });
    assert.deepEqual(buildPaginationMeta(45, 2, 20), {
      total: 45,
      page: 2,
      limit: 20,
      totalPages: 3,
    });
  });
});
