// Per-IP limits for the endpoints the CDN doesn't cache (admin and sync).
// In memory per server instance: on Vercel each instance counts separately,
// so this stops bursts from one client rather than a determined attacker
// (Supabase Auth has its own sign-in limits).
const hits = new Map();

export function clientIp(req) {
  return (req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown').trim();
}

// true = allowed. Default: 30 requests per minute per IP per bucket.
export function allow(req, bucket, { limit = 30, windowMs = 60_000 } = {}) {
  const now = Date.now(), key = `${bucket}:${clientIp(req)}`;
  const a = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (a.length >= limit) { hits.set(key, a); return false; }
  a.push(now);
  hits.set(key, a);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return true;
}

export const tooMany = () => Response.json({ error: 'Too many requests. Wait a minute.' }, { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } });
