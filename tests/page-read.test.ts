import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readPageText, readPageJson } from '../src/lib/page-read';

const require = createRequire(import.meta.url);
const cjs = require('../scripts/lib/page-read.cjs') as typeof import('../src/lib/page-read');

function streamed(parts: string[]): Response {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({
    start(c) { for (const p of parts) c.enqueue(enc.encode(p)); c.close(); },
  }));
}

for (const [name, impl] of [['site helper', { readPageText, readPageJson }], ['script helper', cjs]] as const) {
  describe(`${name}: reads a page within the limits, and stops a page over them`, () => {
    it('reads a normal body as text', async () => {
      expect(await impl.readPageText(new Response('<p>hello</p>'))).toBe('<p>hello</p>');
    });

    it('drops a leading byte-order mark, as res.text() does', async () => {
      const bom = '\uFEFF<rss><channel/></rss>';
      const out = await impl.readPageText(new Response(bom));
      expect(out.charCodeAt(0)).not.toBe(0xfeff);
      expect(out).toBe('<rss><channel/></rss>');
    });

    it('drops a byte-order mark in a JSON feed, so JSON.parse works', async () => {
      const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('{"ok":true}')]);
      expect(await impl.readPageJson(new Response(bytes))).toEqual({ ok: true });
    });

    it('reads a JSON body', async () => {
      expect(await impl.readPageJson(new Response('{"a":1}'))).toEqual({ a: 1 });
    });

    it('stops at once when the declared size is over the limit', async () => {
      const res = new Response('x', { headers: { 'content-length': String(4 * 1024 * 1024) } });
      await expect(impl.readPageText(res)).rejects.toThrow(/over the size limit/);
    });

    it('stops while streaming when the body grows past the limit, even with no declared size', async () => {
      await expect(impl.readPageText(streamed(['abcd', 'efgh']), { maxBytes: 6 })).rejects.toThrow(/over the size limit/);
    });

    it('stops when a read takes longer than the time limit', async () => {
      const slow = new Response(new ReadableStream({ pull() { return new Promise(() => {}); } }));
      await expect(impl.readPageText(slow, { timeoutMs: 50 })).rejects.toThrow(/too long/);
    });
  });
}
