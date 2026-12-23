// Reads the radar's two private values from a file when a path is set: the source list and the qualify number.
// With no path set, the public values are used (the public source list file and the qualify number of 4).
// Fail closed: a path that is set but cannot be read, an empty file, or a value that is not valid stops the job.
// Nothing here prints a value or a source name.
const fs = require('fs');

const TIER_KEYS = ['tier_1_editorial', 'tier_2_official', 'tier_3_community', 'tier_4_youtube', 'tier_5_topic_only'];
const PUBLIC_QUALIFY_THRESHOLD = 4;

function readFileOrStop(p, what) {
  let text;
  try {
    text = fs.readFileSync(p, 'utf8');
  } catch (err) {
    throw new Error(`${what} is set but its file cannot be read; stopped`);
  }
  if (text.trim() === '') throw new Error(`${what} file is empty; stopped`);
  return text;
}

/** The qualify number: a whole number from 1 to 10 in a text file, or the public 4 when no path is set. */
function loadQualifyThreshold(env = process.env) {
  const p = (env.BOI_QUALIFY_THRESHOLD_PATH || '').trim();
  if (!p) return PUBLIC_QUALIFY_THRESHOLD;
  const text = readFileOrStop(p, 'BOI_QUALIFY_THRESHOLD_PATH').trim();
  if (!/^\d+$/.test(text)) throw new Error('BOI_QUALIFY_THRESHOLD_PATH file is not a whole number; stopped');
  const v = Number(text);
  if (v < 1 || v > 10) throw new Error('BOI_QUALIFY_THRESHOLD_PATH value is out of range; stopped');
  return v;
}

/** The source list: the private file when a path is set (it must hold every tier with at least one source), else the public file. */
function loadSources(publicPath, env = process.env) {
  const p = (env.BOI_SOURCES_PATH || '').trim();
  const file = p || publicPath;
  const text = p ? readFileOrStop(p, 'BOI_SOURCES_PATH') : fs.readFileSync(publicPath, 'utf8');
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`${p ? 'BOI_SOURCES_PATH' : 'source list'} is not valid JSON; stopped`);
  }
  if (p) {
    for (const key of TIER_KEYS) {
      if (!Array.isArray(data[key]) || data[key].length === 0) {
        throw new Error('BOI_SOURCES_PATH source list is missing a tier; stopped');
      }
    }
  }
  return { data, file };
}

/** True when a private value is in use: the logs then show counts only, no source name and no title. */
function privateMode(env = process.env) {
  return Boolean((env.BOI_SOURCES_PATH || '').trim() || (env.BOI_QUALIFY_THRESHOLD_PATH || '').trim());
}

module.exports = { loadQualifyThreshold, loadSources, privateMode, PUBLIC_QUALIFY_THRESHOLD, TIER_KEYS };
