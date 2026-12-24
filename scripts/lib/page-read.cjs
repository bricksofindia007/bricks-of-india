// Reads the body of a page or feed from outside, with a size limit and a time limit. A page over the size limit, or
// one that takes too long, throws: the caller then treats it as unreadable, as it treats a failed request.
const MAX_BYTES = 3 * 1024 * 1024;
const TIME_LIMIT_MS = 10000;

function withTimeout(promise, ms, onTimeout) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('page took too long to read; stopped reading')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => { clearTimeout(timer); if (onTimeout) onTimeout(); });
}

async function readPageText(res, { maxBytes = MAX_BYTES, timeoutMs = TIME_LIMIT_MS } = {}) {
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new Error('page is over the size limit; stopped reading');
  if (!res.body) return '';
  const reader = res.body.getReader();
  const deadline = Date.now() + timeoutMs;
  const decoder = new TextDecoder('utf-8');
  let text = '';
  let total = 0;
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) { await reader.cancel(); throw new Error('page took too long to read; stopped reading'); }
    const { done, value } = await withTimeout(reader.read(), remaining, null).catch(async (err) => { await reader.cancel(); throw err; });
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { await reader.cancel(); throw new Error('page is over the size limit; stopped reading'); }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

async function readPageJson(res, options) {
  return JSON.parse(await readPageText(res, options));
}

module.exports = { readPageText, readPageJson, MAX_BYTES, TIME_LIMIT_MS };
