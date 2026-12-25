import mongoose from 'mongoose';
import Patient from '../models/Patient.js';
import Appointment from '../models/Appointment.js';
import Bill from '../models/Bill.js';
import Doctor from '../models/Doctor.js';
import VisitRecord from '../models/VisitRecord.js';
import Medicine from '../models/Medicine.js';
import { escapeRegex } from '../utils/validators.js';
import {
  AI_GENERATION_CONFIG,
  AI_LIMITS,
  buildSystemInstruction,
  chatRouterSchema,
  createGeminiClient,
  getGeminiApiKey,
  getModelChain,
} from '../config/aiConfig.js';

const MODEL_REGISTRY = {
  Bill: {
    Model: Bill,
    requiresPatientScope: true,
    patientScopeField: 'patientId',
    select:
      'invoiceNumber appointmentId patientId items subTotal discount grandTotal amountPaid dueAmount paymentStatus paymentMethod paidAt createdAt',
    allowedFields: new Set([
      'invoiceNumber',
      'paymentStatus',
      'paymentMethod',
      'dueAmount',
      'grandTotal',
      'amountPaid',
      'subTotal',
      'discount',
      'createdAt',
    ]),
    numericFields: new Set([
      'dueAmount',
      'grandTotal',
      'amountPaid',
      'subTotal',
      'discount',
    ]),
    booleanFields: new Set(),
    dateFields: new Set(['createdAt']),
    populateFields: {
      patientId: 'uhid fullName phone relation',
      appointmentId: 'appointmentDate timeSlot tokenNumber status',
    },
  },
  Appointment: {
    Model: Appointment,
    requiresPatientScope: true,
    patientScopeField: 'patientId',
    select:
      'patientId doctorId appointmentDate timeSlot tokenNumber bookingType status chiefComplaint createdAt',
    allowedFields: new Set([
      'status',
      'bookingType',
      'appointmentDate',
      'timeSlot',
      'tokenNumber',
      'chiefComplaint',
      'createdAt',
    ]),
    numericFields: new Set(['tokenNumber']),
    booleanFields: new Set(),
    dateFields: new Set(['appointmentDate', 'createdAt']),
    populateFields: {
      patientId: 'uhid fullName phone relation',
      doctorId: 'name specialization consultationFee',
    },
  },
  Patient: {
    Model: Patient,
    requiresPatientScope: true,
    patientScopeField: '_id',
    select:
      'uhid fullName phone relation age gender bloodGroup allergies chronicConditions isActive createdAt',
    allowedFields: new Set([
      'uhid',
      'fullName',
      'phone',
      'relation',
      'chronicConditions',
      'allergies',
      'age',
      'gender',
      'bloodGroup',
      'isActive',
    ]),
    numericFields: new Set(['age']),
    booleanFields: new Set(['isActive']),
    dateFields: new Set(),
    populateFields: {},
  },
  Doctor: {
    Model: Doctor,
    requiresPatientScope: false,
    patientScopeField: null,
    select:
      'name specialization consultationFee availableDays slotDurationMins isAvailableToday',
    allowedFields: new Set([
      'name',
      'specialization',
      'consultationFee',
      'isAvailableToday',
      'slotDurationMins',
    ]),
    numericFields: new Set(['consultationFee', 'slotDurationMins']),
    booleanFields: new Set(['isAvailableToday']),
    dateFields: new Set(),
    populateFields: {},
  },
  VisitRecord: {
    Model: VisitRecord,
    requiresPatientScope: true,
    patientScopeField: 'patientId',
    select:
      'appointmentId patientId doctorId encounterType vitals soap diagnosis diagnoses clinicalNotes prescriptions labOrders procedures referral followUpDate followUpNotes isSigned signedAt createdAt',
    allowedFields: new Set([
      'encounterType',
      'diagnosis',
      'clinicalNotes',
      'followUpDate',
      'followUpNotes',
      'isSigned',
      'createdAt',
      'soap.subjective',
      'soap.objective',
      'soap.assessment',
      'soap.plan',
      'diagnoses.code',
      'diagnoses.description',
      'prescriptions.medicineName',
    ]),
    numericFields: new Set(),
    booleanFields: new Set(['isSigned']),
    dateFields: new Set(['followUpDate', 'createdAt']),
    populateFields: {
      patientId: 'uhid fullName phone',
      doctorId: 'name specialization',
      appointmentId: 'appointmentDate timeSlot tokenNumber status',
      'prescriptions.medicineId':
        'medicineCode name genericName strength dosageForm unit unitPrice stockQuantity',
    },
  },
  Medicine: {
    Model: Medicine,
    requiresPatientScope: false,
    patientScopeField: null,
    select:
      'medicineCode name genericName brandName category dosageForm strength unit manufacturer batchNumber expiryDate stockQuantity minimumStockThreshold unitPrice taxPercent requiresPrescription isControlledSubstance storageInstructions isActive',
    allowedFields: new Set([
      'medicineCode',
      'name',
      'genericName',
      'brandName',
      'category',
      'dosageForm',
      'strength',
      'unit',
      'manufacturer',
      'batchNumber',
      'expiryDate',
      'stockQuantity',
      'minimumStockThreshold',
      'unitPrice',
      'taxPercent',
      'requiresPrescription',
      'isControlledSubstance',
      'isActive',
    ]),
    numericFields: new Set([
      'stockQuantity',
      'minimumStockThreshold',
      'unitPrice',
      'taxPercent',
    ]),
    booleanFields: new Set([
      'requiresPrescription',
      'isControlledSubstance',
      'isActive',
    ]),
    dateFields: new Set(['expiryDate']),
    populateFields: {},
  },
};

