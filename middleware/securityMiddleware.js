/**
 * Apply baseline HTTP security headers without external dependencies.
 */
export const securityHeaders = (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=()'
  );
  if (process.env.NODE_ENV === 'production') {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains'
    );
  }
  next();
};

const hasUnsafeMongoKey = (value) => {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafeMongoKey(item));
  }
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.')) {
      return true;
    }
    if (hasUnsafeMongoKey(value[key])) {
      return true;
    }
  }
  return false;
};

/**
 * Reject requests containing MongoDB operator keys (`$...`) or dotted paths
 * to prevent NoSQL operator injection.
 */
export const rejectMongoOperators = (req, res, next) => {
  if (
    hasUnsafeMongoKey(req.body) ||
    hasUnsafeMongoKey(req.query) ||
    hasUnsafeMongoKey(req.params)
  ) {
    return res.status(400).json({
      message: 'Invalid request payload: disallowed operator key detected.',
    });
  }
  next();
};

/**
 * Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR).
 */
export const sanitizeSpreadsheetCell = (value) => {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
};
