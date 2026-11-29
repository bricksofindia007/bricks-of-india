// Short link for a Quiet Panic sequence number (B4): /q/<n> -> the video's set page, tagged. See src/lib/short-links.ts.
import { NextResponse, type NextRequest } from 'next/server';
import { resolveShortLink } from '@/lib/short-links';
import { shortLinkDeps } from '@/lib/short-links-db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ n: string }> }) {
  const { n } = await params;
  const { location } = await resolveShortLink('q', n, shortLinkDeps);
  return NextResponse.redirect(new URL(location, req.url), 301);
}
