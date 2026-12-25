// Short link for a Quiet Panic sequence number
import { NextResponse, type NextRequest } from 'next/server';
import { resolveShortLink } from '@/lib/short-links';
import { shortLinkDeps } from '@/lib/short-links-db';
import { FEATURE_FLAGS } from '@/lib/feature-flags';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ n: string }> }) {
  const { n } = await params;
  const { location } = await resolveShortLink('q', n, shortLinkDeps, FEATURE_FLAGS.shortLinksEnabled);
  // 302 and no-store: the counter must see every visit, so no browser or cache may keep the redirect.
  return NextResponse.redirect(new URL(location, req.url), {
    status: 302,
    headers: { 'Cache-Control': 'no-store' },
  });
}
