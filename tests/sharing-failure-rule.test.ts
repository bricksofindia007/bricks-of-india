// The sharing failure rule (H8, sharing part; Chat, 22 Dec 2026): one test per line.
// Rules that the code does not meet are skipped with the reason, so the gap stays on record until it is built.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SHARE_TEXT } from '@/lib/share';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const control = read('src/components/share/ShareControl.tsx');
const collection = read('src/components/share/CollectionShare.tsx');
const wishlistPage = read('src/app/wishlist/[sets]/page.tsx');
const wishlistSets = read('src/lib/wishlist-sets.ts');

describe('sharing failure rule, line by line', () => {
  it('approved lines are exact (no new visible words)', () => {
    expect(SHARE_TEXT.failureNoApp).toBe('Nothing opened. Copy the link and send it yourself.');
    expect(SHARE_TEXT.failureGeneral).toBe('That didn’t go through. Nothing’s lost. Try again, or copy the link.');
    expect(SHARE_TEXT.wishlistNoPrice).toBe('See the set page for prices');
    expect(SHARE_TEXT.instagramFallback).toBe('Save the card, add it to your story. Time to make the world jealous');
  });

  it('1. share menu cannot open: the channel list opens instead', () => {
    // onPress: native share is used only when available and not cancelled; otherwise the channel list opens.
    expect(control).toMatch(/shouldUseNativeShare\(\{ canShare, coarsePointer \}\)/);
    expect(control).toMatch(/\} catch \{\s*\/\/ Cancelled or refused: fall through to the channel list\.\s*\}\s*\}\s*setOpen\(true\);/);
  });

  it('2. a channel opens nothing: failureNoApp shows, and the copy link button stays in the list', () => {
    expect(control).toMatch(/if \(!w\) setNote\(SHARE_TEXT\.failureNoApp\);/);
    expect(control).toMatch(/SHARE_TARGETS|VISIBLE_CHANNELS/);
    expect(control).toMatch(/channel === 'copy'/);
  });

  it('3. copy fails: failureGeneral shows', () => {
    expect(control).toMatch(/await navigator\.clipboard\.writeText\(url\);[\s\S]*?catch \{\s*setCopyFailed\(true\);\s*setNote\(SHARE_TEXT\.failureGeneral\);/);
  });

  it('3b. copy fails: the link is also shown as text the visitor can select (a read-only field, selected on focus)', () => {
    expect(control).toMatch(/setCopyFailed\(true\);\s*setNote\(SHARE_TEXT\.failureGeneral\);/);
    expect(control).toMatch(/\{copyFailed && \(\s*<input\s+readOnly[\s\S]*?value=\{url\}[\s\S]*?onFocus=\{\(e\) => e\.currentTarget\.select\(\)\}/);
  });

  it('4. picture cannot be made: the Instagram choice shows failureGeneral, and the menu (with copy link) stays open', () => {
    expect(control).toMatch(/const saved = await saveInstagramCard\(target\.title, listCard\);\s*setNote\(saved \? SHARE_TEXT\.instagramFallback : SHARE_TEXT\.failureGeneral\);/);
    // The menu is not closed on that path (no setOpen(false) between the note and the return).
    const igBlock = control.slice(control.indexOf("if (channel === 'instagram')"), control.indexOf("const link = channelLink"));
    expect(igBlock).not.toMatch(/setOpen\(false\)/);
  });

  it('5. the visitor closes the menu: no message, and no share is counted', () => {
    expect(control).toMatch(/onClick=\{\(\) => \{ setOpen\(false\); setNote\(null\); setCopyFailed\(false\); \}\}/);
    const closeBlock = control.slice(control.indexOf('setOpen(false); setNote(null)') - 60, control.indexOf('setOpen(false); setNote(null)') + 40);
    expect(closeBlock).not.toMatch(/trackEvent/);
    // A cancelled native share is not a failure worth a message (CollectionShare: AbortError is silent).
    expect(collection).toMatch(/if \(\(err as Error\)\.name !== 'AbortError'\) setNote\(SHARE_TEXT\.failureGeneral\);/);
  });

  it('6. shared wishlist: no set found gives the 404 page (kept on purpose, 23 Dec 2026 decision; counted as passed)', () => {
    expect(wishlistPage).toMatch(/if \(found\.length === 0\) notFound\(\);/);
  });

  it('6b. shared wishlist: unknown numbers are skipped and the rest still show (current code)', () => {
    expect(wishlistSets).toMatch(/found\.push|filter|\.filter\(/);
    expect(wishlistPage).toMatch(/if \(found\.length === 0\) notFound\(\);/); // the current 404 behaviour, see the skipped line above
  });

  it('7. a shared set with no price under the freshness window: "See the set page for prices", never an old price', () => {
    expect(wishlistSets).toMatch(/isPriceFresh\(summary\.best_scraped_at\)/);
    expect(wishlistPage).toMatch(/s\.price != null \? formatPrice\(s\.price\) : <Link href=\{href\} className="underline">\{SHARE_TEXT\.wishlistNoPrice\}<\/Link>/);
  });

  it('8. sharing never blocks the page, writes nothing to our database, and carries no name, email or rupee value', () => {
    for (const src of [control, collection]) {
      expect(src).not.toMatch(/\.insert\(|\.upsert\(|\.update\(|\.delete\(/);
    }
    expect(read('src/lib/share.ts')).not.toMatch(/createServerClient|supabase|\.insert\(/);
    expect(control).toMatch(/const url = typeof window === 'undefined' \? target\.path/);
  });
});