function sanitizeValidObjectIds(patientIds = []) {
  return [
    ...new Set(
      (Array.isArray(patientIds) ? patientIds : [])
        .map((id) => String(id || '').trim())
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    ),
  ].slice(0, AI_LIMITS.maxMentionedPatients);
}

/**
 * Strictly read-only MongoDB fetcher scoped ONLY to explicitly @mentioned patient IDs.
 * Never queries other patients or unrelated doctors/appointments/bills.
 */
async function fetchScopedPatientContext(patientIds = []) {
  const validIds = sanitizeValidObjectIds(patientIds);

  if (validIds.length === 0) {
    return {
      validIds: [],
      scopedPatients: [],
      contextSummary: null,
    };
  }

  const objectIds = validIds.map((id) => new mongoose.Types.ObjectId(id));

  // Strictly read-only queries (.find + .lean) scoped to mentioned patientIds
  const [patients, appointments, bills, visits] = await Promise.all([
    Patient.find({ _id: { $in: objectIds } })
      .select(
        'uhid fullName phone relation age gender bloodGroup allergies chronicConditions isActive createdAt'
      )
      .lean(),
    Appointment.find({ patientId: { $in: objectIds } })
      .select(
        'patientId doctorId appointmentDate timeSlot tokenNumber bookingType status chiefComplaint createdAt'
      )
      .sort({ appointmentDate: -1, tokenNumber: -1 })
      .limit(AI_LIMITS.maxRecordsPerModel)
      .lean(),
    Bill.find({ patientId: { $in: objectIds } })
      .select(
        'invoiceNumber appointmentId patientId items subTotal discount grandTotal amountPaid dueAmount paymentStatus paymentMethod paidAt createdAt'
      )
      .sort({ createdAt: -1 })
      .limit(AI_LIMITS.maxRecordsPerModel)
      .lean(),
    VisitRecord.find({ patientId: { $in: objectIds } })
      .select(
        'appointmentId patientId doctorId encounterType vitals soap diagnosis diagnoses clinicalNotes prescriptions labOrders procedures referral followUpDate followUpNotes isSigned signedAt createdAt'
      )
      .populate(
        'prescriptions.medicineId',
        'medicineCode name genericName strength unit unitPrice'
      )
      .sort({ createdAt: -1 })
      .limit(AI_LIMITS.maxRecordsPerModel)
      .lean(),
  ]);

  // Only fetch doctors who are referenced by this patient's appointments
  const doctorIdSet = new Set(
    appointments
      .map((appt) => appt.doctorId?.toString())
      .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
  );
  const doctorObjectIds = [...doctorIdSet].map(
    (id) => new mongoose.Types.ObjectId(id)
  );

  const doctors =
    doctorObjectIds.length > 0
      ? await Doctor.find({ _id: { $in: doctorObjectIds } })
        .select(
          'name specialization consultationFee availableDays slotDurationMins isAvailableToday'
        )
        .lean()
      : [];

  const doctorMap = new Map(doctors.map((d) => [d._id.toString(), d]));

  const patientBundles = patients.map((patient) => {
    const pid = patient._id.toString();
    const patientAppointments = appointments
      .filter((a) => a.patientId?.toString() === pid)
      .map((a) => {
        const doc = doctorMap.get(a.doctorId?.toString());
        return {
          appointmentId: a._id.toString(),
          date: a.appointmentDate
            ? new Date(a.appointmentDate).toISOString().slice(0, 10)
            : null,
          timeSlot: a.timeSlot,
          tokenNumber: a.tokenNumber,
          bookingType: a.bookingType,
          status: a.status,
          chiefComplaint: a.chiefComplaint || '',
          doctor: doc
            ? {
              name: doc.name,
              specialization: doc.specialization,
              consultationFeeINR: doc.consultationFee,
              availableDays: doc.availableDays,
              slotDurationMins: doc.slotDurationMins,
              isAvailableToday: doc.isAvailableToday,
            }
            : null,
        };
      });

    const patientBills = bills
      .filter((b) => b.patientId?.toString() === pid)
      .map((b) => ({
        invoiceNumber: b.invoiceNumber,
        appointmentId: b.appointmentId?.toString(),
        items: (b.items || []).map((item) => ({
          description: item.description,
          quantity: item.quantity,
          unitPriceINR: item.unitPrice,
          amountINR: item.amount,
        })),
        subTotalINR: b.subTotal,
        discountINR: b.discount,
        grandTotalINR: b.grandTotal,
        amountPaidINR: b.amountPaid,
        dueAmountINR: b.dueAmount,
        paymentStatus: b.paymentStatus,
        paymentMethod: b.paymentMethod,
        paidAt: b.paidAt ? new Date(b.paidAt).toISOString() : null,
        createdAt: b.createdAt ? new Date(b.createdAt).toISOString() : null,
      }));

    const patientVisits = visits
      .filter((v) => v.patientId?.toString() === pid)
      .map((v) => ({
        appointmentId: v.appointmentId?.toString(),
        encounterType: v.encounterType,
        vitals: v.vitals || {},
        soap: v.soap || {},
        diagnosis: v.diagnosis || '',
        diagnoses: v.diagnoses || [],
        clinicalNotes: v.clinicalNotes || '',
        prescriptions: (v.prescriptions || []).map((rx) => ({
          medicineName: rx.medicineName,
          genericName: rx.medicineId?.genericName || '',
          dosage: rx.dosage,
          frequency: rx.frequency,
          route: rx.route,
          timing: rx.timing,
          duration: rx.duration,
          quantity: rx.quantity,
          unitPriceINR: rx.medicineId?.unitPrice ?? null,
          instructions: rx.instructions,
        })),
        labOrders: v.labOrders || [],
        procedures: v.procedures || [],
        referral: v.referral || {},
        followUpDate: v.followUpDate
          ? new Date(v.followUpDate).toISOString().slice(0, 10)
          : null,
        followUpNotes: v.followUpNotes || '',
        isSigned: Boolean(v.isSigned),
      }));

    const totalBilled = patientBills.reduce(
      (sum, b) => sum + (b.grandTotalINR || 0),
      0
    );
    const totalPaid = patientBills.reduce(
      (sum, b) => sum + (b.amountPaidINR || 0),
      0
    );
    const totalDue = patientBills.reduce(
      (sum, b) => sum + (b.dueAmountINR || 0),
      0
    );

    return {
      patient: {
        id: pid,
        uhid: patient.uhid,
        fullName: patient.fullName,
        phone: patient.phone,
        relation: patient.relation,
        age: patient.age,
        gender: patient.gender,
        bloodGroup: patient.bloodGroup || 'Unknown',
        allergies: patient.allergies || [],
        chronicConditions: patient.chronicConditions || [],
        isActive: patient.isActive,
      },
      summary: {
        appointmentCount: patientAppointments.length,
        visitRecordCount: patientVisits.length,
        billCount: patientBills.length,
        totalBilledINR: totalBilled,
        totalPaidINR: totalPaid,
        totalDueINR: totalDue,
      },
      appointments: patientAppointments,
      visitRecords: patientVisits,
      bills: patientBills,
    };
  });

  return {
    validIds,
    scopedPatients: patients.map((p) => ({
      _id: p._id.toString(),
      fullName: p.fullName,
      uhid: p.uhid,
      phone: p.phone,
      relation: p.relation,
    })),
    contextSummary: {
      scope: 'ONLY_MENTIONED_PATIENTS',
      records: patientBundles,
    },
  };
}

