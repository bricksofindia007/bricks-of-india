/**
 * Social slide template (spec: docs/specs/social-content-spec.md, Design standard 1 to 5, D-2026-12-16-06).
 * Pure functions only: they build HTML and check the spec. Rendering is in render-carousel.mjs.
 *
 * Each slide is the official LEGO image at full screen, exported 1080x1350 (portrait), with the BOI
 * watermark small and semi-transparent at the bottom. At most one small plain line at the top and one at
 * the bottom. No panel, box, background or campaign design. Every other fact goes in the post caption.
 *
 * Images are official LEGO images supplied by file name; this module never fetches or changes them.
 */

export const WIDTH = 1080;
export const HEIGHT = 1350;
/** Longest allowed top or bottom line, in characters. Keeps the line small and plain. */
export const MAX_LINE = 60;

/** Returns a list of problems. An empty list means the spec can be rendered. */
export function validateSpec(spec) {
  const problems = [];
  if (!spec || typeof spec !== 'object') return ['spec is not an object'];
  if (!Array.isArray(spec.slides) || spec.slides.length === 0) {
    problems.push('no slides');
    return problems;
  }
  if (spec.slides.length > 10) problems.push(`too many slides: ${spec.slides.length} (Instagram allows 10)`);
  spec.slides.forEach((slide, i) => {
    if (!slide || typeof slide !== 'object') { problems.push(`slide ${i + 1}: not an object`); return; }
    if (!slide.image || String(slide.image).trim() === '') problems.push(`slide ${i + 1}: no image file`);
    for (const key of ['top', 'bottom']) {
      if (slide[key] != null && String(slide[key]).length > MAX_LINE) {
        problems.push(`slide ${i + 1}: ${key} line longer than ${MAX_LINE} characters`);
      }
    }
  });
  return problems;
}

export function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const CSS = `
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{width:${WIDTH}px;height:${HEIGHT}px;background:#fff;overflow:hidden}
  body{position:relative;font-family:"Segoe UI",Arial,sans-serif;color:#141414}
  .photo{position:absolute;left:0;top:0;width:${WIDTH}px;height:${HEIGHT}px;object-fit:cover}
  .top{position:absolute;top:36px;left:48px;right:48px;font-size:26px;font-weight:600;color:#141414;text-shadow:0 0 8px #fff}
  .bottom{position:absolute;bottom:70px;left:48px;right:48px;font-size:26px;font-weight:600;color:#141414;text-shadow:0 0 8px #fff}
  .watermark{position:absolute;bottom:28px;right:48px;font-size:20px;opacity:.35;letter-spacing:.04em;color:#141414}
`;

/** One slide as a complete HTML document. `imageSrc` is the URL the browser loads (file:// URL from the renderer). */
export function slideHtml(spec, slide, imageSrc) {
  const parts = [`<img class="photo" src="${esc(imageSrc)}" alt="">`];
  if (slide.top) parts.push(`<div class="top">${esc(slide.top)}</div>`);
  if (slide.bottom) parts.push(`<div class="bottom">${esc(slide.bottom)}</div>`);
  parts.push(`<div class="watermark">bricksofindia.com</div>`);
  return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${parts.join('')}</body></html>`;
}
