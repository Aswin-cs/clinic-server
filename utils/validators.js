import crypto from 'crypto';

export const INDIAN_PHONE_REGEX = /^[6-9]\d{9}$/;
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalize and validate a 10-digit Indian mobile number.
 * Returns the trimmed phone string, or throws a 400 error if invalid.
 */
export const parseIndianPhone = (rawPhone) => {
  const phone = String(rawPhone ?? '').trim();
  if (!INDIAN_PHONE_REGEX.test(phone)) {
    const err = new Error(
      'Please enter a valid 10-digit Indian mobile number starting with 6-9.'
    );
    err.statusCode = 400;
    throw err;
  }
  return phone;
};

/**
 * Escape special regular-expression characters in user-supplied search strings.
 */
export const escapeRegex = (value) =>
  String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Pick only defined properties from an object based on an allowlist.
 */
export const pickDefinedFields = (source, allowedFields) => {
  const result = {};
  for (const field of allowedFields) {
    if (source?.[field] !== undefined) {
      result[field] = source[field];
    }
  }
  return result;
};

/**
 * Sanitize an array of string tags (allergies, chronic conditions).
 */
export const sanitizeStringList = (input) => {
  if (!Array.isArray(input)) return [];
  return input
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
};

/**
 * Generate a date-stamped identifier like `CLN-20261228-A1B2C3`.
 */
export const generateDatedCode = (prefix, byteLength = 2) => {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(byteLength).toString('hex').toUpperCase();
  return `${prefix}-${datePart}-${randomPart}`;
};

/**
 * Parse `page` and `limit` query parameters with safe bounds.
 */
export const parsePagination = (query, defaultLimit = 100, maxLimit = 100) => {
  const rawPage = Number.parseInt(String(query?.page ?? '1'), 10);
  const rawLimit = Number.parseInt(String(query?.limit ?? defaultLimit), 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, maxLimit)
      : defaultLimit;
  return { page, limit, skip: (page - 1) * limit };
};

/**
 * Build a standard pagination metadata object for list responses.
 */
export const buildPaginationMeta = (total, page, limit) => ({
  total,
  page,
  limit,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});