function coerceFilterValue(spec, field, rawValue) {
  if (spec.numericFields.has(field)) {
    const num = Number(rawValue);
    return Number.isFinite(num) ? num : null;
  }
  if (spec.booleanFields.has(field)) {
    const lower = String(rawValue).trim().toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
    return null;
  }
  if (spec.dateFields.has(field)) {
    const parsed = new Date(rawValue);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return String(rawValue ?? '').trim();
}

/**
 * Execute an AI-generated queryPlan safely, strictly read-only,
 * with allowlisted models/fields/operators and @mentioned patient scope enforcement.
 */
async function executeSafeQueryPlan({ queryPlan, validIds }) {
  const modelName = queryPlan?.model || 'None';
  const spec = MODEL_REGISTRY[modelName];

  if (!spec) {
    return null;
  }

  const mongoFilter = {};

  // When specific patients are @mentioned, strictly scope patient-related queries to them.
  // When none are @mentioned, allow safe read-only clinic-wide lookup (capped at limit <= 25).
  if (spec.requiresPatientScope && spec.patientScopeField && validIds.length > 0) {
    mongoFilter[spec.patientScopeField] = {
      $in: validIds.map((id) => new mongoose.Types.ObjectId(id)),
    };
  }

  const filters = Array.isArray(queryPlan?.filters) ? queryPlan.filters : [];
  for (const item of filters) {
    const field = String(item?.field ?? '').trim();
    const operator = String(item?.operator ?? '').trim();
    if (!spec.allowedFields.has(field)) {
      console.warn(
        `[AI DB] Dropped unapproved filter field "${field}" on model "${modelName}"`
      );
      continue;
    }

    if (operator === 'contains') {
      const safe = escapeRegex(String(item?.value ?? '').trim());
      if (safe) {
        mongoFilter[field] = { $regex: safe, $options: 'i' };
      }
      continue;
    }

    const coerced = coerceFilterValue(spec, field, item?.value);
    if (coerced === null || coerced === '') continue;

    const opMap = {
      eq: '$eq',
      ne: '$ne',
      gt: '$gt',
      gte: '$gte',
      lt: '$lt',
      lte: '$lte',
    };
    const mongoOp = opMap[operator];
    if (!mongoOp) continue;

    if (
      mongoFilter[field] &&
      typeof mongoFilter[field] === 'object' &&
      !Array.isArray(mongoFilter[field])
    ) {
      mongoFilter[field][mongoOp] = coerced;
    } else if (mongoOp === '$eq') {
      mongoFilter[field] = coerced;
    } else {
      mongoFilter[field] = { [mongoOp]: coerced };
    }
  }

  const rawLimit = Number(queryPlan?.limit);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(1, Math.trunc(rawLimit)), AI_LIMITS.maxQueryPlanLimit)
    : 10;

  let query = spec.Model.find(mongoFilter)
    .select(spec.select)
    .sort({ createdAt: -1 })
    .limit(limit);

  const requestedPopulate = Array.isArray(queryPlan?.populate)
    ? queryPlan.populate
    : [];
  const appliedPopulate = [];
  for (const rel of requestedPopulate) {
    const selectCols = spec.populateFields[rel];
    if (selectCols) {
      query = query.populate(rel, selectCols);
      appliedPopulate.push(rel);
    }
  }

  const dbStartedAt = Date.now();
  console.info(
    `[AI DB] Executing read-only query:\n${JSON.stringify(
      {
        model: modelName,
        filter: mongoFilter,
        populate: appliedPopulate,
        limit,
        patientScoped: Boolean(spec.requiresPatientScope && validIds.length > 0),
      },
      null,
      2
    )}`
  );

  const records = await query.lean();
  console.info(
    `[AI DB] Completed ${modelName}: ${records.length} record(s) in ${Date.now() - dbStartedAt
    }ms`
  );
  return {
    model: modelName,
    blocked: false,
    count: records.length,
    records,
  };
}

