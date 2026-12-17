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
