import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// The default picture for shared links: 1200 x 630, under a new name (the old address stays for shares already made).
const ROOT = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

/** The pixel size of a JPEG, read from its frame header. Returns null when the file is not a JPEG. */
function jpegSize(file: string): { width: number; height: number } | null {
  const b = fs.readFileSync(file);
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i += 1; continue; }
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

describe('the default picture for shared links', () => {
  it('is 1200 x 630', () => {
    expect(jpegSize(path.join(ROOT, 'public/assets/share-default.jpg'))).toEqual({ width: 1200, height: 630 });
  });

  it('the old square default is still there (old shares keep working)', () => {
    expect(fs.existsSync(path.join(ROOT, 'public/assets/og-image.jpg'))).toBe(true);
  });

  it('the metadata, the brand file and the root layout all name the new address, and none names the old one', () => {
    for (const f of ['src/lib/metadata.ts', 'src/lib/brand.ts', 'src/app/layout.tsx']) {
      expect(read(f), f).toContain('/assets/share-default.jpg');
      expect(read(f), f).not.toContain('/assets/og-image.jpg');
    }
  });
});
