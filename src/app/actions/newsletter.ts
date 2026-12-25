'use server';

import { createServerClient } from '@/lib/supabase';
import { makeUnsubscribeToken, UNSUB_PATH, UNSUB_KEY_NAME } from '@/lib/newsletter-unsubscribe';
import { Resend } from 'resend';

export async function subscribeNewsletter(email: string): Promise<{ ok: boolean; duplicate?: boolean }> {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false };
  }

  const supabase = createServerClient();
  const { data: row, error } = await supabase
    .from('newsletter_subscribers')
    .insert({ email })
    .select('id')
    .single();

  const duplicate = error?.code === '23505';
  if (error && !duplicate) {
    console.error('[supabase-write] table=newsletter_subscribers op=insert error:', error);
    return { ok: false };
  }

  // Send confirmation only on new subscribers (not duplicates)
  if (!duplicate) {
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      // One-tap unsubscribe: the link in the mail and the two list headers. No link when the key is not provisioned.
      const unsubToken = row?.id ? makeUnsubscribeToken(row.id) : null;
      if (row?.id && !unsubToken) console.error(`[newsletter] unsubscribe link not sent: ${UNSUB_KEY_NAME} is not set`);
      const unsubUrl = unsubToken ? `https://bricksofindia.com${UNSUB_PATH}?t=${unsubToken}` : null;
      console.log('[newsletter] sending confirmation');
      const { error: mailErr } = await resend.emails.send({
        from: 'Bricks of India <abhinav@bricksofindia.com>',
        replyTo: 'abhinav@bricksofindia.com',
        to: email,
        headers: unsubUrl
          ? { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
          : undefined,
        subject: "You're in. Your wallet has been warned. 🧱",
        text: [
          "Welcome to Bricks of India.",
          "",
          "You'll hear from us when LEGO prices in India are actually worth talking about — new set launches, price drops, import alerts, and the occasional rant about why sets cost 40% more here than everywhere else.",
          "",
          "No spam. No daily blasts. Just the stuff that matters to your wallet.",
          "",
          "In the meantime, check out what's on at bricksofindia.com — prices from Toycra and LEGO.in, all in one place. We check prices daily.",
          "",
          "On that bombshell,",
          "Abhinav",
          "Bricks of India — https://bricksofindia.com",
          ...(unsubUrl ? ["", `Wallet had enough? Unsubscribe in one tap: ${unsubUrl}`] : []),
        ].join('\n'),
        html: `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a1a;">
  <h2 style="color:#f59e0b;font-size:24px;margin-bottom:4px;">You're in.</h2>
  <h3 style="color:#1a1a1a;font-size:18px;margin-top:0;">Your wallet has been warned. 🧱</h3>

  <p>Welcome to <strong>Bricks of India</strong>.</p>

  <p>You'll hear from us when LEGO prices in India are actually worth talking about — new set launches, price drops, import alerts, and the occasional rant about why sets cost 40% more here than everywhere else.</p>

  <p>No spam. No daily blasts. Just the stuff that matters to your wallet.</p>

  <p>In the meantime, check out what's on:</p>

  <p style="margin:16px 0;">
    <a href="https://bricksofindia.com/compare"
       style="background:#f59e0b;color:#1a1a1a;font-weight:bold;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">
      Compare LEGO Prices in India →
    </a>
  </p>

  <p style="font-size:13px;color:#6b7280;margin-top:32px;">
    Prices from Toycra and LEGO.in, all in one place. We check prices daily.<br>
    <a href="https://bricksofindia.com/legal/privacy" style="color:#6b7280;">Privacy Policy</a> ·
    You subscribed at <a href="https://bricksofindia.com" style="color:#6b7280;">bricksofindia.com</a>${unsubUrl ? ` · <a href="${unsubUrl}" style="color:#6b7280;">Wallet had enough? Unsubscribe in one tap</a>` : ''}
  </p>

  <p style="font-size:13px;color:#6b7280;">
    On that bombshell,<br>
    <strong>Abhinav</strong> — Bricks of India
  </p>
</body>
</html>`,
      });
      if (mailErr) {
        console.error('[newsletter] confirmation email FAILED',
          '| name:', mailErr.name,
          '| message:', mailErr.message,
        );
      } else {
        console.log('[newsletter] confirmation sent ok');
      }
    } catch (mailErr: any) {
      // Log but don't fail the subscription — user is already in the DB
      console.error('[newsletter] confirmation email FAILED (thrown)',
        '| message:', mailErr?.message,
      );
    }
  }

  return { ok: true, duplicate };
}
