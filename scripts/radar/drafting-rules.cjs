'use strict';
// Loads the radar drafter's rule text from the private file that BOI_RADAR_RULES_PATH names.
// Unset, unreadable, not valid, or missing a part: the job stops before any text is generated.
// No copy of the rule text is kept in this repository, and nothing read here is printed.
const fs = require('fs');

const PARTS = ['format_addendum', 'india_paragraph_spec', 'grounding_rule', 'anti_patterns'];

function loadDraftingRules(env = process.env) {
  const configured = (env.BOI_RADAR_RULES_PATH || '').trim();
  if (!configured) throw new Error('BOI_RADAR_RULES_PATH is not set; the job stops (no public rule text is used)');
  let raw;
  try {
    raw = fs.readFileSync(configured, 'utf8');
  } catch {
    throw new Error('BOI_RADAR_RULES_PATH is set but its file cannot be read; stopped');
  }
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch {
    throw new Error('BOI_RADAR_RULES_PATH file is not valid JSON; stopped');
  }
  for (const key of PARTS) {
    const value = doc[key];
    const empty = typeof value === 'string' ? !value.trim() : !value || !Object.keys(value).length;
    if (empty) throw new Error(`BOI_RADAR_RULES_PATH file is missing ${key}; stopped`);
  }
  return {
    FORMAT_ADDENDUM: doc.format_addendum,
    INDIA_PARAGRAPH_SPEC: doc.india_paragraph_spec,
    GROUNDING_RULE: doc.grounding_rule,
    ANTI_PATTERNS: doc.anti_patterns,
  };
}

module.exports = { loadDraftingRules };
