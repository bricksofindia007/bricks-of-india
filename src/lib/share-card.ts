// Share card for a collection or a wishlist, and for a tool: the card image and its words. Pure: no browser, no network,
// no storage. A list or tool card shows only the list name, the number of sets and the approved line. It never shows a set name, a
// rupee value, a price, a store or anything the visitor typed. The one exception is a set card, which shows the set's name
// (set-share-card.ts), truncated to two lines. The image is drawn in the visitor's own browser.
// Layout follows the approved card design (23 Dec 2026). Every line of text wraps inside the card (no line is cut off).

import { SHARE_TEXT } from '@/lib/share';

export type ListKind = 'collection' | 'wishlist';
export type CardKind = ListKind | 'tool';
export type CardFormat = 'square' | 'story';

/** The list cards' two lines (owner-approved wording). These two lines are the only words this constant holds. */
export const CARD_LINES: Record<ListKind, string> = {
  collection: 'My LEGO collection. Running out of shelf space, savings, and excuses.',
  wishlist: "My LEGO wishlist. What my bank account doesn't know won't hurt it.",
};

export const CARD_SIZES: Record<CardFormat, { width: number; height: number }> = {
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
};

/** The mascot each card shows (public/mascots). */
export const CARD_MASCOT: Record<CardKind, string> = {
  collection: '/mascots/blue-fig-celebrate.png',
  wishlist: '/mascots/blue-fig-shocked.png',
  tool: '/mascots/blue-fig-pointing.png',
};

/**
 * The part of each mascot picture that is the figure (source rectangle, in the picture's own pixels; measured 23 Dec 2026).
 * The pictures have wide empty edges, so the card draws only this part.
 */
export const CARD_MASCOT_SOURCE: Record<CardKind, { sx: number; sy: number; sw: number; sh: number }> = {
  wishlist: { sx: 1080, sy: 146, sw: 614, sh: 1331 },    // blue-fig-shocked, picture 2752 x 1536
  collection: { sx: 1006, sy: 149, sw: 745, sh: 1326 },  // blue-fig-celebrate, picture 2752 x 1536
  tool: { sx: 371, sy: 374, sw: 1262, sh: 1783 },        // blue-fig-pointing, picture 1792 x 2390
};

/** The wordmark on every card (the site name, as on the approved design). */
export const CARD_WORDMARK = 'BRICKS OF INDIA';

export type CardCopy = {
  kind: CardKind;
  heading: string;   // "My Collection", "My Wishlist", or a tool's public title
  count: string;     // "12 sets" / "1 set"; empty for a tool card (no count pill is drawn)
  line: string;      // the approved share line for the card
  footer: string;    // the public site name only
  mascot: string;    // the mascot's file path (CARD_MASCOT)
  /** Set cards only: a heading that does not fit in two lines is cut to two lines with an ellipsis. List and tool cards: off. */
  truncateHeading?: boolean;
};

const HEADINGS: Record<ListKind, string> = {
  collection: 'My Collection',
  wishlist: 'My Wishlist',
};

/** Pure: the words on the card for a list with `count` sets. The count is clamped to a whole number, zero or more. */
export function cardCopy(kind: ListKind, count: number): CardCopy {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return {
    kind,
    heading: HEADINGS[kind],
    count: n === 1 ? '1 set' : `${n} sets`,
    line: CARD_LINES[kind],
    footer: 'bricksofindia.com',
    mascot: CARD_MASCOT[kind],
  };
}

/** Pure: the words on a share-target card (a Lab tool or Minifig HQ): its public title, the approved line, and no count. */
export function toolCardCopy(title: string): CardCopy {
  return {
    kind: 'tool',
    heading: title,
    count: '',
    line: SHARE_TEXT.previewCaption,
    footer: 'bricksofindia.com',
    mascot: CARD_MASCOT.tool,
  };
}

/** Pure: a file name for the saved card. Names the list or the tool only, never the visitor. */
export function cardFileName(kind: CardKind, format: CardFormat): string {
  const stem = kind === 'collection' ? 'my-collection' : kind === 'wishlist' ? 'my-wishlist' : 'bricks-of-india';
  return `${stem}-${format}.png`;
}

/** The drawing surface the card needs. Lets the drawing be tested without a browser (a real 2D context satisfies it). */
export type CardCanvas = {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  fill(): void;
  drawImage(img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, x: number, y: number, w: number, h: number): void;
};

/** A set picture that loaded. Whole pictures are drawn contained on white tiles. */
export type CardImage = CanvasImageSource & { naturalWidth: number; naturalHeight: number };

/** What the browser could load before drawing. Each part is null when it did not load: the card is drawn without it. */
export type CardAssets = {
  /** Up to four set pictures that loaded, in the order the list holds them. Empty when none loaded: the card then keeps the mascot. */
  setImages?: CardImage[];
  /** The Fredoka family name for the canvas font, or null (the card then uses the system sans-serif). */
  family: string | null;
  /** The mascot image, or null (the card is then drawn without a mascot). */
  mascot: CanvasImageSource | null;
  /** Not used for the drawing any more (the source rectangle is fixed per mascot); kept for callers. */
  mascotSize?: { width: number; height: number } | null;
};

