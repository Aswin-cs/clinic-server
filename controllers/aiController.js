import mongoose from 'mongoose';
import Patient from '../models/Patient.js';
import Appointment from '../models/Appointment.js';
import Bill from '../models/Bill.js';
import Doctor from '../models/Doctor.js';

const MAX_MENTIONED_PATIENTS = 5;
const MAX_RECORDS_PER_MODEL = 50;
const MAX_HISTORY_TURNS = 10;

// Ordered free-tier Gemini / Gemma fallback chain.
// Older/deprecated or rate-limited models automatically fall back to the next entry.
const DEFAULT_FREE_TIER_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-flash-8b',
  'gemma-3-27b-it',
];

const getModelChain = () => {
  const envPrimary = process.env.GEMINI_MODEL?.trim();
  const chain = envPrimary
    ? [envPrimary, ...DEFAULT_FREE_TIER_MODELS]
    : [...DEFAULT_FREE_TIER_MODELS];
  return [...new Set(chain)];
};

/**
 * Strictly read-only MongoDB fetcher scoped ONLY to explicitly @mentioned patient IDs.
 * Never queries other patients or unrelated doctors/appointments/bills.
 */
async function fetchScopedPatientContext(patientIds = []) {
  const validIds = [
    ...new Set(
      (Array.isArray(patientIds) ? patientIds : [])
        .map((id) => String(id || '').trim())
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    ),
  ].slice(0, MAX_MENTIONED_PATIENTS);

  if (validIds.length === 0) {
    return {
      scopedPatients: [],
      contextSummary: null,
    };
  }

  const objectIds = validIds.map((id) => new mongoose.Types.ObjectId(id));

  // Strictly read-only queries (.find + .lean) scoped to mentioned patientIds
  const [patients, appointments, bills] = await Promise.all([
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
      .limit(MAX_RECORDS_PER_MODEL)
      .lean(),
    Bill.find({ patientId: { $in: objectIds } })
      .select(
        'invoiceNumber appointmentId patientId items subTotal discount grandTotal amountPaid dueAmount paymentStatus paymentMethod paidAt createdAt'
      )
      .sort({ createdAt: -1 })
      .limit(MAX_RECORDS_PER_MODEL)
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

    const totalBilled = patientBills.reduce((sum, b) => sum + (b.grandTotalINR || 0), 0);
    const totalPaid = patientBills.reduce((sum, b) => sum + (b.amountPaidINR || 0), 0);
    const totalDue = patientBills.reduce((sum, b) => sum + (b.dueAmountINR || 0), 0);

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
        billCount: patientBills.length,
        totalBilledINR: totalBilled,
        totalPaidINR: totalPaid,
        totalDueINR: totalDue,
      },
      appointments: patientAppointments,
      bills: patientBills,
    };
  });

  return {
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

function buildSystemInstruction(contextSummary) {
  const baseRules = [
    'You are CarePlus Clinic Desk Assistant, a strictly READ-ONLY AI helper for authorized clinic staff.',
    'STRICT SECURITY & READ-ONLY RULES:',
    '1. You can ONLY read the patient data explicitly provided in the JSON context below.',
    '2. You CANNOT create, edit, update, book, cancel, settle, or delete any database records. If asked to modify data, politely explain you are read-only and direct staff to /booking, /queue, or /patients.',
    '3. You DO NOT have access to any other patients, appointments, bills, or doctors outside the provided JSON context. Never fabricate or speculate about records that are not present.',
    '4. Format currency in Indian Rupees (INR / ₹). Keep answers clear, concise, well-structured, and helpful for front-desk staff and doctors.',
  ];

  if (!contextSummary) {
    return [
      ...baseRules,
      '',
      'CURRENT DATA CONTEXT: NONE.',
      'No patients were @mentioned in this message. You have zero database records attached for this turn.',
      'If the user asks about a specific patient, appointment, bill, or doctor, ask them to type "@" in the input box to search and attach the patient first.',
    ].join('\n');
  }

  return [
    ...baseRules,
    '',
    'CURRENT SCOPED READ-ONLY DATABASE CONTEXT (JSON):',
    JSON.stringify(contextSummary),
  ].join('\n');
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

async function callGeminiWithFallback({ apiKey, systemInstruction, contents }) {
  const models = getModelChain();
  const attempts = [];

  for (const model of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      // Gemma models do not always support systemInstruction; prepend cleanly when needed
      const isGemma = model.toLowerCase().startsWith('gemma');
      const payload = isGemma
        ? {
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemInstruction}\n\nUser request follows.` }],
              },
              {
                role: 'model',
                parts: [{ text: 'Understood. I will follow these read-only instructions.' }],
              },
              ...contents,
            ],
          }
        : {
            systemInstruction: {
              parts: [{ text: systemInstruction }],
            },
            contents,
            generationConfig: {
              temperature: 0.25,
              maxOutputTokens: 1024,
            },
          };

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errMessage = data?.error?.message || `HTTP ${response.status}`;
        attempts.push({ model, status: response.status, error: errMessage });

        if (shouldFallback(response.status, errMessage)) {
          continue;
        }

        const fatalError = new Error(errMessage);
        fatalError.statusCode = response.status;
        throw fatalError;
      }

      const replyText = (data?.candidates?.[0]?.content?.parts || [])
        .map((part) => part.text || '')
        .join('')
        .trim();

      if (!replyText) {
        attempts.push({ model, status: 200, error: 'Empty response text' });
        continue;
      }

      return {
        reply: replyText,
        modelUsed: model,
        fallbackAttempts: attempts.length,
      };
    } catch (err) {
      if (err.statusCode && !shouldFallback(err.statusCode, err.message)) {
        throw err;
      }
      attempts.push({
        model,
        status: err.statusCode || 0,
        error: err.message || 'Network error',
      });
    }
  }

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
 * Protected, strictly read-only Gemini assistant scoped to @mentioned patients.
 */
export async function chatWithAssistant(req, res, next) {
  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return res.status(503).json({
        message:
          'GEMINI_API_KEY is not configured in server/.env. Add your Gemini API key and restart the server.',
      });
    }

    const message = String(req.body?.message ?? '').trim();
    if (!message) {
      return res.status(400).json({ message: 'Message is required' });
    }
    if (message.length > 2000) {
      return res
        .status(400)
        .json({ message: 'Message must be 2000 characters or fewer' });
    }

    const patientIds = Array.isArray(req.body?.patientIds)
      ? req.body.patientIds
      : [];

    const { scopedPatients, contextSummary } =
      await fetchScopedPatientContext(patientIds);

    const rawHistory = Array.isArray(req.body?.history)
      ? req.body.history.slice(-MAX_HISTORY_TURNS)
      : [];

    const contents = rawHistory
      .filter((turn) => turn && typeof turn.text === 'string' && turn.text.trim())
      .map((turn) => ({
        role: turn.role === 'model' ? 'model' : 'user',
        parts: [{ text: turn.text.trim().slice(0, 2000) }],
      }));

    contents.push({
      role: 'user',
      parts: [{ text: message }],
    });

    const systemInstruction = buildSystemInstruction(contextSummary);
    const result = await callGeminiWithFallback({
      apiKey,
      systemInstruction,
      contents,
    });

    return res.json({
      reply: result.reply,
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
    configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    readOnly: true,
    scope: 'ONLY_MENTIONED_PATIENTS',
    models: getModelChain(),
  });
}
