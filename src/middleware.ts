import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { cspHeaderFor } from '@/lib/csp';
import { isThemeSort, themeHref } from '@/lib/theme-paging';

// Issue #114: bricksofindia.com and www served plain http:// directly with no
// redirect at all (confirmed live via curl, 2026-09-12 audit) -- Cloudflare's
// own "Always Use HTTPS" zone setting would be the simpler fix, but the
// current API token has no read/write permission on zone-level SSL/TLS
// settings (confirmed: GET .../settings/always_use_https -> 10000
// Authentication error), so this is the application-level fix that doesn't
// depend on that token's scope. Abhinav enabling "Always Use HTTPS" in the
// Cloudflare dashboard (SSL/TLS -> Edge Certificates) is still worth doing
// as a second, edge-level layer -- this middleware doesn't replace that,
// it just doesn't depend on it.
//
// Checks the x-forwarded-proto header directly rather than request.nextUrl's
// own protocol -- behind Cloudflare's proxy, nextUrl can report the
// connection Next itself sees (which may not reflect what the original
// client actually used), while x-forwarded-proto is the standard signal for
// what the client connected with.
// A theme page with a sort in the query string (?sort=, the form for visitors without script, or an old link) moves to the
// sorted address. The sort is read here, not in the page, so the theme pages stay static.
function themeSortRedirect(request: NextRequest): string | null {
  const match = /^\/themes\/([^/]+)\/?$/.exec(request.nextUrl.pathname);
  if (!match) return null;
  const sort = request.nextUrl.searchParams.get('sort');
  if (!sort || !isThemeSort(sort)) return null;
  const page = Number(request.nextUrl.searchParams.get('page'));
  return themeHref(match[1], { sort, page: Number.isInteger(page) && page > 1 ? page : 1 });
}

export function middleware(request: NextRequest) {
  const sorted = themeSortRedirect(request);
  if (sorted) return NextResponse.redirect(new URL(sorted, request.url), 308);
  const proto = request.headers.get('x-forwarded-proto');
  if (proto === 'http') {
    const httpsUrl = new URL(request.url);
    httpsUrl.protocol = 'https:';
    return NextResponse.redirect(httpsUrl, 308);
  }
  const res = NextResponse.next();
  const csp = cspHeaderFor(request.nextUrl.pathname);
  res.headers.set(csp.name, csp.value);
  return res;
}
