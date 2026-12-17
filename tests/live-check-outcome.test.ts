import { describe, it, expect } from 'vitest';
import { classifyCheck, cloudflareHeaders, blockedWarning, blockedAlert, parseRawHeaders } from '../scripts/ci/live-check-outcome.mjs';

describe('live check outcome', () => {
  it('200 passes; 403 is blocked (a warning); no response is unreachable; anything else fails', () => {
    expect(classifyCheck(200)).toBe('pass');
    expect(classifyCheck('200')).toBe('pass');
    expect(classifyCheck(403)).toBe('blocked');
    expect(classifyCheck('403')).toBe('blocked');
    expect(classifyCheck('000')).toBe('unreachable');
    expect(classifyCheck(500)).toBe('fail');
    expect(classifyCheck('404')).toBe('fail');
  });

  it('reads cf-ray and server whatever the header case, and reports none when absent', () => {
    expect(cloudflareHeaders({ 'CF-Ray': '8a1b-BOM', Server: 'cloudflare' })).toEqual({ cfRay: '8a1b-BOM', server: 'cloudflare' });
    expect(cloudflareHeaders({})).toEqual({ cfRay: null, server: null });
  });

  it('a blocked check gets a warning line that names its cf-ray and server, not a pass', () => {
    const w = blockedWarning({ name: '/compare', status: 403, headers: { 'cf-ray': 'abc-LHR', server: 'cloudflare' } });
    expect(w).toContain('cf-ray=abc-LHR');
    expect(w).toContain('server=cloudflare');
    expect(w).toContain('not a pass');
  });

  it('no blocked check gives no alert', () => {
    expect(blockedAlert([])).toBeNull();
    expect(blockedAlert([{ name: 'a', url: 'u', status: 200, headers: {} }, { name: 'b', url: 'u', status: 500, headers: {} }])).toBeNull();
  });

  it('several blocked checks give exactly one alert that lists each with its cf-ray', () => {
    const a = blockedAlert([
      { name: 'search', url: 'https://x/api/sets/search?q=Concorde', status: 403, headers: { 'cf-ray': 'r1', server: 'cloudflare' } },
      { name: 'compare', url: 'https://x/compare?q=Technic', status: 403, headers: { 'cf-ray': 'r2', server: 'cloudflare' } },
      { name: 'themes', url: 'https://x/themes/star-wars', status: 200, headers: {} },
    ]);
    expect(a).not.toBeNull();
    expect(a!.subject).toContain('2 live check(s)');
    expect(a!.body).toContain('cf-ray=r1');
    expect(a!.body).toContain('cf-ray=r2');
    expect(a!.body).toContain('not a site failure');
  });
});

describe('raw header parsing', () => {
  it('reads curl -D output into lower-case keys, skipping the status line', () => {
    const raw = 'HTTP/2 403 \r\nServer: cloudflare\r\nCF-Ray: 8a1b-LHR\r\n\r\n';
    expect(parseRawHeaders(raw)).toEqual({ server: 'cloudflare', 'cf-ray': '8a1b-LHR' });
  });
});
