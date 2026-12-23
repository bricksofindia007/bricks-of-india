// Pure rules for the weekly catalogue update (scripts/sync-weekly-catalogue.mjs). No network, no database here.
//
// Rules:
// - One row per set number. The entry ending -1 is preferred; otherwise the first entry in the file.
// - New sets of any year are written. Changed sets are written only when the set is from 2026 or later.
// - updated_at is sent only with new or changed rows. Unchanged rows are not sent at all.
// - No price column is ever in a payload. A theme that is not in the file never overwrites a stored theme.
// - Nothing is deleted. Nothing is written for a set outside the rules above.
// - The run stops before any write when the source is too small, or when a run would add or change more than
//   the limit (unless the manual input allows it).

export const RECENT_FROM_YEAR = 2026;
export const TRACKED = ['name', 'theme', 'year', 'pieces', 'image_url', 'rebrickable_id'];
export const ROW_LIMIT = 1500;
export const MIN_SOURCE_RATIO = 0.95;

/** Minimal RFC 4180 CSV parser: quoted fields, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  if (rows.length === 0) return [];
  const header = rows.shift().map((h) => h.trim());
  return rows.map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])));
}

export function baseNumber(setNum) {
  return String(setNum).replace(/-\d+$/, '');
}

/** One file entry per base set number: the -1 entry if there is one, else the first entry seen. */
export function pickEntries(csvRows) {
  const byBase = new Map();
  for (const r of csvRows) {
    const base = baseNumber(r.set_num);
    const isOne = /-1$/.test(r.set_num);
    const current = byBase.get(base);
    if (!current || (isOne && !/-1$/.test(current.set_num))) byBase.set(base, r);
  }
  return byBase;
}

export function themeNames(themeRows) {
  return new Map(themeRows.map((t) => [String(t.id), t.name]));
}

/** Converts one file entry to the database columns. themeKnown says whether the theme id is in the theme file. */
export function toDbRow(csv, themes) {
  const themeId = String(csv.theme_id);
  const known = themes.has(themeId);
  const year = Number(csv.year);
  const pieces = Number(csv.num_parts);
  return {
    set_number: baseNumber(csv.set_num),
    name: csv.name,
    theme: known ? themes.get(themeId) : null,
    themeKnown: known,
    year: Number.isFinite(year) && csv.year !== '' ? year : null,
    pieces: Number.isFinite(pieces) && csv.num_parts !== '' ? pieces : null,
    image_url: csv.img_url || null,
    rebrickable_id: csv.set_num,
  };
}

// Stored and incoming values are compared as text, so year 2020 (number) equals "2020" (text); null equals null.
function sameValue(a, b) {
  const aNull = a === null || a === undefined;
  const bNull = b === null || b === undefined;
  if (aNull || bNull) return aNull && bNull;
  return String(a) === String(b);
}

/** Columns that differ between the incoming row and the stored row. A theme that is not known is not compared. */
export function changedColumns(incoming, stored) {
  return TRACKED.filter((col) => {
    if (col === 'theme' && !incoming.themeKnown) return false;
    return !sameValue(incoming[col], stored[col]);
  });
}

function payloadFor(row, nowIso) {
  const { themeKnown, ...columns } = row;
  if (!themeKnown) delete columns.theme;
  return { ...columns, updated_at: nowIso };
}

/**
 * picked: Map base -> file entry (from pickEntries).
 * storedNumbers: Set of every set_number in the database.
 * storedRecent: Map set_number -> stored row (tracked columns) for sets from RECENT_FROM_YEAR on.
 * Returns the rows to write (new and changed) and the counts. Nothing else.
 */
export function planWeekly({ picked, themes, storedNumbers, storedRecent, nowIso }) {
  const newRows = [];
  const changedRows = [];
  let outOfScope = 0;
  let unchanged = 0;
  for (const [base, csv] of picked) {
    const row = toDbRow(csv, themes);
    if (!storedNumbers.has(base)) {
      newRows.push(payloadFor(row, nowIso));
      continue;
    }
    const stored = storedRecent.get(base);
    const recentInFile = row.year !== null && row.year >= RECENT_FROM_YEAR;
    if (!stored) {
      // Stored with a year before RECENT_FROM_YEAR: outside the rule for changes. Left alone.
      if (recentInFile) outOfScope += 1; else unchanged += 1;
      continue;
    }
    const diff = changedColumns(row, stored);
    if (diff.length === 0) { unchanged += 1; continue; }
    changedRows.push(payloadFor(row, nowIso));
  }
  return {
    newRows,
    changedRows,
    counts: {
      file_sets: picked.size,
      stored_sets: storedNumbers.size,
      new_sets: newRows.length,
      changed_sets: changedRows.length,
      unchanged_sets: unchanged,
      out_of_scope: outOfScope,
    },
  };
}

/** Stops the run before any write when the file is too small compared with our own count. */
export function checkSource({ fileSets, storedCount }) {
  if (!Number.isInteger(fileSets) || fileSets <= 0) return { ok: false, reason: 'the source file has no sets' };
  if (fileSets < MIN_SOURCE_RATIO * storedCount) {
    return { ok: false, reason: `the source has fewer sets than ${MIN_SOURCE_RATIO * 100} percent of our own count` };
  }
  return { ok: true };
}

/** Stops the run when it would add or change more than ROW_LIMIT rows, unless the manual input allows it. */
export function checkLimits({ newCount, changedCount, allowLarge }) {
  if ((newCount > ROW_LIMIT || changedCount > ROW_LIMIT) && !allowLarge) {
    return { ok: false, reason: `a run would add ${newCount} and change ${changedCount} rows; the limit is ${ROW_LIMIT}` };
  }
  return { ok: true };
}

/** The only lines a dry run prints: numbers, no set names, no source names. */
export function countLines(plan, traffic) {
  const c = plan.counts;
  return [
    `file sets: ${c.file_sets}`,
    `stored sets: ${c.stored_sets}`,
    `new sets: ${c.new_sets}`,
    `changed sets (2026 on): ${c.changed_sets}`,
    `unchanged sets: ${c.unchanged_sets}`,
    `out of scope: ${c.out_of_scope}`,
    `bytes downloaded: ${traffic.downloaded}`,
    `bytes read from the database: ${traffic.read}`,
    `bytes that would be written: ${traffic.wouldWrite}`,
  ];
}