function formatQueryResultsSummary(baseReply, queryResults) {
  if (!queryResults) return baseReply;
  if (queryResults.blocked) return queryResults.message;

  const { model, records } = queryResults;
  if (!records || records.length === 0) {
    return `${baseReply}\n\nNo matching ${model} records were found in the current scope.`;
  }

  const lines = records.slice(0, 10).map((rec, idx) => {
    if (model === 'Bill') {
      const name = rec.patientId?.fullName || '';
      return `${idx + 1}. ${rec.invoiceNumber}${name ? ` (${name})` : ''
        } — Total ₹${rec.grandTotal ?? 0}, Paid ₹${rec.amountPaid ?? 0}, Due ₹${rec.dueAmount ?? 0
        } [${rec.paymentStatus}]`;
    }
    if (model === 'Appointment') {
      const dateStr = rec.appointmentDate
        ? new Date(rec.appointmentDate).toISOString().slice(0, 10)
        : '';
      const docName = rec.doctorId?.name || 'Doctor';
      return `${idx + 1}. Token #${rec.tokenNumber ?? '—'} • ${dateStr} ${rec.timeSlot || ''
        } • ${docName} [${rec.status}]${rec.chiefComplaint ? ` — ${rec.chiefComplaint}` : ''
        }`;
    }
    if (model === 'Doctor') {
      return `${idx + 1}. ${rec.name} (${rec.specialization}) — ₹${rec.consultationFee ?? 0
        } • ${rec.isAvailableToday ? 'Available today' : 'Not available today'}`;
    }
    if (model === 'VisitRecord') {
      const docName = rec.doctorId?.name || 'Doctor';
      const rxNames = Array.isArray(rec.prescriptions)
        ? rec.prescriptions.map((r) => r.medicineName).filter(Boolean)
        : [];
      const followUp = rec.followUpDate
        ? ` • Follow-up: ${new Date(rec.followUpDate).toISOString().slice(0, 10)}`
        : '';
      return `${idx + 1}. ${docName} [${rec.encounterType || 'In-Person'}]${
        rec.diagnosis ? ` — Diagnosis: ${rec.diagnosis}` : ''
      }${rxNames.length ? ` • Rx: ${rxNames.join(', ')}` : ''}${followUp}`;
    }
    if (model === 'Medicine') {
      const exp = rec.expiryDate
        ? ` • Exp: ${new Date(rec.expiryDate).toISOString().slice(0, 10)}`
        : '';
      return `${idx + 1}. ${rec.name} (${rec.strength}) [${rec.category}] — ${
        rec.genericName
      } • Stock: ${rec.stockQuantity ?? 0} ${rec.unit || ''} • ₹${
        rec.unitPrice ?? 0
      }${exp}`;
    }
    if (model === 'Patient') {
      const extras = [];
      if (rec.bloodGroup) extras.push(`Blood: ${rec.bloodGroup}`);
      if (Array.isArray(rec.chronicConditions) && rec.chronicConditions.length > 0) {
        extras.push(`Conditions: ${rec.chronicConditions.join(', ')}`);
      }
      if (Array.isArray(rec.allergies) && rec.allergies.length > 0) {
        extras.push(`Allergies: ${rec.allergies.join(', ')}`);
      }
      return `${idx + 1}. ${rec.fullName} (${rec.uhid}) — ${rec.relation}, ${rec.age
        }${rec.gender?.[0] || ''}, ${rec.phone}${
          extras.length ? ` • ${extras.join(' | ')}` : ''
        }`;
    }
    return `${idx + 1}. Record`;
  });

  return `${baseReply}\n\n${lines.join('\n')}`;
}

