// A read that failed is never an answer (24 Dec 2026). Pages and loaders take the rows through these helpers: a read error throws,
// so the loader stores nothing and the page shows the error page, never "not found" and never an empty list.
// "No such row" is the only error that means not found, and only for a single-row read (PostgREST code PGRST116).

type ReadError = { message: string; code?: string } | null;
type AnyResult = { data: unknown; error: ReadError };

/** The rows of a read, with the query's own data type. Throws on any read error. */
export function must<R extends AnyResult>(res: R): R['data'] {
  if (res.error) throw new Error(res.error.message);
  return res.data as R['data'];
}

/** One row of a single-row read (.single()). No row gives null; any other error throws. */
export function mustOne<R extends AnyResult>(res: R): R['data'] | null {
  if (res.error && res.error.code !== 'PGRST116') throw new Error(res.error.message);
  return res.error ? null : (res.data as R['data']);
}
