/**
 * Social slide template (spec: docs/specs/social-content-spec.md, Design standard 1 to 5, D-2026-12-16-06).
 * Pure functions only: they build HTML and check the spec. Rendering is in render-carousel.mjs.
 *
 * Each slide is exported 1080x1350 (portrait) on plain white. The official LEGO image is fitted inside the
 * slide, never cropped (object-fit: contain), with white margins top and bottom for the plain lines. At most
 * one small plain line at the top and one at the bottom, and a small semi-transparent BOI watermark in the
 * bottom-right corner. No panel, box, frame or campaign design. Every other fact goes in the post caption.
 *
 * Images are official LEGO images supplied by file name; this module never fetches or changes them.
 */

export const WIDTH = 1080;
export const HEIGHT = 1350;
/** Longest allowed top or bottom line, in characters. Keeps the line small and plain. */
export const MAX_LINE = 80;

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

/** The photo box: full width, between the top and bottom margins, so nothing is cropped. */
export const PHOTO_TOP = 100;
export const PHOTO_H = HEIGHT - 100 - 150;

const CSS = `
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{width:${WIDTH}px;height:${HEIGHT}px;background:#fff;overflow:hidden}
  body{position:relative;font-family:"Segoe UI",Arial,sans-serif;color:#141414}
  .photo{position:absolute;left:0;top:${PHOTO_TOP}px;width:${WIDTH}px;height:${PHOTO_H}px;object-fit:contain}
  .top{position:absolute;top:36px;left:48px;right:48px;font-size:26px;font-weight:600;color:#141414;white-space:nowrap;overflow:hidden;text-overflow:clip}
  .bottom{position:absolute;bottom:70px;left:48px;right:48px;font-size:24px;font-weight:600;color:#141414;white-space:nowrap;overflow:hidden;text-overflow:clip}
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
