import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { parseShortNumber, resolveShortLink, shortLinkTags, istDay, type ShortLinkDeps } from '../src/lib/short-links';
import { canonicalSetSlug } from '../src/lib/set-identity';

// B4, acceptance test 3 (design section 11): /v/88 on the live site redirects to the set page with all four UTM tags;
// /v/99999 goes home, tagged; the hit counter goes up by 1; the stored row holds no personal data.

const SET = { set_number: '10305', name: "Lion Knights' Castle" };
const NOW = new Date('2026-11-29T10:00:00Z');

function fakeDeps(known: Record<string, { set_number: string; name: string }> = { '88': SET }) {
  const counts: Record<string, number> = {};
  const deps = {
    findSet: vi.fn(async (_kind: string, n: number) => known[String(n)] ?? null),
    recordHit: vi.fn(async (code: string, _day: string) => { counts[code] = (counts[code] ?? 0) + 1; }),
    warn: vi.fn(),
  };
  return { deps: deps as unknown as ShortLinkDeps & typeof deps, counts };
}

const tagsOf = (location: string) => new URL(location, 'https://bricksofindia.com').searchParams;

describe('parseShortNumber', () => {
  it('accepts positive whole numbers up to nine digits', () => {
    expect(parseShortNumber('88')).toBe(88);
    expect(parseShortNumber('99999')).toBe(99999);
  });
  it('rejects zero, signs, decimals, letters, empty and over-long input', () => {
    for (const bad of ['0', '-1', '1.5', '1e3', 'abc', '', '1234567890']) {
      expect(parseShortNumber(bad), bad).toBeNull();
    }
  });
});

describe('acceptance test 3: /v/88 redirects to the set with four tags, and is counted', () => {
  it('redirects to the set page', async () => {
    const { deps } = fakeDeps();
    const r = await resolveShortLink('v', '88', deps, NOW);
    expect(r.location.startsWith(`/sets/${canonicalSetSlug(SET.set_number, SET.name)}?`)).toBe(true);
    expect(r.location.startsWith('/sets/10305-')).toBe(true);
    expect(r.hit).toBe(true);
  });

  it('carries exactly the four UTM tags, with the VID-P4 campaign', async () => {
    const { deps } = fakeDeps();
    const r = await resolveShortLink('v', '88', deps, NOW);
    const p = tagsOf(r.location);
    expect(p.get('utm_source')).toBe('instagram_or_youtube_caption');
    expect(p.get('utm_medium')).toBe('social');
    expect(p.get('utm_campaign')).toBe('vidp4');
    expect(p.get('utm_content')).toBe('88');
    expect([...p.keys()].sort()).toEqual(['utm_campaign', 'utm_content', 'utm_medium', 'utm_source']);
  });

  it('the hit counter goes up by 1, keyed by code and day', async () => {
    const { deps, counts } = fakeDeps();
    await resolveShortLink('v', '88', deps, NOW);
    expect(counts).toEqual({ 'v/88': 1 });
    expect(deps.recordHit).toHaveBeenCalledWith('v/88', '2026-11-29');
  });

  it('the counter is given only a code and a day (no visitor data)', async () => {
    const { deps } = fakeDeps();
    await resolveShortLink('v', '88', deps, NOW);
    const args = deps.recordHit.mock.calls[0];
    expect(args).toHaveLength(2);
    expect(args.every((a) => typeof a === 'string')).toBe(true);
  });

  it('/v/99999 goes home, tagged, and is not counted', async () => {
    const { deps, counts } = fakeDeps();
    const r = await resolveShortLink('v', '99999', deps, NOW);
    expect(r.location.startsWith('/?')).toBe(true);
    const p = tagsOf(r.location);
    expect(p.get('utm_source')).toBe('instagram_or_youtube_caption');
    expect(p.get('utm_medium')).toBe('social');
    expect(p.get('utm_campaign')).toBe('vidp4');
    expect(p.get('utm_content')).toBe('99999');
    expect(r.hit).toBe(false);
    expect(counts).toEqual({});
  });
});

describe('the other routes and edge cases', () => {
  it('/q/ uses the Quiet Panic campaign and its own code', async () => {
    const { deps, counts } = fakeDeps({ '12': SET });
    const r = await resolveShortLink('q', '12', deps, NOW);
    expect(tagsOf(r.location).get('utm_campaign')).toBe('qp');
    expect(counts).toEqual({ 'q/12': 1 });
  });

  it('a non-number goes home, tagged, and does not query the database', async () => {
    const { deps } = fakeDeps();
    const r = await resolveShortLink('v', 'abc', deps, NOW);
    expect(r.location.startsWith('/?utm_source=')).toBe(true);
    expect(tagsOf(r.location).has('utm_content')).toBe(false);
    expect(deps.findSet).not.toHaveBeenCalled();
  });

  it('a failed counter does not stop the redirect; the hit is reported as not counted', async () => {
    const { deps } = fakeDeps();
    deps.recordHit.mockRejectedValueOnce(new Error('db down'));
    const r = await resolveShortLink('v', '88', deps, NOW);
    expect(r.location.startsWith('/sets/10305-')).toBe(true);
    expect(r.hit).toBe(false);
    expect(deps.warn).toHaveBeenCalledWith(expect.stringContaining('v/88'));
  });

  it('the day is the Indian calendar day (a late UTC evening is the next IST day)', () => {
    expect(istDay(new Date('2026-11-29T20:00:00Z'))).toBe('2026-11-30');
    expect(istDay(new Date('2026-11-29T10:00:00Z'))).toBe('2026-11-29');
  });

  it('the four tags are built the same way for home and set links', () => {
    expect(shortLinkTags('q', 7).get('utm_content')).toBe('7');
    expect(shortLinkTags('q', null).has('utm_content')).toBe(false);
  });
});
