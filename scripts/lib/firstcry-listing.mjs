// Listing-page parser for one price-reading format (pure functions, no network).
// Each product is a div.list_block. Output rows are normalised listings; a row with no explicit
// stock state is dropped by the caller via validateListing.
import { firstCryPublicPrice, validateListing } from './scraper-contract.mjs';

const TILE_SPLIT = /<div tabindex="1" class="list_block/;

/** Split one listing page into tile HTML strings (each starts with the tile's opening tag). */
export function splitFirstCryTiles(pageHtml) {
  return String(pageHtml ?? '').split(TILE_SPLIT).slice(1).map((t) => '<div class="list_block' + t);
}

/**
 * Stock from the tile's own text. Explicit only:
 *   'Out of Stock' -> false
 *   ADD TO CART and no 'Notify Me' -> true
 *   anything else -> null (not explicit, so the listing is dropped)
 * No per-tile attribute is trusted for stock.
 */
export function firstCryStock(tileHtml) {
  const t = String(tileHtml ?? '');
  if (/Out of Stock/i.test(t)) return false;
  if (/Notify Me/i.test(t)) return null;
  if (/ADD TO CART/.test(t)) return true;
  return null;
}

/** One tile -> normalised listing (may be invalid; callers run validateListing). */
export function parseFirstCryTile(tileHtml) {
  const t = String(tileHtml ?? '');
  const link = t.match(/href=['"](?:https?:)?(\/\/[^'"\/]+)(\/[^'"]*\/product-detail)['"]/);
  const pid = (t.match(/data-pid="(\d+)"/) || [])[1] ?? null;
  const name = (t.match(/listingpg-\d+" aria-label="([^"]*)"/) || [])[1] ?? null;
  return {
    pid,
    name,
    url: link ? 'https:' + link[1] + link[2] : null,
    priceInr: firstCryPublicPrice(t),
    inStock: firstCryStock(t),
  };
}

/** Whole page -> { valid: [...], dropped: [{ pid, reasons }] }. */
export function parseFirstCryPage(pageHtml) {
  const valid = [];
  const dropped = [];
  for (const tile of splitFirstCryTiles(pageHtml)) {
    const l = parseFirstCryTile(tile);
    const reasons = validateListing(l);
    if (reasons.length) dropped.push({ pid: l.pid, reasons });
    else valid.push(l);
  }
  return { valid, dropped };
}