const PANEL_SIDE = 80;      // the white panel's margin from each card edge
const PANEL_PAD = 56;       // inside the panel
const PANEL_RADIUS = 48;
const STRIP = 24;           // the saffron, white and green strips at top and bottom
const BLUE = '#006CB7';
const SAFFRON = '#FFC72C';
const INK = '#1a2332';
const RED = '#E3000B';
const STRIP_COLOURS = ['#FF9933', '#FFFFFF', '#138808'];

export type Box = { x: number; y: number; w: number; h: number };

/**
 * Pure: where up to four picture tiles go inside an area. Each tile is a square. The layout is the one with the largest
 * tiles: one row, or a grid with 2 or more columns, whichever fits the area better. Tiles are centred in the area.
 */
export function pictureTiles(n: number, area: Box, gap = 24): Box[] {
  if (n <= 0) return [];
  const count = Math.min(n, 4);
  let best: { cols: number; cell: number } | null = null;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cell = Math.min((area.w - gap * (cols - 1)) / cols, (area.h - gap * (rows - 1)) / rows);
    if (!best || cell > best.cell) best = { cols, cell };
  }
  const { cols, cell } = best!;
  const rows = Math.ceil(count / cols);
  const gridW = cell * cols + gap * (cols - 1);
  const gridH = cell * rows + gap * (rows - 1);
  const x0 = area.x + (area.w - gridW) / 2;
  const y0 = area.y + (area.h - gridH) / 2;
  return Array.from({ length: count }, (_, i) => ({
    x: x0 + (i % cols) * (cell + gap),
    y: y0 + Math.floor(i / cols) * (cell + gap),
    w: cell,
    h: cell,
  }));
}

/** Pure: the font string for the canvas. Falls back to the system sans-serif. */
export function fontString(weight: number, size: number, family: string | null): string {
  return `${weight} ${size}px ${family ? `${family}, sans-serif` : 'sans-serif'}`;
}

function greedyWrap(ctx: Pick<CardCanvas, 'measureText'>, words: string[], maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Pure: break `text` into lines no wider than `maxWidth` (word wrap). A single word wider than the line is kept whole.
 * When the last line would hold one word alone, the wrap is tried again at a slightly narrower width, so the lines come out
 * even (23 Dec 2026). If no narrower width gives a last line of two words or more, the first wrap is kept.
 */
export function wrapLines(ctx: Pick<CardCanvas, 'measureText'>, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const first = greedyWrap(ctx, words, maxWidth);
  const lastHasOneWord = (lines: string[]) => lines.length > 1 && !lines[lines.length - 1].includes(' ');
  if (!lastHasOneWord(first)) return first;
  for (const factor of [0.95, 0.9, 0.85, 0.8, 0.75]) {
    const tried = greedyWrap(ctx, words, maxWidth * factor);
    if (!lastHasOneWord(tried)) return tried;
  }
  return first;
}

/** Pure: the largest heading size (from the first in `sizes`, down) that wraps a title into two lines or fewer. */
export function headingSize(ctx: Pick<CardCanvas, 'measureText' | 'font'>, title: string, maxWidth: number, family: string | null, sizes: number[] = [96, 80, 64], truncate = false): { size: number; lines: string[] } {
  let best: { size: number; lines: string[] } | null = null;
  for (const size of sizes) {
    ctx.font = fontString(700, size, family);
    const lines = wrapLines(ctx, title, maxWidth);
    best = { size, lines };
    if (lines.length <= 2) break;
  }
  const out = best as { size: number; lines: string[] };
  if (!truncate || (out.lines.length <= 2 && out.lines.every((l) => ctx.measureText(l).width <= maxWidth))) return out;
  // Two lines at most. A line that is too wide is cut back with an ellipsis; when the name runs past the second line, that
  // line is cut with an ellipsis too (a single long word is cut on its only line).
  const fitLine = (text: string, more: boolean): string => {
    if (!more && ctx.measureText(text).width <= maxWidth) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(t.trimEnd() + '…').width > maxWidth) t = t.slice(0, -1);
    return t.trimEnd() + '…';
  };
  const lines = out.lines.slice(0, 2).map((l, i, arr) => fitLine(l, out.lines.length > 2 && i === arr.length - 1));
  return { size: out.size, lines };
}

