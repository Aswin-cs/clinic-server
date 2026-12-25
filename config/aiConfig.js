import { GoogleGenAI } from '@google/genai';

// Centralized configuration for the read-only CarePlus Clinic Gemini Assistant.

export const AI_LIMITS = {
  maxMentionedPatients: 5,
  maxRecordsPerModel: 50,
  maxHistoryTurns: 10,
  maxMessageLength: 2000,
  maxQueryPlanLimit: 25,
};

export const AI_GENERATION_CONFIG = {
  temperature: 0.25,
  maxOutputTokens: 1024,
};

// Ordered free-tier Gemini / Gemma fallback chain.
// Prioritizes newer AI Studio standard/free-tier models and automatically
// falls back on 404 (unavailable/deprecated), 429 (rate-limit), or 5xx errors.
export const DEFAULT_FREE_TIER_MODELS = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemma-4-31b-it',
  'gemma-4-26b-a4b-it',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemma-3-27b-it',
];

export const chatRouterSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'requiresDbQuery',
    'reply',
    'intent',
    'queryPlan',
    'suggestedPrompts',
  ],
  properties: {
    requiresDbQuery: {
      type: 'boolean',
      description:
        'true if the user asks to fetch/search/list clinic DB records (patients, bills, dues, appointments, doctors, visits, medicines). false for general chat or write requests.',
    },
    reply: {
      type: 'string',
      description:
        'If requiresDbQuery is false, the final polite answer. If true, a short status line like "Here are the patients with pending dues."',
    },
    intent: {
      type: 'string',
      enum: [
        'GENERAL_CHAT',
        'DB_QUERY',
        'WRITE_ACTION_BLOCKED',
        'EMERGENCY_ALERT',
      ],
    },
    queryPlan: {
      type: 'object',
      additionalProperties: false,
      required: ['model', 'filters', 'populate', 'limit'],
      properties: {
        model: {
          type: 'string',
          enum: [
            'None',
            'Bill',
            'Appointment',
            'Patient',
            'Doctor',
            'VisitRecord',
            'Medicine',
          ],
        },
        filters: {
          type: 'array',
          description: 'Safe flat filter conditions to AND together.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['field', 'operator', 'value'],
            properties: {
              field: {
                type: 'string',
                description:
                  'Exact allowed schema field name for the selected model (e.g., Patient: fullName, phone, uhid, relation, age, gender, bloodGroup, allergies, chronicConditions, isActive; Bill: invoiceNumber, paymentStatus, paymentMethod, dueAmount, grandTotal, amountPaid, subTotal, discount, createdAt; Appointment: status, bookingType, appointmentDate, timeSlot, tokenNumber, chiefComplaint, createdAt; Doctor: name, specialization, consultationFee, isAvailableToday, slotDurationMins; VisitRecord: encounterType, diagnosis, clinicalNotes, followUpDate, followUpNotes, isSigned, createdAt, diagnoses.code, diagnoses.description, prescriptions.medicineName, soap.subjective, soap.assessment, soap.plan; Medicine: medicineCode, name, genericName, brandName, category, dosageForm, strength, unit, manufacturer, batchNumber, expiryDate, stockQuantity, minimumStockThreshold, unitPrice, taxPercent, requiresPrescription, isControlledSubstance, isActive).',
              },
              operator: {
                type: 'string',
                enum: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains'],
              },
              value: { type: 'string' },
            },
          },
        },
        populate: {
          type: 'array',
          items: { type: 'string' },
          description: 'Allowed relation names like "patientId" or "doctorId".',
        },
        limit: {
          type: 'number',
          description: 'Max records to return (1 to 25).',
        },
      },
    },
    suggestedPrompts: {
      type: 'array',
      items: { type: 'string' },
    },
  },
};

export const getGeminiApiKey = () => process.env.GEMINI_API_KEY?.trim() || '';

export const createGeminiClient = () => {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
};

export const getModelChain = () => {
  const envPrimary = process.env.GEMINI_MODEL?.trim();
  const chain = envPrimary
    ? [envPrimary, ...DEFAULT_FREE_TIER_MODELS]
    : [...DEFAULT_FREE_TIER_MODELS];
  return [...new Set(chain)];
};

