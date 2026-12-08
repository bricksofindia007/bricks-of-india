// A HEAD request (uptime monitors, link checkers) is answered from the same path as a GET: the stored page copy when there
// is one, otherwise one render that is then stored. The visitor gets the same status and headers, with no body.
// Why (8 Dec 2026): the edge cache bypassed every HEAD, so the 5-minute uptime checks rebuilt seven pages about 2,000 times a
// day, each reading its rows from the database. Pages that bypass the cache (signed-in, admin, RSC) behave as before, except
// that their HEAD is rendered as a GET and the body is dropped here.

export type Handle = (request: Request) => Promise<Response>;

export async function headAsGet(request: Request, handle: Handle): Promise<Response> {
  if (request.method !== 'HEAD') return handle(request);
  const response = await handle(new Request(request.url, { method: 'GET', headers: request.headers }));
  return new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers });
}