function parseRouterResponse(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    return {
      requiresDbQuery: Boolean(parsed?.requiresDbQuery),
      reply: String(parsed?.reply || '').trim() || rawText,
      intent: parsed?.intent || 'GENERAL_CHAT',
      queryPlan: parsed?.queryPlan || {
        model: 'None',
        filters: [],
        populate: [],
        limit: 10,
      },
      suggestedPrompts: Array.isArray(parsed?.suggestedPrompts)
        ? parsed.suggestedPrompts.map((s) => String(s)).filter(Boolean).slice(0, 4)
        : [],
    };
  } catch {
    return {
      requiresDbQuery: false,
      reply: rawText,
      intent: 'GENERAL_CHAT',
      queryPlan: { model: 'None', filters: [], populate: [], limit: 10 },
      suggestedPrompts: [],
    };
  }
}

function shouldFallback(status, message = '') {
  if ([404, 408, 429, 500, 502, 503, 504].includes(status)) return true;
  const lower = String(message).toLowerCase();
  return (
    lower.includes('not found') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('overloaded') ||
    lower.includes('deprecated') ||
    lower.includes('unsupported')
  );
}

async function callGeminiWithFallback({ client, systemInstruction, contents }) {
  const models = getModelChain();
  const attempts = [];

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    const startedAt = Date.now();
    console.info(`[AI] Trying model "${model}" (${i + 1}/${models.length})`);

    try {
      // Gemma models may not accept systemInstruction or responseJsonSchema in config
      const isGemma = model.toLowerCase().startsWith('gemma');
      const requestContents = isGemma
        ? [
          {
            role: 'user',
            parts: [
              {
                text: `${systemInstruction}\n\nRespond ONLY with valid JSON matching the schema.\n\nUser request follows.`,
              },
            ],
          },
          {
            role: 'model',
            parts: [{ text: '{"status":"ready"}' }],
          },
          ...contents,
        ]
        : contents;

      const config = isGemma
        ? { ...AI_GENERATION_CONFIG }
        : {
          systemInstruction,
          responseMimeType: 'application/json',
          responseJsonSchema: chatRouterSchema,
          ...AI_GENERATION_CONFIG,
        };

      const response = await client.models.generateContent({
        model,
        contents: requestContents,
        config,
      });

      const replyText = String(response?.text ?? '').trim();
      const elapsedMs = Date.now() - startedAt;

      if (!replyText) {
        console.warn(
          `[AI] FAILED model "${model}" in ${elapsedMs}ms (Empty response text) — falling back`
        );
        attempts.push({ model, status: 200, error: 'Empty response text' });
        continue;
      }

      console.info(
        `[AI] SUCCESS model "${model}" in ${elapsedMs}ms (fallbacks: ${attempts.length})`
      );

      return {
        rawText: replyText,
        router: parseRouterResponse(replyText),
        modelUsed: model,
        fallbackAttempts: attempts.length,
      };
    } catch (err) {
      const elapsedMs = Date.now() - startedAt;
      const status = Number(err?.status ?? err?.statusCode ?? 0);
      const errMessage = err?.message || 'SDK error';
      attempts.push({ model, status, error: errMessage });

      if (shouldFallback(status, errMessage)) {
        console.warn(
          `[AI] FAILED model "${model}" in ${elapsedMs}ms (status: ${status || 'N/A'
          }, error: ${errMessage}) — falling back`
        );
        continue;
      }

      console.error(
        `[AI] FATAL failure on model "${model}" in ${elapsedMs}ms (status: ${status || 'N/A'
        }, error: ${errMessage})`
      );
      const fatalError = new Error(errMessage);
      fatalError.statusCode = status || 500;
      throw fatalError;
    }
  }

  console.error(
    `[AI] ALL MODELS FAILED (${attempts.length} attempts): ${attempts
      .map((a) => `${a.model}:${a.status || 'err'}`)
      .join(', ')}`
  );

  const err = new Error(
    `All configured free-tier Gemini models failed or are rate-limited. Tried: ${attempts
      .map((a) => `${a.model} (${a.status || 'err'})`)
      .join(', ')}`
  );
  err.statusCode = 502;
  throw err;
}

