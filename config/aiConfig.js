import { GoogleGenAI } from '@google/genai';

// Centralized configuration for the read-only CarePlus Clinic Gemini Assistant.

export const AI_LIMITS = {
  maxMentionedPatients: 5,
  maxRecordsPerModel: 50,
  maxHistoryTurns: 10,
  maxMessageLength: 2000,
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
