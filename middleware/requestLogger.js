/**
 * Log every incoming API request when its response finishes:
 * timestamp, HTTP method, URL, status code, duration (ms), and caller role/email.
 * Never logs passwords, OTPs, tokens, or request bodies.
 */
export const requestLogger = (req, res, next) => {
  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const timestamp = new Date().toISOString();
    const caller = req.staff
      ? `${req.staff.role}: ${req.staff.email}`
      : 'guest';

    const line = `[${timestamp}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${durationMs.toFixed(1)}ms) [${caller}]`;

    if (res.statusCode >= 500) {
      console.error(line);
    } else if (res.statusCode >= 400) {
      console.warn(line);
    } else {
      console.log(line);
    }
  });

  next();
};
