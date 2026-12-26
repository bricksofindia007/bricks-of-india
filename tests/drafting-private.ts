import fs from 'node:fs';

/** True when the private drafting text is in place (the build copies it into the drafting-text module). */
export const PRIVATE_DRAFTING_TEXT = (() => {
  const p = (process.env.BOI_DRAFTING_TEXT_PATH || '').trim();
  if (!p) return false;
  try { return fs.readFileSync(p, 'utf8').trim().length > 0; } catch { return false; }
})();
