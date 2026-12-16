/**
 * Social post template (spec: docs/specs/social-content-spec.md, Design standard, Layouts, Words).
 * Pure functions only: they build HTML and check the spec. Rendering is in render-carousel.mjs.
 *
 * Slide size 1080x1350 (portrait). Every slide has the header line, the BOI watermark at the bottom,
 * and the caption line (name, set number, pieces, price, date). The last slide is the price alert.
 * Images are official LEGO images supplied by path; this module never fetches or changes them.
 */

export const WIDTH = 1080;
export const HEIGHT = 1350;
export const LAYOUTS = ['cover', 'hero', 'alert'];

const REQUIRED = ['header', 'set_name', 'set_number', 'pieces', 'price_us', 'date'];

export function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Returns a list of problems. An empty list means the spec can be rendered. */
export function validateSpec(spec) {
  const problems = [];
  if (!spec || typeof spec !== 'object') return ['spec is not an object'];
  for (const key of REQUIRED) {
    if (!spec[key] || String(spec[key]).trim() === '') problems.push(`missing ${key}`);
  }
  if (!Array.isArray(spec.slides) || spec.slides.length === 0) {
    problems.push('no slides');
  } else {
    spec.slides.forEach((slide, i) => {
      if (!LAYOUTS.includes(slide.layout)) problems.push(`slide ${i + 1}: unknown layout ${slide.layout}`);
      if (slide.layout !== 'alert' && !slide.image) problems.push(`slide ${i + 1}: no image path`);
    });
    if (spec.slides[spec.slides.length - 1].layout !== 'alert') problems.push('the last slide must be the alert layout');
  }
  return problems;
}

/** The caption line printed on every slide. */
export function captionLine(spec) {
  return `${spec.set_name} · ${spec.set_number} · ${spec.pieces} pieces · US ${spec.price_us} · ${spec.date}`;
}

const CSS = `
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{width:${WIDTH}px;height:${HEIGHT}px;background:#fff;overflow:hidden}
  body{position:relative;font-family:"Segoe UI",Arial,sans-serif;color:#141414}
  .header{position:absolute;top:56px;left:60px;right:60px;font-size:30px;font-weight:700;letter-spacing:.12em;text-transform:uppercase}
  .tag{position:absolute;top:130px;left:60px;font-size:26px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#b3261e}
  .caption{position:absolute;bottom:92px;left:60px;right:60px;font-size:30px;line-height:1.3}
  .watermark{position:absolute;bottom:40px;right:60px;font-size:22px;opacity:.35;letter-spacing:.04em}
  .box{position:absolute;left:0;top:150px;width:${WIDTH}px;height:${WIDTH}px;object-fit:contain}
  .hero{position:absolute;left:0;top:170px;width:${WIDTH}px;height:1030px;object-fit:cover}
  h1{position:absolute;top:1000px;left:60px;right:60px;font-size:64px;line-height:1.1;font-weight:800;background:rgba(255,255,255,.9);padding:12px 16px}
  .alert-wrap{position:absolute;top:300px;left:90px;right:90px}
  .alert-wrap h2{font-size:84px;line-height:1.05;font-weight:800;margin-bottom:40px}
  .alert-wrap p{font-size:40px;line-height:1.35;margin-bottom:28px}
  .credit{position:absolute;bottom:40px;left:60px;font-size:20px;opacity:.6}
`;

/** One slide as a complete HTML document. `imageSrc` is the URL the browser loads (file:// URL from the renderer). */
export function slideHtml(spec, slide, imageSrc) {
  const parts = [`<div class="header">${esc(spec.header)}</div>`];
  if (slide.layout === 'cover') {
    parts.push(`<div class="tag">First look</div>`);
    parts.push(`<img class="box" src="${esc(imageSrc)}" alt="">`);
    if (slide.headline) parts.push(`<h1>${esc(slide.headline)}</h1>`);
  } else if (slide.layout === 'hero') {
    parts.push(`<img class="hero" src="${esc(imageSrc)}" alt="">`);
  } else if (slide.layout === 'alert') {
    parts.push(`<div class="alert-wrap"><h2>${esc(slide.headline || 'Get an alert when it comes to India')}</h2>` +
      `<p>${esc(slide.line || 'Price alert and save-and-share on bricksofindia.com')}</p>` +
      `<p>India price: ${esc(slide.india_price || 'not listed yet')}</p></div>`);
    parts.push(`<div class="credit">Images: LEGO. Fan account, not affiliated with the LEGO Group.</div>`);
  }
  parts.push(`<div class="caption">${esc(captionLine(spec))}</div>`);
  parts.push(`<div class="watermark">bricksofindia.com</div>`);
  return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${parts.join('')}</body></html>`;
}
