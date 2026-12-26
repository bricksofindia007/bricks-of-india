// Backup grant check. A table created by a migration in a pull request must give backup_reader SELECT and the
// "backup_reader read" policy, unless the table is in the excluded list. Pure: the caller reads the files.
// The excluded list must match EXCLUDED_TABLES in the backup script; that link is not checked here.

export const POLICY_NAME = 'backup_reader read';

// Tables the nightly backup leaves out (security tables). Must match EXCLUDED_TABLES in scripts/backup/backup.sh in the
// private boi-ops repo. The two lists are kept in step by hand; a change to one must change the other.
// C-N66: the three sign-in security tables are excluded as in PR 208 of the private repo. The four account tables are granted
// by 20261219120000_backup_reader_account_tables.sql, so they are no longer excluded here.
export const EXCLUDED_TABLES = [
  'admin_sessions', 'login_attempts', 'ai_model_usage', 'usd_inr_rate',
  'account_sessions', 'sign_in_codes', 'sign_in_sends',
];
/** The migration that gave backup_reader SELECT on every table existing at that time. Tables created after it need their own grant. */
export const BLANKET_GRANT_MIGRATION = '20261003120000_backup_reader_role.sql';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Pure. Lower-case table names created by CREATE TABLE in the given SQL (public schema or unqualified). */
export function createdTables(sql) {
  const names = [];
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/gi;
  let m;
  while ((m = re.exec(sql)) !== null) names.push(m[1].toLowerCase());
  return names;
}

/** Pure. True when the SQL grants SELECT on the table to backup_reader (directly or on all tables in public). */
export function hasGrant(sql, table) {
  const direct = new RegExp(`GRANT\\s+SELECT[^;]*\\bON\\s+(?:TABLE\\s+)?(?:public\\.)?${esc(table)}\\b[^;]*\\bTO\\s+backup_reader`, 'i');
  const all = /GRANT\s+SELECT[^;]*\bON\s+ALL\s+TABLES\s+IN\s+SCHEMA\s+public[^;]*\bTO\s+backup_reader/i;
  return direct.test(sql) || all.test(sql);
}

/** Pure. True when the SQL creates the "backup_reader read" policy on the table. */
export function hasPolicy(sql, table) {
  const re = new RegExp(`CREATE\\s+POLICY\\s+"${esc(POLICY_NAME)}"\\s+ON\\s+(?:public\\.)?${esc(table)}\\b`, 'i');
  return re.test(sql);
}

/**
 * Pure. files: [{ name, sql }] for the migrations this change adds. excluded: table names left out.
 * Returns { ok, problems } where each problem names the table and the missing part.
 */
export function checkMigrations(files, excluded = []) {
  const skip = new Set(excluded.map(t => t.replace(/^public\./, '').toLowerCase()));
  const sqlAll = files.map(f => f.sql).join('\n');
  const problems = [];
  const seen = new Set();
  for (const f of files) {
    for (const table of createdTables(f.sql)) {
      if (seen.has(table) || skip.has(table)) continue;
      seen.add(table);
      if (!hasGrant(sqlAll, table)) problems.push(`${f.name}: table ${table} has no GRANT SELECT to backup_reader`);
      if (!hasPolicy(sqlAll, table)) problems.push(`${f.name}: table ${table} has no "${POLICY_NAME}" policy`);
    }
  }
  return { ok: problems.length === 0, problems };
}

/** Pure. True only for a GRANT SELECT on this table itself (a blanket grant on all tables does not count). */
export function hasDirectGrant(sql, table) {
  const direct = new RegExp(`GRANT\\s+SELECT[^;]*\\bON\\s+(?:TABLE\\s+)?(?:public\\.)?${esc(table)}\\b[^;]*\\bTO\\s+backup_reader`, 'i');
  return direct.test(sql);
}

/**
 * Pure. files: [{ name, sql }] for the whole migration history, in order. Tables created by migrations after the blanket
 * grant must have a direct grant to backup_reader somewhere in the history, or be excluded. Returns [{ table, file }].
 */
export function uncoveredTables(files, excluded = EXCLUDED_TABLES, sinceName = BLANKET_GRANT_MIGRATION) {
  const skip = new Set(excluded.map(t => t.replace(/^public\./, '').toLowerCase()));
  const history = files.map(f => f.sql).join('\n');
  const out = [];
  const seen = new Set();
  for (const f of files) {
    if (!(f.name > sinceName)) continue;
    for (const table of createdTables(f.sql)) {
      if (seen.has(table) || skip.has(table)) continue;
      seen.add(table);
      if (!hasDirectGrant(history, table)) out.push({ table, file: f.name });
    }
  }
  return out;
}
