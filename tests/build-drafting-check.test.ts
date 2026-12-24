import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
// @ts-expect-error plain .mjs module
import { scan, windowsOf, WINDOW } from '../scripts/build/check-drafting-text.mjs';

const PRIVATE = ('Write the opener in the voice of a seasoned collector who never names the shop and never quotes a price. '.repeat(6));
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'drafting-check-'));

describe('drafting text check', () => {
  it('splits the private text into windows of the fixed length, with line endings removed', () => {
    const wins = windowsOf('a'.repeat(WINDOW * 2 + 5) + '\r\n');
    expect(wins.length).toBe(2);
    expect(wins[0].length).toBe(WINDOW);
  });

  it('finds no hits when the browser folder has only unrelated files', () => {
    const d = dir();
    fs.writeFileSync(path.join(d, 'app.js'), 'console.log("hello");');
    expect(scan(PRIVATE, [d]).hits).toBe(0);
  });

  it('finds a hit when a browser file contains a private window', () => {
    const d = dir();
    fs.mkdirSync(path.join(d, 'chunks'));
    fs.writeFileSync(path.join(d, 'chunks', 'x.js'), 'var a="' + PRIVATE.slice(0, WINDOW) + '";');
    expect(scan(PRIVATE, [d]).hits).toBeGreaterThan(0);
  });

  it('stops when the private text is too short to check', () => {
    expect(() => scan('short', [dir()])).toThrow(/too short/);
  });

  it('the command stops when the private path is not set', () => {
    const r = spawnSync(process.execPath, ['scripts/build/check-drafting-text.mjs', dir()], { env: { ...process.env, BOI_DRAFTING_TEXT_PATH: '' }, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/is not set; stopped/);
  });

  it('the command stops when the private file is empty, and prints no text', () => {
    const empty = path.join(dir(), 'empty.txt');
    fs.writeFileSync(empty, '  \n');
    const r = spawnSync(process.execPath, ['scripts/build/check-drafting-text.mjs', dir()], { env: { ...process.env, BOI_DRAFTING_TEXT_PATH: empty }, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/is empty; stopped/);
  });

  it('the command prints counts only when it passes', () => {
    const priv = path.join(dir(), 'priv.txt');
    fs.writeFileSync(priv, PRIVATE);
    const browser = dir();
    fs.writeFileSync(path.join(browser, 'ok.js'), 'nothing here');
    const r = spawnSync(process.execPath, ['scripts/build/check-drafting-text.mjs', browser], { env: { ...process.env, BOI_DRAFTING_TEXT_PATH: priv }, encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/drafting text check: 1 browser files, \d+ windows, 0 hits/);
    expect(r.stdout).not.toContain('Write the opener');
  });
});
