import { SITE_URL } from '../lib/brand.mjs';

// Search engines may index the public site, not the admin pages or raw data.
export default function robots() {
  return { rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/api/'] }, host: SITE_URL };
}
