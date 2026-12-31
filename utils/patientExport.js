import ExcelJS from 'exceljs';
import { sanitizeSpreadsheetCell } from '../middleware/securityMiddleware.js';
import { formatIsoDate, getBillAmounts } from './validators.js';

const EMPTY_STATS = {
  totalBilled: 0,
  totalPaid: 0,
  totalDue: 0,
  hasPartial: false,
  billCount: 0,
};

const PATIENT_EXPORT_COLUMNS = [
  { header: 'UHID', key: 'uhid', width: 20 },
  { header: 'Full Name', key: 'fullName', width: 24 },
  { header: 'Relation', key: 'relation', width: 12 },
  { header: 'Age', key: 'age', width: 8 },
  { header: 'Gender', key: 'gender', width: 10 },
  { header: 'Phone', key: 'phone', width: 16 },
  { header: 'Blood Group', key: 'bloodGroup', width: 12 },
  { header: 'Allergies', key: 'allergies', width: 24 },
  { header: 'Chronic Conditions', key: 'chronicConditions', width: 24 },
  { header: 'Total Billed (INR)', key: 'totalBilled', width: 18 },
  { header: 'Amount Paid (INR)', key: 'totalPaid', width: 18 },
  { header: 'Due Amount (INR)', key: 'totalDue', width: 18 },
  { header: 'Billing Status', key: 'billingStatus', width: 18 },
  { header: 'Registered Date', key: 'createdAt', width: 16 },
];

export function aggregateBillingByPatient(bills = []) {
  const billingMap = new Map();

  for (const bill of bills) {
    const pid = String(bill.patientId || '');
    if (!pid) continue;

    const { grandTotal, paidAmt, dueAmt } = getBillAmounts(bill);
    const isPartial =
      bill.paymentStatus === 'Partially Paid' || (paidAmt > 0 && dueAmt > 0);

    const curr = billingMap.get(pid) || { ...EMPTY_STATS };
    curr.billCount += 1;
    curr.totalBilled += grandTotal;
    curr.totalPaid += paidAmt;
    if (bill.paymentStatus !== 'Refunded') {
      curr.totalDue += dueAmt;
    }
    if (isPartial) curr.hasPartial = true;
    billingMap.set(pid, curr);
  }

  return billingMap;
}

export function buildPatientExportRows(
  patients = [],
  bills = [],
  { mode = 'all', partialOnly = false } = {}
) {
  const billingMap = aggregateBillingByPatient(bills);

  let rows = patients.map((patient) => {
    const stats = billingMap.get(String(patient._id)) || { ...EMPTY_STATS };
    const status =
      stats.billCount === 0
        ? 'No Bills'
        : stats.hasPartial
          ? 'Partial Payment'
          : stats.totalDue > 0
            ? 'Due Pending'
            : 'Cleared';
    return { patient, stats, status };
  });

  if (mode === 'dues') {
    rows = rows.filter((r) => r.stats.totalDue > 0);
    if (partialOnly) {
      rows = rows.filter((r) => r.stats.hasPartial);
    }
  } else if (mode === 'family') {
    rows.sort((a, b) =>
      String(a.patient.phone || '').localeCompare(String(b.patient.phone || ''))
    );
  }

  return rows;
}

export function buildExportFilename({ mode = 'all', partialOnly = false } = {}) {
  const today = formatIsoDate(new Date());
  const suffix =
    mode === 'dues'
      ? partialOnly
        ? 'dues-partial'
        : 'dues'
      : mode === 'family'
        ? 'families'
        : 'all';
  return `patients-${suffix}-${today}.xlsx`;
}

export function buildPatientsWorkbook(rows = []) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CarePlus Clinic Desk';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Patients', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = PATIENT_EXPORT_COLUMNS;

  const headerRow = sheet.getRow(1);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF006A6A' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });

  for (const { patient: p, stats, status } of rows) {
    const added = sheet.addRow({
      uhid: sanitizeSpreadsheetCell(p.uhid),
      fullName: sanitizeSpreadsheetCell(p.fullName),
      relation: sanitizeSpreadsheetCell(p.relation),
      age: p.age ?? '',
      gender: sanitizeSpreadsheetCell(p.gender),
      phone: p.phone ? sanitizeSpreadsheetCell(`+91 ${p.phone}`) : '',
      bloodGroup: sanitizeSpreadsheetCell(p.bloodGroup),
      allergies: sanitizeSpreadsheetCell(
        Array.isArray(p.allergies) ? p.allergies.join(', ') : ''
      ),
      chronicConditions: sanitizeSpreadsheetCell(
        Array.isArray(p.chronicConditions) ? p.chronicConditions.join(', ') : ''
      ),
      totalBilled: stats.totalBilled,
      totalPaid: stats.totalPaid,
      totalDue: stats.totalDue,
      billingStatus: sanitizeSpreadsheetCell(status),
      createdAt: formatIsoDate(p.createdAt),
    });

    for (const colKey of ['totalBilled', 'totalPaid', 'totalDue']) {
      added.getCell(colKey).numFmt = '#,##0.00';
    }
  }

  sheet.autoFilter = {
    from: 'A1',
    to: `N${Math.max(1, rows.length + 1)}`,
  };

  return workbook;
}
