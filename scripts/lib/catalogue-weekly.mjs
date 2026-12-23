// Pure rules for the weekly catalogue update (scripts/sync-weekly-catalogue.mjs). No network, no database here.
//
// Rules:
// - One row per set number. For a new set the entry ending -0 is preferred, then -1, then the first entry in the file.
//   For a set we already hold, its own entry is used: the file entry whose number equals the stored catalogue
//   number. Only when that entry is no longer in the file: the -1 entry, else the first entry.
// - A piece count of 0 in the file means not counted yet: it is never sent and is never a difference.
// - A stored piece count above 0 is never replaced. The file fills only an empty or 0 stored count.
// - New sets of any year are written. Changed sets are written only when the set is from 2026 or later.
// - updated_at is sent only with new or changed rows. Unchanged rows are not sent at all.
// - A value that is empty in the file (name, year, piece count, picture address, theme) is never sent, so it can
//   never replace a stored value. A theme that is not in the file is never sent either.
// - Rows that send different columns are never written in the same database call.
// - No price column is ever in a payload. Nothing is deleted. Nothing is written outside the rules above.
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

/** Every file entry per base set number: base -> [entry, ...] in file order. */
export function entriesByBase(csvRows) {
  const byBase = new Map();
  for (const r of csvRows) {
    const base = baseNumber(r.set_num);
    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push(r);
  }
  return byBase;
}

/** The entry for a NEW set: the -0 entry if there is one, else the -1 entry, else the first entry seen. */
export function pickNewEntry(list) {
  return list.find((r) => /-0$/.test(r.set_num)) ?? list.find((r) => /-1$/.test(r.set_num)) ?? list[0];
}

/** One file entry per base set number, for new sets (see pickNewEntry). */
export function pickEntries(csvRows) {
  const picked = new Map();
  for (const [base, list] of entriesByBase(csvRows)) picked.set(base, pickNewEntry(list));
  return picked;
}

/**
 * The file entry for a set we already hold: the one whose number is the stored catalogue number. Only when that
 * entry is no longer in the file: the -1 entry, else the first entry.
 */
export function entryFor(base, storedCatalogueNumber, entries) {
  const list = entries.get(base) ?? [];
  const own = list.find((e) => e.set_num === storedCatalogueNumber);
  return own ?? list.find((r) => /-1$/.test(r.set_num)) ?? list[0];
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
  // 0 means the piece count is not counted yet: it is treated as empty.
  return {
    set_number: baseNumber(csv.set_num),
    name: csv.name,
    theme: known ? themes.get(themeId) : null,
    themeKnown: known,
    year: Number.isFinite(year) && csv.year !== '' ? year : null,
    pieces: Number.isFinite(pieces) && pieces > 0 ? pieces : null,
    image_url: csv.img_url || null,
    rebrickable_id: csv.set_num,
  };
}

// Stored and incoming values are compared as text, so year 2020 (number) equals "2020" (text).
function sameValue(a, b) {
  return String(a) === String(b);
}

function isEmpty(v) {
  return v === null || v === undefined || v === '';
}

/** Columns that differ. An empty or unknown incoming value is not a difference: it is never sent. */
export function changedColumns(incoming, stored) {
  return TRACKED.filter((col) => {
    if (col === 'theme' && !incoming.themeKnown) return false;
    if (isEmpty(incoming[col])) return false;
    return !sameValue(incoming[col], stored[col]);
  });
}

/** The columns to send for one row: only the values that are present, the theme only when it is known. */
export function payloadFor(row, nowIso) {
  /** @type {Record<string, any>} */
  const out = { set_number: row.set_number, rebrickable_id: row.rebrickable_id };
  for (const col of ['name', 'year', 'pieces', 'image_url']) {
    if (!isEmpty(row[col])) out[col] = row[col];
  }
  if (row.themeKnown) out.theme = row.theme;
  out.updated_at = nowIso;
  return out;
}

/**
 * Groups rows into database calls by their column list. Each call holds rows with the same columns only, so a
 * column that one row does not send is never filled in by the library for the others.
 */
export function buildWriteCalls(rows, chunkSize = 500) {
  const groups = new Map();
  for (const r of rows) {
    const columns = Object.keys(r).sort();
    const key = columns.join(',');
    if (!groups.has(key)) groups.set(key, { columns, rows: [] });
    groups.get(key).rows.push(r);
  }
  const calls = [];
  for (const g of groups.values()) {
    for (let i = 0; i < g.rows.length; i += chunkSize) {
      calls.push({ columns: g.columns, rows: g.rows.slice(i, i + chunkSize) });
    }
  }
  return calls;
}

/**
 * picked: Map base -> file entry (from pickEntries).
 * storedNumbers: Set of every set_number in the database.
 * storedRecent: Map set_number -> stored row (tracked columns) for sets from RECENT_FROM_YEAR on.
 * Returns the rows to write (new and changed) and the counts. Nothing else.
 */
export function planWeekly({ picked, entries = new Map([...picked].map(([b, c]) => [b, [c]])), themes, storedNumbers, storedRecent, nowIso }) {
  const newRows = [];
  const changedRows = [];
  const changedDetail = [];
  const newMulti = [];
  const diffByColumn = Object.fromEntries(TRACKED.map((c) => [c, 0]));
  let outOfScope = 0;
  let unchanged = 0;
  for (const [base, csv] of picked) {
    if (!storedNumbers.has(base)) {
      const list = entries.get(base) ?? [];
      if (list.length > 1) {
        newMulti.push({
          set_number: base,
          entries: list.map((e) => ({ rebrickable_id: e.set_num, name: e.name })),
          picked: csv.set_num,
        });
      }
      newRows.push(payloadFor(toDbRow(csv, themes), nowIso));
      continue;
    }
    const stored = storedRecent.get(base);
    const recentInFile = toDbRow(csv, themes).year >= RECENT_FROM_YEAR;
    if (!stored) {
      // Stored with a year before RECENT_FROM_YEAR: outside the rule for changes. Left alone.
      if (recentInFile) outOfScope += 1; else unchanged += 1;
      continue;
    }
    const own = entryFor(base, stored.rebrickable_id, entries);
    const fromFile = toDbRow(own, themes);
    // A stored piece count above 0 is never replaced: the file fills only an empty or 0 count.
    const row = stored.pieces > 0 ? { ...fromFile, pieces: null } : fromFile;
    const diff = changedColumns(row, stored);
    if (diff.length === 0) { unchanged += 1; continue; }
    for (const col of diff) diffByColumn[col] += 1;
    changedRows.push(payloadFor(row, nowIso));
    changedDetail.push({
      set_number: row.set_number,
      columns: Object.fromEntries(diff.map((col) => [col, { old: stored[col] ?? null, new: row[col] ?? null }])),
    });
  }
  return {
    newRows,
    changedRows,
    changedDetail,
    newMulti,
    counts: {
      file_sets: picked.size,
      stored_sets: storedNumbers.size,
      new_sets: newRows.length,
      changed_sets: changedRows.length,
      unchanged_sets: unchanged,
      out_of_scope: outOfScope,
      changed_by_column: diffByColumn,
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
    ...TRACKED.map((col) => `  changed, column ${col}: ${c.changed_by_column[col]}`),
    `unchanged sets: ${c.unchanged_sets}`,
    `out of scope: ${c.out_of_scope}`,
    `bytes downloaded: ${traffic.downloaded}`,
    `bytes read from the database: ${traffic.read}`,
    `bytes that would be written: ${traffic.wouldWrite}`,
  ];
}
