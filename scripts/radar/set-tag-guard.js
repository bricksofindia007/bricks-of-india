'use strict';

// Set-tag guard for the draft step (generate-drafts.js). A title may carry a set tag only when it is the set the
// draft was given: "(Set 75467)" or "Set 75467" with setNumber "75467". A tag with a different number is a fault,
// and so is any tag when no set number was given. Real case (12 Dec 2026): "Bricklink to Relocate to Copenhagen in
// 2027 (Set 2027)" was published with a year as its set tag, because the draft prompt had no set number to use.
//
// Returns the offending tag text, or null when the title is clean.
const SET_TAG_RE = /\(\s*set\s+#?(\d{3,6})\s*\)|\bset\s+#?(\d{3,6})\b|\(\s*(\d{4,6})\s*\)/gi;

function setTagFault(title, setNumber) {
  const want = setNumber ? String(setNumber) : null;
  for (const m of String(title || '').matchAll(SET_TAG_RE)) {
    const found = m[1] || m[2] || m[3];
    if (found !== want) return m[0];
  }
  return null;
}

module.exports = { setTagFault, SET_TAG_RE };
