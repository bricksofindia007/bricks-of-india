import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

// The daily rule's workflow: no artifact (the backup holds draft text), and scheduled runs apply only on the repo variable.
const wf = fs.readFileSync(new URL('../.github/workflows/topic-queue-rule.yml', import.meta.url), 'utf8');

describe('topic-queue-rule workflow', () => {
  it('uploads no artifact', () => {
    expect(wf).not.toMatch(/upload-artifact/);
  });

  it('scheduled runs read the repo variable TOPIC_QUEUE_APPLY, not the dispatch input', () => {
    expect(wf).toMatch(/APPLY_VARIABLE: \$\{\{ vars\.TOPIC_QUEUE_APPLY \}\}/);
    expect(wf).toMatch(/if \[ "\$EVENT_NAME" = "schedule" \]; then\s+APPLY="\$APPLY_VARIABLE"/);
  });

  it('a manual run applies only when the apply input is true', () => {
    expect(wf).toMatch(/else\s+APPLY="\$APPLY_INPUT"/);
  });
});
