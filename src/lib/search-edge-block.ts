// Recognises the provider's edge block page for a database request. Pure: no I/O here.
//
// supabase-js returns such a page as status 403 with error.message set to the raw HTML and no error code. A PostgREST
// error always has a JSON body with a code, so it never matches. Only the status and the ray id are ever logged.

export type DatabaseError = { message?: string | null; code?: string | null } | null | undefined;

/** True only for a 403 whose body is an HTML page (no PostgREST code). */
export function isEdgeBlockPage(status: number | undefined, error: DatabaseError): boolean {
  if (status !== 403 || !error) return false;
  if (error.code) return false;
  return typeof error.message === 'string' && error.message.trimStart().startsWith('<');
}

/** The ray id printed on the block page, or null. Never returns anything else from the page. */
export function edgeBlockRayId(message: string | null | undefined): string | null {
  if (!message) return null;
  const m = /Ray ID:?\s*(?:<[^>]*>)?\s*([0-9a-f]{12,20})/i.exec(message);
  return m ? m[1] : null;
}
