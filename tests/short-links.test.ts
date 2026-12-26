import { describe, it, expect, vi } from 'vitest';
import { parseShortNumber, resolveShortLink, shortLinkTags, type ShortLinkDeps } from '../src/lib/short-links';
import { canonicalSetSlug } from '../src/lib/set-identity';

// A visit to a short link reads the video's set and sends the visitor on with four UTM tags. It makes no write.
// Switched off, it sends every visitor home, tagged, with no read.

const SET = { set_number: '10305', name: "Lion Knights' Castle" };
const tagsOf = (location: string) => new URL(location, 'https://bricksofindia.com').searchParams;

function deps(known: Record<string, { set_number: string; name: string }> = { '88': SET }) {
  return { findSet: vi.fn(async (_kind: string, n: number) => known[String(n)] ?? null) } as unknown as ShortLinkDeps & { findSet: ReturnType<typeof vi.fn> };
}

describe('parseShortNumber', () => {
  it('accepts positive whole numbers up to nine digits', () => {
    expect(parseShortNumber('88')).toBe(88);
    expect(parseShortNumber('999999999')).toBe(999999999);
  });
  it('rejects zero, signs, decimals, letters, empty and over-long input', () => {
    for (const bad of ['0', '-1', '1.5', '1e3', 'abc', '', '1234567890']) expect(parseShortNumber(bad)).toBeNull();
  });
});

describe('shortLinkTags', () => {
  it('carries the four tags, with the number as content when it is a link', () => {
    const t = shortLinkTags('v', 88);
    expect(t.get('utm_source')).toBe('instagram_or_youtube_caption');
    expect(t.get('utm_medium')).toBe('social');
    expect(t.get('utm_campaign')).toBe('vidp4');
    expect(t.get('utm_content')).toBe('88');
  });
  it('leaves the content tag out when the number is not a link', () => {
    expect(shortLinkTags('q', null).has('utm_content')).toBe(false);
  });
});

describe('switched on', () => {
  it('a known number goes to its set page with the four tags, and reads only', async () => {
    const d = deps();
    const r = await resolveShortLink('v', '88', d, true);
    expect(r.location.startsWith(`/sets/${canonicalSetSlug(SET.set_number, SET.name)}?`)).toBe(true);
    expect(tagsOf(r.location).get('utm_content')).toBe('88');
    expect(d.findSet).toHaveBeenCalledTimes(1);
  });
  it('an unknown number goes home, tagged', async () => {
    const r = await resolveShortLink('v', '99999', deps(), true);
    expect(r.location.startsWith('/?')).toBe(true);
    expect(tagsOf(r.location).get('utm_content')).toBe('99999');
  });
  it('a value that is not a number goes home without the content tag, and does not read', async () => {
    const d = deps();
    const r = await resolveShortLink('q', 'abc', d, true);
    expect(tagsOf(r.location).has('utm_content')).toBe(false);
    expect(d.findSet).not.toHaveBeenCalled();
  });
});

describe('switched off', () => {
  it('every number goes home, tagged, and nothing is read', async () => {
    const d = deps();
    const r = await resolveShortLink('v', '88', d, false);
    expect(r.location.startsWith('/?')).toBe(true);
    expect(tagsOf(r.location).get('utm_content')).toBe('88');
    expect(d.findSet).not.toHaveBeenCalled();
  });
});