function roundRectPath(ctx: CardCanvas, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/** Draws the card. Layout only: the words come from cardCopy() / toolCardCopy() and the wordmark constant. */
export function drawShareCard(ctx: CardCanvas, format: CardFormat, copy: CardCopy, assets: CardAssets = { family: null, mascot: null }): void {
  const { width: W, height: H } = CARD_SIZES[format];
  const family = assets.family;
  const panelX = PANEL_SIDE;
  const panelW = W - PANEL_SIDE * 2;
  const textW = panelW - PANEL_PAD * 2;

  // Background, faint dots, and the strips.
  ctx.fillStyle = BLUE;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  for (let y = 40; y < H; y += 60) for (let x = 40; x < W; x += 60) {
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
  }
  for (const y of [0, H - STRIP]) {
    for (let x = 0, i = 0; x < W; x += 120, i++) {
      ctx.fillStyle = STRIP_COLOURS[i % STRIP_COLOURS.length];
      ctx.fillRect(x, y, 120, STRIP);
    }
  }

  // Wordmark, with its edge.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = fontString(700, 64, family);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = INK;
  ctx.strokeText(CARD_WORDMARK, W / 2, 130);
  ctx.fillStyle = SAFFRON;
  ctx.fillText(CARD_WORDMARK, W / 2, 130);

  // Heading, count pill and line, measured first so the panel fits them. The square card with pictures uses a smaller type
  // and less space, so the picture tiles get room (the words are the same). Other cards keep their layout.
  const compact = format === 'square' && (assets.setImages?.length ?? 0) > 0;
  const vPad = compact ? 40 : PANEL_PAD;
  const pillGap = compact ? 20 : 28;
  const pillH = compact ? 68 : 84;
  const lineGap = compact ? 24 : 36;
  const bodyFont = compact ? 40 : 52;
  const lineLineH = compact ? 50 : 64;
  const heading = headingSize(ctx, copy.heading, textW, family, compact ? [72, 64, 56] : [96, 80, 64], copy.truncateHeading === true);
  const headingLineH = heading.size * 1.1;
  ctx.font = fontString(600, bodyFont, family);
  const lineLines = wrapLines(ctx, copy.line, textW);
  const pillText = copy.count;
  let pillW = 0;
  if (pillText) {
    ctx.font = fontString(600, bodyFont, family);
    pillW = ctx.measureText(pillText).width + 90;
  }
  const headingH = heading.lines.length * headingLineH;
  const panelH = vPad + headingH + (pillText ? pillGap + pillH : 0) + lineGap + lineLines.length * lineLineH + vPad;
  const panelY = 200;

  // White panel.
  ctx.fillStyle = '#ffffff';
  roundRectPath(ctx, panelX, panelY, panelW, panelH, PANEL_RADIUS);
  ctx.fill();

  let y = panelY + vPad;
  ctx.fillStyle = INK;
  ctx.font = fontString(700, heading.size, family);
  for (const l of heading.lines) {
    ctx.fillText(l, W / 2, y + headingLineH / 2);
    y += headingLineH;
  }
  if (pillText) {
    y += pillGap;
    ctx.fillStyle = RED;
    roundRectPath(ctx, W / 2 - pillW / 2, y, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = fontString(600, bodyFont, family);
    ctx.fillText(pillText, W / 2, y + pillH / 2);
    y += pillH;
  }
  y += lineGap;
  ctx.fillStyle = INK;
  ctx.font = fontString(600, bodyFont, family);
  for (const l of lineLines) {
    ctx.fillText(l, W / 2, y + lineLineH / 2);
    y += lineLineH;
  }

  // Mascot, in the space between the panel and the footer. Drawn only when it loaded and there is room.
  const footerY = H - 96;
  const top = panelY + panelH + 40;
  const bottom = footerY - 50;
  const avail = bottom - top;
  const pictures = assets.setImages ?? [];
  if (pictures.length > 0 && avail >= 120) {
    const area: Box = { x: panelX, y: top, w: panelW, h: avail };
    const tiles = pictureTiles(pictures.length, area);
    const pad = 14;
    pictures.slice(0, tiles.length).forEach((img, i) => {
      const t = tiles[i];
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, t.x, t.y, t.w, t.h, 24);
      ctx.fill();
      const iw = img.naturalWidth, ih = img.naturalHeight;
      if (!(iw > 0 && ih > 0)) return;
      const k = Math.min((t.w - pad * 2) / iw, (t.h - pad * 2) / ih);
      const dw = iw * k, dh = ih * k;
      ctx.drawImage(img, 0, 0, iw, ih, t.x + (t.w - dw) / 2, t.y + (t.h - dh) / 2, dw, dh);
    });
  } else if (assets.mascot && avail >= 120) {
    const src = CARD_MASCOT_SOURCE[copy.kind];
    const ratio = src.sw / src.sh;
    // The story card has room for a tall figure; the square card keeps it smaller. Width never exceeds the panel.
    let h = format === 'story' ? avail : Math.min(avail, 620);
    if (h * ratio > panelW) h = panelW / ratio;
    const w = h * ratio;
    ctx.drawImage(assets.mascot, src.sx, src.sy, src.sw, src.sh, (W - w) / 2, top, w, h);
  }

  // Footer: the public site name only.
  ctx.fillStyle = SAFFRON;
  ctx.font = fontString(700, 48, family);
  ctx.fillText(copy.footer, W / 2, footerY);
}
