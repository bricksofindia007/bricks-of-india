// The share journeys with the switches on, and the no-personal-data rule for shared cards and links.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURE_FLAGS } from '../src/lib/feature-flags';
import { LAB_TOOLS } from '../src/lib/lab-tools';
import { SHARE_TARGETS, channelLink, targetForPath, shareEnabled } from '../src/lib/share';
import { cardCopy, toolCardCopy, cardFileName } from '../src/lib/share-card';
import { wishlistSharePath } from '../src/lib/wishlist-share';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('switches on', () => {
  it('shareEnabled and shareCardImage are on, and the share control is shown', () => {
    expect(FEATURE_FLAGS.shareEnabled).toBe(true);
    expect(FEATURE_FLAGS.shareCardImage).toBe(true);
    expect(shareEnabled(FEATURE_FLAGS)).toBe(true);
  });
  it('My Collection page is on; the wishlist card does not depend on it', () => {
    expect(FEATURE_FLAGS.myCollectionPage).toBe(true);
  });
});

describe('journey: share a wishlist from /wishlist, open the link as another visitor', () => {
  it('the guest wishlist renders the share control with the wishlist card (not gated by myCollectionPage)', () => {
    const src = read('src/components/wishlist/GuestWishlist.tsx');
    expect(src).toMatch(/<ShareControl target=\{\{ id: 'guest-wishlist'[^}]*\}\} listCard=\{\{ kind: 'wishlist'/);
    const shareLine = src.split('\n').find((l) => l.includes('<ShareControl')) ?? '';
    expect(shareLine).not.toMatch(/myCollectionPage/);
  });
  it('the shared link is built from set numbers only and opens the shared page', () => {
    const path = wishlistSharePath(['75192', '10316']);
    expect(path).toMatch(/^\/wishlist\/[0-9A-Za-z,\-_]+$/);
    expect(path).not.toMatch(/@|₹|%40|%E2%82%B9/);
  });
  it('the shared page is noindex and is behind shareEnabled', () => {
    const src = read('src/app/wishlist/[sets]/page.tsx');
    expect(src).toMatch(/if \(!shareEnabled\(FEATURE_FLAGS\)\) notFound\(\)/);
    expect(src).toMatch(/robots:\s*\{[^}]*index:\s*false/);
  });
});

describe('journey: share a Lab tool and Minifig HQ', () => {
  it('every live Lab tool with a page is a registered share target, and Minifig HQ is registered', () => {
    const live = LAB_TOOLS.filter((t) => t.href !== null && t.id !== 'community');
    expect(live.length).toBeGreaterThan(0);
    for (const t of live) {
      expect(targetForPath(t.href as string)).not.toBeNull();
    }
    expect(targetForPath('/minifig-hq')?.title).toBe('Minifig HQ');
    expect(SHARE_TARGETS.some((t) => t.id === 'minifig-hq')).toBe(true);
  });
  it('the share text for a Lab tool or Minifig HQ carries only its title and its public link', () => {
    const link = channelLink('whatsapp', 'Minifig HQ', 'https://www.bricksofindia.com/minifig-hq');
    expect(link).not.toBeNull();
    expect(decodeURIComponent(link as string)).toBe('https://wa.me/?text=Minifig HQ https://www.bricksofindia.com/minifig-hq');
  });
});

describe('journey: Instagram card', () => {
  it('on a phone the Instagram channel uses the share sheet with the card; on a desktop the card is saved', () => {
    const src = read('src/components/share/ShareControl.tsx');
    expect(src).toMatch(/saveInstagramCard/);
    expect(src).toMatch(/a\.download = /);
    expect(src).toMatch(/cardFileName\(card/);
    expect(src).toMatch(/URL\.createObjectURL\(blob\)/);
  });
  it('the approved wishlist line is the card line, and the file name carries no visitor or list detail', () => {
    const copy = cardCopy('wishlist', 2);
    expect(copy.heading).toBeTruthy();
    expect(cardFileName('wishlist', 'story')).toBe('my-wishlist-story.png');
    expect(cardFileName('tool', 'story')).toBe('bricks-of-india-story.png');
  });
});

describe('no email, name or rupee value in a shared card or link', () => {
  it('tool and list card copy carry no @, no rupee sign and no rupee amount', () => {
    const texts = [
      cardCopy('wishlist', 3), cardCopy('collection', 3), toolCardCopy('Minifig HQ'),
    ].flatMap((c) => [c.heading, c.count, (c as { line?: string }).line ?? ''].map(String));
    for (const s of texts) {
      expect(s).not.toMatch(/@/);
      expect(s).not.toMatch(/₹|Rs\.?\s*\d|INR\s*\d/);
    }
  });
  it('the card code reads no personal store (no email, name or account field)', () => {
    const card = read('src/lib/share-card.ts');
    expect(card).not.toMatch(/\bemail\b|\bfirstName\b|\bdisplayName\b|\buser_?id\b/i);
  });
});
