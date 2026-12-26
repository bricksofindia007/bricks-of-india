// The content security policy (src/lib/csp.ts) against the code: every host that a script, frame or fetch in src/ loads is
// allowed by the policy, the admin page gets the report-only header with the human check's host, and the public pages do
// not. Reads the source; no network.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PUBLIC_CSP, ADMIN_CSP, cspHeaderFor } from '../src/lib/csp';

const root = join(__dirname, '..', 'src');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

// Browser-side code only: the policy governs what the browser loads, not what the server fetches. The policy file itself is excluded.
const isBrowserFile = (rel: string, text: string): boolean => rel !== 'lib/csp.ts' && (rel.startsWith('components/') || /^\s*['"]use client['"]/.test(text));

const hostOf = (url: string) => { try { return new URL(url).host; } catch { return null; } };

// Hosts a file loads as script, frame or fetch target, read from its source lines.
function loadedHosts(file: string): { script: string[]; frame: string[]; fetch: string[] } {
  const script: string[] = [];
  const frame: string[] = [];
  const fetchHosts: string[] = [];
  const text = readFileSync(file, 'utf8');
  for (const line of text.split('\n')) {
    const urls = [...line.matchAll(/https:\/\/[a-zA-Z0-9.*-]+/g)].map((m) => m[0]);
    if (urls.length === 0) continue;
    if (/<Script\b|<script\b/.test(line)) script.push(...urls.map((u) => hostOf(u) ?? u));
    if (/<iframe\b/.test(line) || /frame/i.test(line) && /src=/.test(line)) frame.push(...urls.map((u) => hostOf(u) ?? u));
    if (/fetch\(/.test(line)) fetchHosts.push(...urls.map((u) => hostOf(u) ?? u));
  }
  return { script, frame, fetch: fetchHosts };
}

// Does a directive of a policy allow a host? Wildcards (*.example.com) match subdomains.
function allows(policy: readonly string[], directive: string, host: string): boolean {
  const d = policy.find((p) => p.startsWith(directive + ' ') || p === directive);
  if (!d) return false;
  return d.split(/\s+/).slice(1).some((src) => {
    if (src.startsWith('*.')) return host.endsWith(src.slice(1)) || host === src.slice(2);
    return src === host || src === `https://${host}`;
  });
}

describe('header per path', () => {
  it('public pages are enforced and do not allow the human check', () => {
    for (const path of ['/', '/sets/10305', '/lab/cmf-tracker', '/wishlist']) {
      const h = cspHeaderFor(path);
      expect(h.name).toBe('Content-Security-Policy');
      expect(h.value).not.toContain('challenges.cloudflare.com');
    }
  });
  it('admin pages are report-only and allow the human check for script and frame', () => {
    for (const path of ['/admin', '/admin/pending']) {
      const h = cspHeaderFor(path);
      expect(h.name).toBe('Content-Security-Policy-Report-Only');
      expect(h.value).toMatch(/script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
      expect(h.value).toMatch(/frame-src [^;]*https:\/\/challenges\.cloudflare\.com/);
    }
  });
  it('Cloudflare visitor counter: its script host is allowed in script-src and its beacon host in connect-src, on both policies', () => {
    for (const policy of [PUBLIC_CSP, ADMIN_CSP]) {
      expect(allows(policy, 'script-src', 'static.cloudflareinsights.com')).toBe(true);
      expect(allows(policy, 'connect-src', 'cloudflareinsights.com')).toBe(true);
    }
  });
  it('nothing else is opened for the visitor counter: no other host is added to the public policy', () => {
    const scriptSrc = PUBLIC_CSP.find((p) => p.startsWith('script-src')) ?? '';
    const connectSrc = PUBLIC_CSP.find((p) => p.startsWith('connect-src')) ?? '';
    expect(scriptSrc.split(/\s+/).filter((s) => s.includes('cloudflareinsights'))).toEqual(['https://static.cloudflareinsights.com']);
    expect(connectSrc.split(/\s+/).filter((s) => s.includes('cloudflareinsights'))).toEqual(['https://cloudflareinsights.com']);
  });
  it('the share card may load its picture as a blob into an image, on both policies', () => {
    for (const policy of [PUBLIC_CSP, ADMIN_CSP]) {
      expect(policy.find((p) => p.startsWith('img-src'))).toContain('blob:');
    }
  });
});

describe('every host in src/ is allowed', () => {
  const files = walk(root);
  it('every script host is allowed by the public script-src, or is the admin human check on admin files only', () => {
    const problems: string[] = [];
    for (const f of files) {
      const rel = relative(root, f).replace(/\\/g, '/');
      const text0 = readFileSync(f, 'utf8');
      if (!isBrowserFile(rel, text0)) continue;
      const { script, frame, fetch: fh } = loadedHosts(f);
      const isAdminFile = rel.startsWith('app/admin/') || rel.startsWith('components/admin/') || rel === 'app/admin/turnstile-widget.tsx';
      for (const h of script) {
        if (!allows(PUBLIC_CSP, 'script-src', h) && !(isAdminFile && allows(ADMIN_CSP, 'script-src', h))) problems.push(`${rel}: script ${h}`);
      }
      for (const h of frame) {
        if (!allows(PUBLIC_CSP, 'frame-src', h) && !(isAdminFile && allows(ADMIN_CSP, 'frame-src', h))) problems.push(`${rel}: frame ${h}`);
      }
      for (const h of fh) {
        // A fetch goes to the same site (relative) or to a host the connect-src allows.
        if (!allows(PUBLIC_CSP, 'connect-src', h) && !(isAdminFile && allows(ADMIN_CSP, 'connect-src', h))) problems.push(`${rel}: fetch ${h}`);
      }
    }
    expect(problems).toEqual([]);
  });
  it('the human check host appears only in the admin turnstile file', () => {
    const users = files.filter((f) => { const t = readFileSync(f, 'utf8'); return isBrowserFile(relative(root, f).replace(/\\/g, '/'), t) && t.includes('challenges.cloudflare.com'); })
      .map((f) => relative(root, f).replace(/\\/g, '/'));
    expect(users).toEqual(['app/admin/turnstile-widget.tsx']);
  });
  it('every object URL feeds an image, or is a file download (blob: is in img-src for the image case)', () => {
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      if (!text.includes('createObjectURL')) continue;
      expect(text, relative(root, f)).toMatch(/new Image\(\)|<img|HTMLImageElement|\.download\s*=/);
    }
  });
});
