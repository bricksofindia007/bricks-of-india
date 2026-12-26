// Order 89 amendment 3 (A2): the set page's top grid has one column on the phone, fixed at most the screen wide, so a long
// name or a wide button cannot push the page sideways. The cause was a grid with no column set below lg, whose one
// implicit column grew to the widest child. Measuring the page in a browser is a separate step; this keeps the fix in place.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = readFileSync(join(process.cwd(), 'src/app/sets/[slug]/page.tsx'), 'utf8');

describe('set page on the phone (A2)', () => {
  it('the top grid sets one column below lg, not an implicit auto column', () => {
    expect(src).toMatch(/className="grid grid-cols-1 lg:grid-cols-5 gap-8"/);
    expect(src).not.toMatch(/className="grid lg:grid-cols-5 gap-8"/);
  });
});
