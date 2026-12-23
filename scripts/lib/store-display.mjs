// The shop's name as visitors know it, for mail to the owner. The store id is an internal key and is not shown.
const VISITOR_STORE_NAME = { mybrickhouse: 'LEGO.in', toycra: 'Toycra' };

export function visitorStoreName(storeId, fallback) {
  return VISITOR_STORE_NAME[storeId] ?? fallback ?? 'a store';
}
