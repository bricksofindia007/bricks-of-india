// The shop's name as visitors know it, for mail to the owner. The shared file config/store-display-names.json
// is the one list; the store id is an internal key and is not shown.
import fs from 'node:fs';

const NAMES = JSON.parse(fs.readFileSync(new URL('../../config/store-display-names.json', import.meta.url), 'utf8'));

export function visitorStoreName(storeId, fallback) {
  const name = Object.prototype.hasOwnProperty.call(NAMES, storeId) && !String(storeId).startsWith('_') ? NAMES[storeId] : null;
  return name ?? fallback ?? 'a store';
}
