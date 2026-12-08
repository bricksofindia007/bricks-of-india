import { describe, it, expect } from 'vitest';
import { headAsGet } from '../worker/head-as-get';
import { handleWithEdgeCache, type EdgeStore } from '../worker/edge-cache';

function fakeStore(): EdgeStore {
  const map = new Map<string, Response>();
  return {
    async match(key) { const r = map.get(key.url); return r ? new Response(r.body, r) : undefined; },
    async put(key, response) { map.set(key.url, response); },
  };
}
const page = () => new Response('<html>page</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 's-maxage=2' } });
const pending: Promise<unknown>[] = [];
const waitUntil = (p: Promise<unknown>) => { pending.push(p); };
const flush = async () => { await Promise.all(pending.splice(0)); };
const ON = { enabled: true, ignoreOriginNoStore: true };

describe('HEAD requests (uptime monitors) use the stored page copy', () => {
  it('a GET passes straight through with its body', async () => {
    const r = await headAsGet(new Request('https://x.test/news'), async () => page());
    expect(await r.text()).toBe('<html>page</html>');
  });
  it('a HEAD is handled as a GET and answered with the same status and headers, no body', async () => {
    const seen: string[] = [];
    const r = await headAsGet(new Request('https://x.test/news', { method: 'HEAD' }), async (req) => { seen.push(req.method); return page(); });
    expect(seen).toEqual(['GET']);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/html');
    expect(r.body).toBeNull();
  });
  it('two HEADs on /news render once: the second is a hit from the stored copy', async () => {
    const store = fakeStore();
    let renders = 0;
    const origin = async () => { renders++; return page(); };
    const handle = (req: Request) => handleWithEdgeCache(req, origin, store, waitUntil, ON);
    const a = await headAsGet(new Request('https://x.test/news', { method: 'HEAD' }), handle);
    expect(a.headers.get('x-boi-edge-cache')).toBe('miss');
    await flush();
    const b = await headAsGet(new Request('https://x.test/news', { method: 'HEAD' }), handle);
    expect(b.headers.get('x-boi-edge-cache')).toBe('hit');
    expect(b.body).toBeNull();
    expect(renders).toBe(1);
    const g = await headAsGet(new Request('https://x.test/news'), handle);
    expect(g.headers.get('x-boi-edge-cache')).toBe('hit');
    expect(await g.text()).toBe('<html>page</html>');
  });
  it('a signed-in HEAD still bypasses the stored copy', async () => {
    const store = fakeStore();
    let renders = 0;
    const handle = (req: Request) => handleWithEdgeCache(req, async () => { renders++; return page(); }, store, waitUntil, ON);
    const r = await headAsGet(new Request('https://x.test/news', { method: 'HEAD', headers: { cookie: 'boi_account=x' } }), handle);
    expect(r.headers.get('x-boi-edge-cache')).toBe('bypass');
    expect(renders).toBe(1);
  });
});
