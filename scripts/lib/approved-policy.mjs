// The robots.txt and agents.md hashes the owner approved for one store, from store-baselines.json.
// The dry-run report compares against these, not against the older values stored on the store row.
export function approvedPolicy(baselines, storeId) {
  const list = baselines?.[storeId]?.policy ?? [];
  const hashFor = (suffix) => list.find((p) => typeof p?.url === 'string' && p.url.endsWith(suffix))?.sha256 ?? null;
  return { robots_sha256: hashFor('/robots.txt'), agents_sha256: hashFor('/agents.md') };
}
