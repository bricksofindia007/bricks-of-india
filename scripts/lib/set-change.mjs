// Change detection for the catalogue sync (scripts/sync-rebrickable.js). Pure: no database access here.
//
// updated_at drives the search-engine notify step ("recently changed" sets). The catalogue sync used to stamp every
// row on every run, so a run marked the whole catalogue as changed. Now updated_at is sent only for a new row or a row
// whose tracked content differs from the stored row. Unchanged rows are sent without updated_at, so the database keeps
// the old value.

export const TRACKED_COLUMNS = ['name', 'theme', 'year', 'pieces', 'image_url', 'rebrickable_id'];

const MARK_CHUNK = 500;

/** Splits a list into consecutive chunks of at most `size` items (for .in() filters). */
export function chunkNumbers(items, size = MARK_CHUNK) {
  if (!Number.isInteger(size) || size <= 0) throw new Error('chunk size must be a positive integer');
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Stored values and incoming values are compared as text, so year 2020 (number) equals "2020" (text).
function sameValue(a, b) {
  const aNull = a === null || a === undefined;
  const bNull = b === null || b === undefined;
  if (aNull || bNull) return aNull && bNull;
  return String(a) === String(b);
}

/**
 * rows: the page's rows as built by the sync (each has set_number and may have updated_at).
 * existingByNumber: Map of set_number -> stored row (only the tracked columns are read).
 * Returns the rows to send. A new or changed row keeps updated_at = nowIso. An unchanged row has updated_at removed.
 * A row without a theme key (theme lookup failed) is compared only on the columns it carries.
 */
export function stampChangedRows(rows, existingByNumber, nowIso) {
  return rows.map((row) => {
    const { updated_at, ...content } = row;
    const old = existingByNumber.get(row.set_number);
    const changed =
      !old ||
      Object.keys(content).some((k) => TRACKED_COLUMNS.includes(k) && !sameValue(content[k], old[k]));
    return changed ? { ...content, updated_at: nowIso } : content;
  });
}
