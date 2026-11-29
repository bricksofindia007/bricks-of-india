// The auto-link shape the set-mention check looks for. The server-side filter must match every row the regex can match.
export const LINK_RE = /\]\(\/sets\/([0-9]{4,7}-[a-z0-9-]*)\)/g;
export const SET_LINK_FILTER = '%](/sets/%';
