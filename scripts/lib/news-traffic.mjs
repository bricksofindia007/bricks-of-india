// News restart gate (25 Dec 2026). Only the two news jobs (radar, generate-drafts) use it, and only for the
// traffic question ("read"). The reading is the database traffic the owner read on the usage page; the estimate
// adds the API calls made since that reading, at the upper per-call size. Every other job keeps the old gate
// in scripts/lib/quota-guard.mjs. Storage and database-size questions are unchanged.
import { cycleStart } from './capacity-estimate.mjs';
import { mayUpload, mayWriteNonEssential } from './quota-guard.mjs';

export const NEWS_JOBS = Object.freeze(['radar', 'generate-drafts']);
export const READING_PATH = 'config/usage-reading.json';
export const READING_REPO = 'bricksofindia007/boi-ops';
export const READING_MAX_AGE_DAYS = 4;
const DAY_MS = 86400000;

export const usesNewsTraffic = (job) => NEWS_JOBS.includes(job);
/** The cycle a decision belongs to (YYYY-MM-DD, UTC), for one mail per stop per cycle. */
export const cycleKeyFor = (now = new Date()) => cycleStart(now).toISOString().slice(0, 10);

/** The private reading, read with the token the gate already has. Any failure gives null (closed later). Nothing is printed. */
export async function fetchUsageReading({ token, fetchImpl = fetch, repo = READING_REPO } = {}) {
  if (!token) return null;
  try {
    const r = await fetchImpl(`https://api.github.com/repos/${repo}/contents/${READING_PATH}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json' },
    });
    if (!r.ok) return null;
    return JSON.parse(await r.text());
  } catch {
    return null;
  }
}

const closed = (reason, detail) => ({ open: false, reason, detail, usedGb: null, stopGb: null });
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * used = egress_used_gb + (api calls now - api_calls_at_reading) x bytes_per_call_upper / 1e9.
 * Closed: no reading, an incomplete reading, another cycle, a reading older than 4 days, no call count now,
 * a counter lower than at the reading, or used at or above news_stop_gb.
 */
export function newsTrafficDecision({ reading, apiCallsNow, now = new Date() }) {
  if (!reading || typeof reading !== 'object') return closed('reading-missing', 'usage reading missing or unreadable');
  const used0 = num(reading.egress_used_gb);
  const calls0 = num(reading.api_calls_at_reading);
  const bytesPerCall = num(reading.bytes_per_call_upper);
  const stopGb = num(reading.news_stop_gb);
  if ([used0, calls0, bytesPerCall, stopGb].some((x) => x === null) || typeof reading.cycle_start !== 'string' || typeof reading.read_at !== 'string') {
    return closed('reading-incomplete', 'usage reading has a missing number or date');
  }
  const current = cycleStart(now).toISOString().slice(0, 10);
  if (reading.cycle_start !== current) return closed('old-cycle', `reading is for the cycle from ${reading.cycle_start}; the current cycle starts ${current}`);
  const at = Date.parse(reading.read_at);
  if (!Number.isFinite(at)) return closed('reading-incomplete', 'usage reading date is not a date');
  const ageDays = (now.getTime() - at) / DAY_MS;
  if (ageDays < 0) return closed('reading-incomplete', 'usage reading date is in the future');
  if (ageDays > READING_MAX_AGE_DAYS) return closed('reading-old', `usage reading is ${ageDays.toFixed(1)} days old; the limit is ${READING_MAX_AGE_DAYS}`);
  const calls = num(apiCallsNow);
  if (calls === null) return closed('calls-unreadable', 'API call count could not be read');
  if (calls < calls0) return closed('counter-reset', 'API call count is lower than at the reading');
  const usedGb = used0 + ((calls - calls0) * bytesPerCall) / 1e9;
  const detail = `used ${usedGb.toFixed(3)} GB by this estimate; stop at ${stopGb} GB`;
  if (usedGb >= stopGb) return { open: false, reason: 'stop', detail, usedGb, stopGb };
  return { open: true, reason: 'under-stop', detail, usedGb, stopGb };
}

/**
 * Decisions for a news job. "read" is the traffic decision above; "write" is the database-size guard; "upload"
 * (storage) keeps its line and closes these two jobs even when it was not asked for.
 */
export function newsJobDecisions({ needs, usage, news }) {
  const out = [];
  for (const n of needs) {
    if (n === 'read') out.push(['read', { allowed: news.open, level: news.open ? 'ok' : 'stop', reason: news.reason, detail: `news traffic ${news.detail}` }]);
    else if (n === 'upload') out.push(['upload', mayUpload(usage)]);
    else if (n === 'write') out.push(['write', mayWriteNonEssential(usage)]);
  }
  if (!needs.includes('upload')) {
    const storage = mayUpload(usage);
    if (!storage.allowed) out.push(['upload', storage]);
  }
  return out;
}
