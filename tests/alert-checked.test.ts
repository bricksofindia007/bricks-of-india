import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { sendAlertChecked } from '../scripts/lib/alert.mjs';

// The checked sender throws when an alert did not go out, so a cause's state is stored only after a real send.
const ENV = ['GITHUB_ACTIONS', 'FORCE_REAL_ALERTS', 'RESEND_API_KEY', 'BRIEF_EMAIL', 'GITHUB_REF'] as const;
const saved: Record<string, string | undefined> = {};
function env(vals: Partial<Record<(typeof ENV)[number], string>>) {
  for (const k of ENV) { saved[k] ??= process.env[k]; delete process.env[k]; }
  // A run of main, so the main-only rule for alerts does not stop these sends.
  Object.assign(process.env, { GITHUB_REF: 'refs/heads/main' }, vals);
}

afterEach(() => {
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  vi.unstubAllGlobals();
});

describe('sendAlertChecked', () => {
  it('inside GitHub Actions with configuration missing: throws', async () => {
    env({ GITHUB_ACTIONS: 'true' });
    await expect(sendAlertChecked('s', 'b')).rejects.toThrow(/missing/);
  });

  it('a non-OK reply from Resend: throws, with the status', async () => {
    env({ GITHUB_ACTIONS: 'true', RESEND_API_KEY: 'k', BRIEF_EMAIL: 'to@example.test' });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, text: async () => 'down' })));
    await expect(sendAlertChecked('s', 'b')).rejects.toThrow(/Resend failed \(500\)/);
  });

  it('an OK reply: returns true', async () => {
    env({ GITHUB_ACTIONS: 'true', RESEND_API_KEY: 'k', BRIEF_EMAIL: 'to@example.test' });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ id: 'abc' }) })));
    await expect(sendAlertChecked('s', 'b')).resolves.toBe(true);
  });

  it('test mode (outside Actions): sends nothing, returns false, is not a failure', async () => {
    env({});
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    await expect(sendAlertChecked('s', 'b')).resolves.toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('the callers use the checked sender', () => {
  const hc = fs.readFileSync(new URL('../scripts/health-check.mjs', import.meta.url), 'utf8');

  it('every cause email goes through sendAlertChecked', () => {
    // Every onFiring and onCleared in the health check sends through the checked sender (a cause mail, or the cost-guard mail).
    const firing = [...hc.matchAll(/onFiring: \(\) =>/g)].map((m) => hc.slice(m.index, m.index! + 240));
    const cleared = [...hc.matchAll(/onCleared: \(\) =>/g)].map((m) => hc.slice(m.index, m.index! + 200));
    expect(firing.length).toBeGreaterThan(0);
    expect(firing.every((t) => /sendAlertChecked\(/.test(t))).toBe(true);
    expect(cleared.every((t) => /sendAlertChecked\(/.test(t))).toBe(true);
    expect(hc).not.toMatch(/onFiring: \(\) => sendAlert\(/);
  });

  it('the alert_test path exits 1 when the send failed', () => {
    expect(hc).toMatch(/sendAlertChecked\(msg\.subject, msg\.body\)[\s\S]*process\.exit\(1\)/);
  });
});
