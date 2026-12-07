// Vercel schedules with a path target send CRON_SECRET as a Bearer token.
// Exact match only; a missing or short (< 16 characters) secret never works.
export function cronAuthorized(req, secret = process.env.CRON_SECRET) {
  return !!secret && secret.length >= 16 && req.headers.get('authorization') === `Bearer ${secret}`;
}
