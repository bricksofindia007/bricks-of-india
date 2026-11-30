// Splits a list into consecutive chunks of at most `size` items. Pure; used where one request would otherwise carry
// a list too long for the gateway (a filter with about 20,000 set numbers was refused with HTTP 414 on 30 Nov 2026).

export function chunkList<T>(items: readonly T[], size: number): T[][] {
  if (!Number.isInteger(size) || size < 1) throw new Error(`chunk size must be a positive whole number, got ${size}`);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}