/**
 * POST /api/ai/chat
 * Protected, strictly read-only Gemini assistant using chatRouterSchema.
 */
export async function chatWithAssistant(req, res, next) {
  try {
    const client = createGeminiClient();
    if (!client) {
      return res.status(503).json({
        message:
          'GEMINI_API_KEY is not configured in server/.env. Add your Gemini API key and restart the server.',
      });
    }

    const message = String(req.body?.message ?? '').trim();
    if (!message) {
      return res.status(400).json({ message: 'Message is required' });
    }
    if (message.length > AI_LIMITS.maxMessageLength) {
      return res.status(400).json({
        message: `Message must be ${AI_LIMITS.maxMessageLength} characters or fewer`,
      });
    }

    const patientIds = Array.isArray(req.body?.patientIds)
      ? req.body.patientIds
      : [];

    const { validIds, scopedPatients, contextSummary } =
      await fetchScopedPatientContext(patientIds);

    const rawHistory = Array.isArray(req.body?.history)
      ? req.body.history.slice(-AI_LIMITS.maxHistoryTurns)
      : [];

    const contents = rawHistory
      .filter((turn) => turn && typeof turn.text === 'string' && turn.text.trim())
      .map((turn) => ({
        role: turn.role === 'model' ? 'model' : 'user',
        parts: [
          { text: turn.text.trim().slice(0, AI_LIMITS.maxMessageLength) },
        ],
      }));

    contents.push({
      role: 'user',
      parts: [{ text: message }],
    });

    const systemInstruction = buildSystemInstruction(contextSummary);
    const result = await callGeminiWithFallback({
      client,
      systemInstruction,
      contents,
    });

    const { router } = result;
    console.info(
      `[AI Router] intent=${router.intent} requiresDbQuery=${router.requiresDbQuery} queryPlan=${JSON.stringify(
        router.queryPlan
      )}`
    );

    let queryResults = null;
    let finalReply = router.reply;

    if (router.requiresDbQuery && router.queryPlan?.model !== 'None') {
      queryResults = await executeSafeQueryPlan({
        queryPlan: router.queryPlan,
        validIds,
      });
      finalReply = formatQueryResultsSummary(router.reply, queryResults);
    } else {
      console.info('[AI DB] Skipped (no DB query required)');
    }

    return res.json({
      reply: finalReply,
      intent: router.intent,
      queryPlan: router.queryPlan,
      queryResults,
      suggestedPrompts: router.suggestedPrompts,
      modelUsed: result.modelUsed,
      fallbackAttempts: result.fallbackAttempts,
      scopedPatients,
      readOnly: true,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/ai/status
 * Protected status check reporting whether Gemini is configured and fallback chain list.
 */
export function getAssistantStatus(req, res) {
  return res.json({
    configured: Boolean(getGeminiApiKey()),
    readOnly: true,
    scope: 'ONLY_MENTIONED_PATIENTS',
    models: getModelChain(),
  });
}
