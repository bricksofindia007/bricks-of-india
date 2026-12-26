// The privacy page: two approved sentences (owner's yes, 26 Dec 2026), the date line, and the deletion text without
// "your price alerts" (there is no such feature). Nothing else on the page is held here.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const page = read('src/app/legal/privacy/page.tsx');
const legal = read('src/lib/legal-copy.ts');

describe('the privacy page', () => {
  it('the newsletter paragraph ends with the approved sentence', () => {
    expect(page).toContain('You can unsubscribe at any time using the link in any email we send. We keep your email address until you unsubscribe. No clingy goodbyes.</p>');
  });
  it('the contact paragraph ends with the approved sentence', () => {
    expect(page).toContain('contact form</a>. Write to us and your message lands in our inbox. We keep it for up to 12 months in case the conversation has a sequel, then we delete it.</p>');
  });
  it('the date line says December 2026', () => {
    expect(page).toContain('Last updated: December 2026');
    expect(page).not.toContain('Last updated: October 2026');
  });
});

describe('the deletion text', () => {
  it('no longer names price alerts, and the rest of the sentence is unchanged', () => {
    expect(legal).not.toContain('price alerts');
    expect(legal).toContain('What gets deleted: your account, your Collection, your Wishlist, and your email address from our sign-in records.');
  });
});
