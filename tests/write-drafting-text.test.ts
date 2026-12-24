import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const mod = await import('../scripts/build/write-drafting-text.mjs');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'drafting-write-'));

describe('build step writes the private drafting text, and stops when it cannot', () => {
  it('stops when the private path is not set', () => {
    expect(() => mod.writeDraftingText({ BOI_DRAFTING_TEXT_PATH: '' } as unknown as NodeJS.ProcessEnv, path.join(dir(), 't.ts'))).toThrow(/is not set; stopped/);
  });

  it('stops when the private file cannot be read', () => {
    expect(() => mod.writeDraftingText({ BOI_DRAFTING_TEXT_PATH: path.join(dir(), 'missing.ts') } as unknown as NodeJS.ProcessEnv, path.join(dir(), 't.ts'))).toThrow(/cannot be read; stopped/);
  });

  it('stops when the private file is empty, and leaves the target alone', () => {
    const target = path.join(dir(), 't.ts');
    fs.writeFileSync(target, 'STUB', 'utf8');
    const empty = path.join(dir(), 'e.ts');
    fs.writeFileSync(empty, '  \n', 'utf8');
    expect(() => mod.writeDraftingText({ BOI_DRAFTING_TEXT_PATH: empty } as unknown as NodeJS.ProcessEnv, target)).toThrow(/is empty; stopped/);
    expect(fs.readFileSync(target, 'utf8')).toBe('STUB');
  });

  it('copies the private text over the target when it is present', () => {
    const target = path.join(dir(), 't.ts');
    const priv = path.join(dir(), 'p.ts');
    fs.writeFileSync(target, 'STUB', 'utf8');
    fs.writeFileSync(priv, 'export const X = 1;\nexport const Y = 2;\n', 'utf8');
    expect(mod.writeDraftingText({ BOI_DRAFTING_TEXT_PATH: priv } as unknown as NodeJS.ProcessEnv, target)).toBe(3);
    expect(fs.readFileSync(target, 'utf8')).toBe('export const X = 1;\nexport const Y = 2;\n');
  });
});
