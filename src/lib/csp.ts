// Content security policy, set per path by src/middleware.ts.
//
// Public pages: enforced. Admin pages: report-only, with the human check (Cloudflare Turnstile) allowed, so it can be
// switched on later without changing the code that loads it. The two headers are never sent together on one response.
//
// 'unsafe-inline' stays in script-src only because the Google Analytics snippet in src/app/layout.tsx is an inline script
// (moving it to a nonce or hash is the next step, GEO-AUDIT-FIX-01). frame-src covers the YouTube video embeds.
// blob: in img-src is for the share card: the set picture is loaded as a blob and drawn into an image.

const GA = 'https://www.googletagmanager.com https://*.googletagmanager.com https://www.google-analytics.com';
const SUPABASE_CONNECT = "https://*.supabase.co wss://*.supabase.co https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com";
const TURNSTILE = 'https://challenges.cloudflare.com';

export const PUBLIC_CSP: readonly string[] = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${GA}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  `connect-src 'self' ${SUPABASE_CONNECT}`,
  'frame-src https://www.youtube.com https://www.youtube-nocookie.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

export const ADMIN_CSP: readonly string[] = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${GA} ${TURNSTILE}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  `connect-src 'self' ${SUPABASE_CONNECT} ${TURNSTILE}`,
  `frame-src https://www.youtube.com https://www.youtube-nocookie.com ${TURNSTILE}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

/** The header name and value for a path. Admin is report-only; everything else is enforced. */
export function cspHeaderFor(pathname: string): { name: string; value: string } {
  const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/');
  return isAdmin
    ? { name: 'Content-Security-Policy-Report-Only', value: ADMIN_CSP.join('; ') }
    : { name: 'Content-Security-Policy', value: PUBLIC_CSP.join('; ') };
}
