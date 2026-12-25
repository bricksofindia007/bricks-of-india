// One-tap unsubscribe, served from this route alone: no site layout, no analytics, so the token never reaches a third party.
// GET shows the page (one button; deletes nothing: mail scanners open links). POST deletes one row.
// Callers of POST: the mail program's one-tap POST (body List-Unsubscribe=One-Click: plain-text answer), and the page's button (HTML answer).
// Every token problem (wrong, repeated) gets the same friendly answer. A database error says it did not work and returns 500 so the mail program retries.
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase';
import { checkUnsubscribeToken, UNSUB_KEY_NAME } from '@/lib/newsletter-unsubscribe';
import { getSecret } from '@/lib/get-secret';

const FAILURE_WORDS = 'Well, that did not work. Your wallet is stuck with us for one more minute. Please press the button again.';

export const dynamic = 'force-dynamic';

const SAFE = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

function page(body: string, status = 200): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>Unsubscribe | Bricks of India</title></head>
<body style="font-family:Arial,sans-serif;max-width:560px;margin:64px auto;padding:24px;color:#1a1a1a;">
${body}
</body>
</html>`;
  return new NextResponse(html, { status, headers: { ...SAFE, 'content-type': 'text/html; charset=utf-8' } });
}

function plain(text: string, status: number): NextResponse {
  return new NextResponse(text, { status, headers: { ...SAFE, 'content-type': 'text/plain; charset=utf-8' } });
}

const DONE = `<h1 style="font-size:24px;">Done.</h1>
<p>If that address was on our list, it is off now. No questions, no guilt trips.</p>
<p><a href="https://bricksofindia.com">Back to Bricks of India</a></p>`;

const FAILED = `<p style="font-size:18px;">${FAILURE_WORDS}</p>`;

export async function GET(req: NextRequest) {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  return page(`<h1 style="font-size:24px;">Leave the newsletter?</h1>
<p>One press and you are off the list. Nothing else changes.</p>
<form method="post" action="/api/newsletter/unsubscribe">
  <input type="hidden" name="t" value="${esc(t)}">
  <button type="submit" style="background:#f59e0b;color:#1a1a1a;font-weight:bold;padding:12px 24px;border-radius:8px;border:0;cursor:pointer;">Unsubscribe</button>
</form>`);
}

export async function POST(req: NextRequest) {
  const body = new URLSearchParams(await req.text().catch(() => ''));
  const oneTap = body.get('List-Unsubscribe') === 'One-Click';
  const t = new URL(req.url).searchParams.get('t') ?? body.get('t');
  // No key on the server: nothing can be checked, so nothing is removed. Say so (failure page, 500), not "Done".
  if (!getSecret(UNSUB_KEY_NAME)) {
    console.error(`[newsletter] unsubscribe failed: ${UNSUB_KEY_NAME} is not set`);
    return oneTap ? plain(FAILURE_WORDS, 500) : page(FAILED, 500);
  }
  const id = checkUnsubscribeToken(t);
  if (id) {
    const supabase = createServerClient();
    const { error } = await supabase.from('newsletter_subscribers').delete().eq('id', id);
    if (error) {
      console.error('[newsletter] unsubscribe failed: a database error');
      return oneTap ? plain(FAILURE_WORDS, 500) : page(FAILED, 500);
    }
  }
  return oneTap ? plain('You are unsubscribed.', 200) : page(DONE, 200);
}