export function buildSystemInstruction(contextSummary) {
  const baseRules = [
    'You are CarePlus Clinic Desk Assistant, a strictly READ-ONLY AI router and helper for authorized clinic staff.',
    'STRICT SECURITY & READ-ONLY RULES:',
    '1. You can read the @mentioned patient JSON context (when attached) OR emit a safe read-only queryPlan to query Bill, Appointment, Patient, Doctor, VisitRecord, or Medicine.',
    '2. You CANNOT create, edit, update, book, cancel, settle, or delete any database records. If the user asks to modify data, set intent="WRITE_ACTION_BLOCKED", requiresDbQuery=false, queryPlan.model="None", and politely direct them to /booking, /queue, or /patients.',
    '3. If the user describes a medical emergency (chest pain, severe bleeding, unconsciousness, difficulty breathing), set intent="EMERGENCY_ALERT", requiresDbQuery=false, and advise immediate clinical escalation.',
    '4. Never fabricate or speculate about records that are not present in the context or query results.',
    '5. Format currency in Indian Rupees (INR / ₹).',
    '6. Always respond with valid JSON matching the required response schema (requiresDbQuery, reply, intent, queryPlan, suggestedPrompts).',
    '7. Set suggestedPrompts to 2-3 short, helpful follow-up questions the staff member might ask next.',
  ];

  if (!contextSummary) {
    return [
      ...baseRules,
      '',
      'CURRENT DATA CONTEXT: NO SPECIFIC PATIENT @MENTIONED.',
      'If the user asks to check/list/search bills, pending dues, appointments, patients, doctors, visit records, or medicines, set requiresDbQuery=true, intent="DB_QUERY", and return a safe read-only queryPlan (limit 1 to 25).',
      'Examples:',
      '- Pending dues / unpaid bills -> model="Bill", filters=[{ field: "dueAmount", operator: "gt", value: "0" }], populate=["patientId","appointmentId"], limit=20',
      '- Diabetic / diabetes patients -> model="Patient", filters=[{ field: "chronicConditions", operator: "contains", value: "diabet" }], populate=[], limit=20',
      '- Patients with allergy (e.g. penicillin) -> model="Patient", filters=[{ field: "allergies", operator: "contains", value: "penicillin" }], populate=[], limit=20',
      '- Available doctors -> model="Doctor", filters=[{ field: "isAvailableToday", operator: "eq", value: "true" }], populate=[], limit=20',
      '- Search medicines / stock / price -> model="Medicine", filters=[{ field: "name", operator: "contains", value: "dolo" }], populate=[], limit=20',
      '- Low stock medicines -> model="Medicine", filters=[{ field: "stockQuantity", operator: "lte", value: "10" }], populate=[], limit=20',
      '- Medicines by category (e.g. Antibiotic, Dental) -> model="Medicine", filters=[{ field: "category", operator: "eq", value: "Antibiotic" }], populate=[], limit=20',
      '- Visit records / prescriptions -> model="VisitRecord", filters=[], populate=["patientId","doctorId","prescriptions.medicineId"], limit=15',
      '- Appointments -> model="Appointment", filters=[], populate=["patientId","doctorId"], limit=20',
      '- All patients -> model="Patient", filters=[], populate=[], limit=20',
      'Use operator="contains" with short stem substrings (e.g., "diabet" for diabetes/diabetic) for text or string-array fields like chronicConditions, allergies, diagnosis, chiefComplaint, specialization, genericName, or name.',
      'Do NOT tell the user they must @mention a patient first when a read-only queryPlan can answer their question.',
    ].join('\n');
  }

  return [
    ...baseRules,
    '',
    'CURRENT SCOPED READ-ONLY DATABASE CONTEXT (JSON):',
    JSON.stringify(contextSummary),
    '',
    'NOTE: The @mentioned patient context above is already loaded. If you can answer directly from it, set requiresDbQuery=false, intent="DB_QUERY", queryPlan.model="None", and put the complete answer in reply. Only set requiresDbQuery=true if the user specifically needs a filtered query (for example VisitRecord prescriptions/vitals or filtered Bill/Appointment rows).',
  ].join('\n');
}
