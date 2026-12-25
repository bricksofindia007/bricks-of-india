// Outcome of a live check in the catalogue audit (search audit, release 5). Pure: no network, no secrets.
//
// A 403 from the runner is a warning, not a pass and not a silent failure: the check is named, the Cloudflare
// headers the response carried are printed so the next run can name the rule, and one alert goes out per run.
// Every other failure still fails the job.

/** pass for 200, blocked for 403 (the runner was refused, not the site), unreachable for no response, else fail. */
export function classifyCheck(status) {
  if (status === 200 || status === '200') return 'pass';
  if (status === 403 || status === '403') return 'blocked';
  if (status === 0 || status === '0' || status === '000' || status === '' || status == null) return 'unreachable';
  return 'fail';
}

/** The headers that name a Cloudflare rule: cf-ray and server. Lower-case keys; a missing header is null. */
export function cloudflareHeaders(headers) {
  const h = Object.fromEntries(Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  return { cfRay: h['cf-ray'] ?? null, server: h['server'] ?? null };
}

/** One line for the job log for a blocked check. */
export function blockedWarning(entry) {
  const { cfRay, server } = cloudflareHeaders(entry.headers);
  return `${entry.name} returned HTTP 403 to the runner (cf-ray=${cfRay ?? 'none'}, server=${server ?? 'none'}); counted as a warning, not a pass`;
}

/**
 * One alert for the whole run, or null when no check was blocked. Lists every blocked check with its
 * cf-ray and server, so the owner or Chat can see which rule to read.
 */
export function blockedAlert(entries) {
  const blocked = (entries ?? []).filter((e) => classifyCheck(e.status) === 'blocked');
  if (blocked.length === 0) return null;
  const lines = blocked.map((e) => {
    const { cfRay, server } = cloudflareHeaders(e.headers);
    return `- ${e.name} (${e.url}): cf-ray=${cfRay ?? 'none'}, server=${server ?? 'none'}`;
  });
  return {
    subject: `[catalogue-audit] ${blocked.length} live check(s) refused the runner (HTTP 403)`,
    body: [
      'The catalogue audit did not get an answer from the site for these checks: the runner was refused with HTTP 403.',
      'This is not a site failure. The other checks still decide the result.',
      '',
      ...lines,
      '',
      'Next step: read the Cloudflare rule that matched these cf-ray values.',
    ].join('\n'),
  };
}
/** Parses raw HTTP response headers (curl -D output) into lower-case keys. Status lines and blanks are skipped. */
export function parseRawHeaders(text) {
  const out = {};
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (m) out[m[1].toLowerCase()] = m[2].trim();
  }
  return out;
}
