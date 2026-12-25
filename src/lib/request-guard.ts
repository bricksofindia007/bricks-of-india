import type { NextRequest } from 'next/server';

// Sign-in and account POSTs take a JSON body from this site only. A form on another site cannot send
// application/json without a preflight, and the browser always sends Origin on a cross-site request.
export const SITE_ORIGINS: ReadonlySet<string> = new Set(['https://bricksofindia.com', 'https://www.bricksofindia.com']);

export function jsonFromSite(request: NextRequest): boolean {
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return false;
  const origin = request.headers.get('origin');
  if (!origin) return false;
  return SITE_ORIGINS.has(origin) || origin === request.nextUrl.origin;
}
