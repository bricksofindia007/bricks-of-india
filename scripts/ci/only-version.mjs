// Pure helpers for db-migrate's only_version input (order 0010 item 8). No I/O. Apply exactly one named pending migration;
// every other pending migration stays held, and the parity rule allows exactly that held set to remain unapplied.

/**
 * Chooses the one named migration.
 * - Pending exactly once on this target: apply it; the others stay held.
 * - Already in this target's ledger and in the repo: nothing to apply (alreadyApplied). The job passes.
 * - Neither pending nor applied (or in the repo but not applied): refuse.
 * appliedVersions and repoVersions default to empty, so callers that pass only the pending list get the old rule.
 */
export function selectOnlyVersion({ pendingMigrations, onlyVersion, versionOf, appliedVersions = /** @type {string[]} */ ([]), repoVersions = /** @type {string[]} */ ([]) }) {
  const want = String(onlyVersion ?? '').trim();
  if (!want) return { apply: pendingMigrations, held: [] };
  const named = pendingMigrations.filter((f) => versionOf(f) === want);
  if (named.length === 1) return { apply: named, held: pendingMigrations.filter((f) => versionOf(f) !== want) };
  if (named.length === 0 && appliedVersions.includes(want) && repoVersions.includes(want)) {
    return { apply: [], held: pendingMigrations, alreadyApplied: true };
  }
  return { error: `only_version ${want}: not exactly one pending migration (found ${named.length}); refusing` };
}

/** After an only_version apply: parity passes when the target has no version the repo lacks, and the still-unapplied set is exactly the held set. */
export function onlyVersionParity({ repoVersions, prodVersions, heldVersions }) {
  const prod = new Set(prodVersions);
  const repo = new Set(repoVersions);
  const unapplied = repoVersions.filter((v) => !prod.has(v));
  const prodOnly = prodVersions.filter((v) => !repo.has(v));
  const got = [...unapplied].sort().join(',');
  const want = [...heldVersions].sort().join(',');
  return { ok: prodOnly.length === 0 && got === want, prodOnly, unapplied, held: [...heldVersions] };
}