/**
 * Renders a carousel spec to PNG slides at 1080x1350 with Playwright (Chromium).
 *
 * OFF BY DEFAULT. Nothing renders unless the environment variable SOCIAL_TEMPLATE_ENABLED is exactly "1".
 * Not wired to any workflow yet: the pipeline step (spec Process step 4) comes after Chat's review.
 *
 * Usage (only with the flag set):
 *   SOCIAL_TEMPLATE_ENABLED=1 node scripts/social/render-carousel.mjs <spec.json> <images-dir> <out-dir>
 * Image paths in the spec are file names inside <images-dir>.
 */

import { readFileSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WIDTH, HEIGHT, validateSpec, slideHtml } from './carousel-template.mjs';

/** @param {Record<string, string | undefined>} [env] */
export function templateEnabled(env = process.env) {
  return env.SOCIAL_TEMPLATE_ENABLED === '1';
}

/**
 * Renders every slide. Returns { skipped: true } when the flag is off (no browser is started, no file written).
 * Returns { skipped: false, files: [...] } with the PNG paths otherwise.
 */
/**
 * @param {{ spec: any, imagesDir: string, outDir: string, env?: Record<string, string | undefined> }} args
 */
export async function renderCarousel({ spec, imagesDir, outDir, env = process.env }) {
  if (!templateEnabled(env)) return { skipped: true, reason: 'SOCIAL_TEMPLATE_ENABLED is not 1' };

  const problems = validateSpec(spec);
  if (problems.length) throw new Error(`spec invalid: ${problems.join('; ')}`);

  const { chromium } = await import('playwright');
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const files = [];
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    for (let i = 0; i < spec.slides.length; i++) {
      const slide = spec.slides[i];
      let imageSrc = '';
      if (slide.layout !== 'alert') {
        const imagePath = resolve(join(imagesDir, slide.image));
        if (!existsSync(imagePath)) throw new Error(`image not found: ${imagePath}`);
        imageSrc = pathToFileURL(imagePath).href;
      }
      const htmlPath = join(outDir, `.slide-${i + 1}.html`);
      writeFileSync(htmlPath, slideHtml(spec, slide, imageSrc));
      await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
      const pngPath = join(outDir, `slide-${i + 1}.png`);
      await page.screenshot({ path: pngPath, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });
      rmSync(htmlPath);
      files.push(pngPath);
    }
  } finally {
    await browser.close();
  }
  return { skipped: false, files };
}

// CLI entry: only runs when this file is the entry point.
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [specPath, imagesDir, outDir] = process.argv.slice(2);
  if (!specPath || !imagesDir || !outDir) {
    console.error('usage: render-carousel.mjs <spec.json> <images-dir> <out-dir>');
    process.exit(2);
  }
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  const result = await renderCarousel({ spec, imagesDir, outDir });
  if (result.skipped) {
    console.log(`switched off: ${result.reason}. Set SOCIAL_TEMPLATE_ENABLED=1 to render.`);
  } else {
    for (const f of result.files) console.log(f);
  }
}
