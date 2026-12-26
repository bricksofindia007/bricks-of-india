// The store rows of each set, from a list the page already holds (the Sets page's one price list). No read here.
export function rowsBySet<T extends { set_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const bySet = new Map<string, T[]>();
  for (const r of rows) {
    const list = bySet.get(r.set_id);
    if (list) list.push(r);
    else bySet.set(r.set_id, [r]);
  }
  return bySet;
}
