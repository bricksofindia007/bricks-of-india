import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

// Data fix 143 (drop public backup tables) is retired (tracker C-N57). It is never applied, so its file is removed.
describe('retired data fix 143', () => {
  it('is not in the data-fixes list', () => {
    const names = fs.readdirSync(new URL('../supabase/data-fixes/', import.meta.url)).filter((n) => n.endsWith('.sql'));
    expect(names.filter((n) => /^143-/.test(n))).toEqual([]);
  });
});
