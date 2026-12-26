// Reads the two radar settings from the private copy. Both paths must be set, and each file must be readable and valid,
// otherwise the job stops. Nothing here prints a value or a source name.
const fs = require('fs');

const TIER_KEYS = ['tier_1_editorial', 'tier_2_official', 'tier_3_community', 'tier_4_youtube', 'tier_5_topic_only'];

function readFileOrStop(p, what) {
  let text;
  try {
    text = fs.readFileSync(p, 'utf8');
  } catch (err) {
    throw new Error(`${what} is not set or its file cannot be read; stopped`);
  }
  if (text.trim() === '') throw new Error(`${what} file is empty; stopped`);
  return text;
}

/** The qualify number: a whole number from 1 to 10 in the private text file. */
function loadQualifyThreshold(env = process.env) {
  const p = (env.BOI_QUALIFY_THRESHOLD_PATH || '').trim();
  if (!p) throw new Error('BOI_QUALIFY_THRESHOLD_PATH is not set; stopped');
  const text = readFileOrStop(p, 'BOI_QUALIFY_THRESHOLD_PATH').trim();
  if (!/^\d+$/.test(text)) throw new Error('BOI_QUALIFY_THRESHOLD_PATH file is not a whole number; stopped');
  const v = Number(text);
  if (v < 1 || v > 10) throw new Error('BOI_QUALIFY_THRESHOLD_PATH value is out of range; stopped');
  return v;
}

/** The source list: the private file, which must hold every tier with at least one source. */
function loadSources(env = process.env) {
  const p = (env.BOI_SOURCES_PATH || '').trim();
  if (!p) throw new Error('BOI_SOURCES_PATH is not set; stopped');
  const text = readFileOrStop(p, 'BOI_SOURCES_PATH');
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error('BOI_SOURCES_PATH file is not valid JSON; stopped');
  }
  for (const key of TIER_KEYS) {
    if (!Array.isArray(data[key]) || data[key].length === 0) {
      throw new Error('BOI_SOURCES_PATH source list is missing a tier; stopped');
    }
  }
  return { data, file: p };
}

/** Always true now: the logs show counts and tier labels only. */
function privateMode() {
  return true;
}

module.exports = { loadQualifyThreshold, loadSources, privateMode, TIER_KEYS };
