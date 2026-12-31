import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateBillingByPatient,
  buildExportFilename,
  buildPatientExportRows,
  buildPatientsWorkbook,
} from '../utils/patientExport.js';

const PATIENTS = [
  {
    _id: 'p1',
    uhid: 'CLN-1',
    fullName: '=HYPERLINK("bad")',
    phone: '9999999999',
    relation: 'Self',
    age: 30,
    gender: 'Female',
    allergies: ['Dust'],
    chronicConditions: [],
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    _id: 'p2',
    uhid: 'CLN-2',
    fullName: 'Raju',
    phone: '8888888888',
    relation: 'Self',
    age: 42,
    gender: 'Male',
    allergies: [],
    chronicConditions: ['Diabetes'],
    createdAt: '2026-12-02T00:00:00.000Z',
  },
  {
    _id: 'p3',
    uhid: 'CLN-3',
    fullName: 'Meera',
    phone: '7777777777',
    relation: 'Self',
    age: 25,
    gender: 'Female',
    createdAt: '2026-12-03T00:00:00.000Z',
  },
];

const BILLS = [
  { patientId: 'p1', grandTotal: 1000, amountPaid: 400, dueAmount: 600, paymentStatus: 'Partially Paid' },
  { patientId: 'p2', grandTotal: 500, amountPaid: 0, dueAmount: 500, paymentStatus: 'Pending' },
  { patientId: 'p3', grandTotal: 300, amountPaid: 300, dueAmount: 0, paymentStatus: 'Paid' },
  { patientId: 'p3', grandTotal: 200, amountPaid: 0, dueAmount: 200, paymentStatus: 'Refunded' },
];

describe('aggregateBillingByPatient', () => {
  it('ignores Refunded bills when totaling dues and tracks partial flags', () => {
    const map = aggregateBillingByPatient(BILLS);
    assert.equal(map.get('p1').hasPartial, true);
    assert.equal(map.get('p1').totalDue, 600);
    assert.equal(map.get('p2').hasPartial, false);
    assert.equal(map.get('p2').totalDue, 500);
    assert.equal(map.get('p3').totalDue, 0);
  });
});

describe('buildPatientExportRows', () => {
  it('filters dues and partialOnly accurately', () => {
    const dues = buildPatientExportRows(PATIENTS, BILLS, { mode: 'dues' });
    assert.deepEqual(
      dues.map((r) => r.patient._id),
      ['p1', 'p2']
    );

    const partial = buildPatientExportRows(PATIENTS, BILLS, {
      mode: 'dues',
      partialOnly: true,
    });
    assert.deepEqual(
      partial.map((r) => r.patient._id),
      ['p1']
    );
  });

  it('sorts by phone in family mode', () => {
    const families = buildPatientExportRows(PATIENTS, BILLS, { mode: 'family' });
    assert.deepEqual(
      families.map((r) => r.patient._id),
      ['p3', 'p2', 'p1']
    );
  });
});

describe('buildExportFilename & buildPatientsWorkbook', () => {
  it('generates mode-specific xlsx filenames', () => {
    assert.match(buildExportFilename({ mode: 'all' }), /^patients-all-\d{4}-\d{2}-\d{2}\.xlsx$/);
    assert.match(
      buildExportFilename({ mode: 'dues', partialOnly: true }),
      /^patients-dues-partial-\d{4}-\d{2}-\d{2}\.xlsx$/
    );
    assert.match(
      buildExportFilename({ mode: 'family' }),
      /^patients-families-\d{4}-\d{2}-\d{2}\.xlsx$/
    );
  });

  it('builds a workbook with frozen header row and formula-sanitized cells', () => {
    const rows = buildPatientExportRows(PATIENTS, BILLS);
    const workbook = buildPatientsWorkbook(rows);
    const sheet = workbook.getWorksheet('Patients');
    assert.ok(sheet);
    assert.equal(sheet.views[0].ySplit, 1);
    assert.equal(sheet.getRow(2).getCell('fullName').value, "'=HYPERLINK(\"bad\")");
    assert.equal(sheet.getRow(2).getCell('phone').value, "'+91 9999999999");
    assert.equal(sheet.getRow(2).getCell('totalDue').value, 600);
  });
});
