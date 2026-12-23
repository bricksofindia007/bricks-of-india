import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { loadQualifyThreshold, loadSources, privateMode, TIER_KEYS } = require('../scripts/radar/private-values.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-values-'));
const write = (name: string, text: string) => { const p = path.join(dir, name); fs.writeFileSync(p, text, 'utf8'); return p; };
const fullList: Record<string, unknown[]> = Object.fromEntries(TIER_KEYS.map((k: string) => [k, [{ name: 'x', url: 'https://example.test/a' }]]));

describe('qualify number', () => {
  it('uses the public 4 when no path is set', () => {
    expect(loadQualifyThreshold({})).toBe(4);
  });

  it('reads a whole number from the private file', () => {
    expect(loadQualifyThreshold({ BOI_QUALIFY_THRESHOLD_PATH: write('t1.txt', '5\n') })).toBe(5);
  });

  it('an empty file stops the job', () => {
    expect(() => loadQualifyThreshold({ BOI_QUALIFY_THRESHOLD_PATH: write('t2.txt', '  \n') })).toThrow(/empty; stopped/);
  });

  it('a value that is not a whole number from 1 to 10 stops the job', () => {
    for (const bad of ['4.5', 'four', '0', '11', '-2']) {
      expect(() => loadQualifyThreshold({ BOI_QUALIFY_THRESHOLD_PATH: write(`bad-${bad}.txt`, bad) })).toThrow(/stopped/);
    }
  });

  it('a set path that cannot be read stops the job (no fallback to 4)', () => {
    expect(() => loadQualifyThreshold({ BOI_QUALIFY_THRESHOLD_PATH: path.join(dir, 'missing.txt') })).toThrow(/cannot be read; stopped/);
  });
});

describe('source list', () => {
  it('uses the public file when no path is set', () => {
    const pub = write('public.json', JSON.stringify(fullList));
    expect(loadSources(pub, {}).data).toEqual(fullList);
  });

  it('reads the private file when a path is set', () => {
    const pub = write('public2.json', JSON.stringify(fullList));
    const priv = write('private.json', JSON.stringify(fullList));
    expect(loadSources(pub, { BOI_SOURCES_PATH: priv }).file).toBe(priv);
  });

  it('an empty file stops the job', () => {
    expect(() => loadSources('unused', { BOI_SOURCES_PATH: write('empty-src.json', '') })).toThrow(/empty; stopped/);
  });

  it('a file that is not JSON stops the job', () => {
    expect(() => loadSources('unused', { BOI_SOURCES_PATH: write('nojson.json', '{nope') })).toThrow(/not valid JSON; stopped/);
  });

  it('a private list missing a tier stops the job', () => {
    const missing = { ...fullList, tier_3_community: [] };
    expect(() => loadSources('unused', { BOI_SOURCES_PATH: write('missing-tier.json', JSON.stringify(missing)) })).toThrow(/missing a tier; stopped/);
  });

  it('a set path that cannot be read stops the job', () => {
    expect(() => loadSources('unused', { BOI_SOURCES_PATH: path.join(dir, 'nowhere.json') })).toThrow(/cannot be read; stopped/);
  });
});

describe('private mode', () => {
  it('is off with no private path, and on with either one', () => {
    expect(privateMode({})).toBe(false);
    expect(privateMode({ BOI_SOURCES_PATH: '/x' })).toBe(true);
    expect(privateMode({ BOI_QUALIFY_THRESHOLD_PATH: '/y' })).toBe(true);
  });
});
