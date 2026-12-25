// One-tap unsubscribe for the newsletter. The link and the mail headers carry a token: the row id, a dot, and an
// HMAC of the id under the server key SIGN_IN_HASH_KEY (purpose-separated by a fixed prefix, so the same key's other
// hashes never match a token). No address is in the token or the link.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { getSecret } from '@/lib/get-secret';

export const UNSUB_KEY_NAME = 'SIGN_IN_HASH_KEY';
const PURPOSE = 'newsletter-unsub:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sign(id: string, key: string): string {
  return createHmac('sha256', key).update(PURPOSE + id).digest('base64url');
}

/** The token for one subscriber row, or null when the key is not provisioned (no link is then sent). */
export function makeUnsubscribeToken(id: string, key: string | undefined = getSecret(UNSUB_KEY_NAME)): string | null {
  if (!key || !UUID.test(id)) return null;
  return `${id}.${sign(id, key)}`;
}

/** The row id when the token is genuine, otherwise null. Constant-time comparison. */
export function checkUnsubscribeToken(token: string | null | undefined, key: string | undefined = getSecret(UNSUB_KEY_NAME)): string | null {
  if (!key || !token) return null;
  const dot = token.indexOf('.');
  if (dot < 0) return null;
  const id = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!UUID.test(id)) return null;
  const want = Buffer.from(sign(id, key));
  const got = Buffer.from(sig);
  if (want.length !== got.length) return null;
  return timingSafeEqual(want, got) ? id : null;
}

/** The address that serves the page (GET) and takes the one-tap POST. The header and the mail link both name it. */
export const UNSUB_PATH = '/api/newsletter/unsubscribe';
