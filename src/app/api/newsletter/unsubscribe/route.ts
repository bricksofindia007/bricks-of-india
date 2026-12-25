// POST removes one subscriber row. Two callers: the mail program's one-tap POST (body List-Unsubscribe=One-Click, which
// needs a plain 2xx answer) and the page's button (a redirect to the same friendly answer). GET never removes anything:
// mail scanners open links. Every answer is the same, so nothing is revealed about a token.
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase';
import { checkUnsubscribeToken, UNSUB_PAGE } from '@/lib/newsletter-unsubscribe';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  return NextResponse.redirect(new URL(`${UNSUB_PAGE}?t=${encodeURIComponent(t)}`, req.url), 303);
}

export async function POST(req: NextRequest) {
  const body = new URLSearchParams(await req.text().catch(() => ''));
  const oneTap = body.get('List-Unsubscribe') === 'One-Click';
  const t = new URL(req.url).searchParams.get('t') ?? body.get('t');
  const id = checkUnsubscribeToken(t);
  if (id) {
    const supabase = createServerClient();
    const { error } = await supabase.from('newsletter_subscribers').delete().eq('id', id);
    if (error) console.error('[newsletter] unsubscribe failed: a database error');
  }
  if (oneTap) return new NextResponse('You are unsubscribed.', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return NextResponse.redirect(new URL(`${UNSUB_PAGE}?done=1`, req.url), 303);
}
