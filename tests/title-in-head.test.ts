// J-N1 (20 Dec 2026): on the no-storage build the page <title> must stay inside the head. Next streams the metadata into the
// body after </head> for any user agent it does not list in htmlLimitedBots; next.config.mjs lists every user agent.
import { describe, it, expect } from 'vitest';

const ROUTES = ['/deals', '/lab', '/calendar', '/themes', '/about'];
const AGENTS = {
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  plain: 'Mozilla/5.0',
};

describe('title placement on the no-storage build (J-N1)', () => {
  it('next.config lists every user agent for blocking metadata, so the title is sent in the head', async () => {
    const cfg = (await import('../next.config.mjs')).default as { htmlLimitedBots?: string };
    expect(typeof cfg.htmlLimitedBots).toBe('string');
    const re = new RegExp(cfg.htmlLimitedBots as string, 'i');
    for (const ua of Object.values(AGENTS)) expect(re.test(ua)).toBe(true);
  });

  // Runs against a running flagged build (NEXT_PUBLIC_BOI_NO_STORAGE=1). Skipped when no URL is given.
  it('in a flagged build, the title is before the closing head tag on every checked route', async () => {
    const base = process.env.BOI_BUILT_URL;
    if (!base) return;
    for (const route of ROUTES) {
      const res = await fetch(new URL(route, base), {
        headers: { 'user-agent': AGENTS.chrome, 'x-forwarded-proto': 'https' },
      });
      const html = await res.text();
      const title = html.indexOf('<title');
      const headClose = html.indexOf('</head>');
      expect(title, `${route}: no <title>`).toBeGreaterThan(-1);
      expect(headClose, `${route}: no </head>`).toBeGreaterThan(-1);
      expect(title, `${route}: <title> is after </head>`).toBeLessThan(headClose);
    }
  });
});
