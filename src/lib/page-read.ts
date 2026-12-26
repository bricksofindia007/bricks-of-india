// Reads the body of a page or feed from outside, with a size limit and a time limit. A page over the size limit, or
// one that takes too long, throws: the caller then treats it as unreadable, as it treats a failed request.
// The same rules as scripts/lib/page-read.cjs (used by the scripts).
export const MAX_BYTES = 3 * 1024 * 1024;
export const TIME_LIMIT_MS = 10_000;

export async function readPageText(
  res: Response,
  { maxBytes = MAX_BYTES, timeoutMs = TIME_LIMIT_MS }: { maxBytes?: number; timeoutMs?: number } = {},
): Promise<string> {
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('page took too long to read; stopped reading')), remaining);
    });
    let result: ReadableStreamReadResult<Uint8Array>;
    try {
      result = await Promise.race([reader.read(), timeout]);
    } catch (err) {
      await reader.cancel();
      throw err;
    } finally {
      clearTimeout(timer);
    }
    if (result.done) break;
    total += result.value.byteLength;
    if (total > maxBytes) { await reader.cancel(); throw new Error('page is over the size limit; stopped reading'); }
    text += decoder.decode(result.value, { stream: true });
  }
  return text + decoder.decode();
}

export async function readPageJson<T = unknown>(res: Response, options?: { maxBytes?: number; timeoutMs?: number }): Promise<T> {
  return JSON.parse(await readPageText(res, options)) as T;
}
