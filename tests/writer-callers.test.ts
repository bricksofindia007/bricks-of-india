// Both writers must run the shared checks: the admin button and the daily job. A writer that does not call them fails here.
import { it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const callers = ['src/lib/generate-body.ts', 'scripts/generate-approved-drafts.ts'];

for (const f of callers) {
  it(`${f} calls writerPreflight and writerPostcheck`, () => {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    expect(src).toMatch(/writerPreflight\(/);
    expect(src).toMatch(/writerPostcheck\(/);
  });
}
