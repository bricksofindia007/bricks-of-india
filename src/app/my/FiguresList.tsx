'use client';

import { useEffect, useState } from 'react';
import { CHANGED_EVENT } from '@/lib/my-collection';
import { loadFigures, saveFigures, removeFigure, type FigureRef, type FigureRow } from '@/lib/cmf-figures';

// The saved figures, through the site's own route (one copy per figure on the server). Null when the read fails.
async function readFigures(ids: string[]): Promise<FigureRow[] | null> {
  try {
    const res = await fetch(`/api/cmf-figures?ids=${encodeURIComponent(ids.join(','))}`);
    if (!res.ok) return null;
    const body = (await res.json()) as { rows: FigureRow[] };
    return body.rows;
  } catch {
    return null;
  }
}

// Saved collectible minifigures (CMF). Names, series and images only: there is no price column, so no price is shown.
export function FiguresList() {
  const [refs, setRefs] = useState<FigureRef[]>([]);
  const [rows, setRows] = useState<FigureRow[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = () => setRefs(loadFigures());
    load();
    window.addEventListener(CHANGED_EVENT, load);
    window.addEventListener('storage', load);
    return () => { window.removeEventListener(CHANGED_EVENT, load); window.removeEventListener('storage', load); };
  }, []);

  // One read per page view, through the site's route (each figure is a copy on the server).
  const ids = refs.map((r) => r.id).join(',');
  useEffect(() => {
    let live = true;
    if (!ids) { setRows([]); setLoading(false); return; }
    setLoading(true);
    readFigures(ids.split(',')).then((r) => {
      if (live) { setRows(r); setLoading(false); }
    });
    return () => { live = false; };
  }, [ids]);

  // Reads the stored list at the moment of removing, so another tab's change is kept.
  const remove = (id: string) => saveFigures(removeFigure(loadFigures(), id));

  if (loading) {
    return <p aria-hidden="true" className="h-4 w-40 bg-surface rounded animate-pulse" />;
  }
  if (rows === null) {
    return <p role="alert" className="text-sm text-gray-600">Figures are unavailable right now.</p>;
  }
  if (rows.length === 0) {
    return <p className="text-gray-600">Nothing saved yet. Your wallet admires your patience.</p>;
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {refs.filter((r) => byId.has(r.id)).map((r) => {
        const f = byId.get(r.id)!;
        return (
          <li key={f.id} className="border border-border rounded-xl p-3 flex gap-3">
            <div className="w-20 h-20 shrink-0 bg-surface rounded flex items-center justify-center overflow-hidden">
              {f.image_url ? <img src={f.image_url} alt={f.name} loading="lazy" className="object-contain w-full h-full p-1" /> : null}
            </div>
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-bold text-dark leading-tight">{f.name}</p>
              <p className="text-xs text-gray-500">{f.series_name}</p>
              <p className="text-xs text-gray-600 font-price">{f.figure_number}</p>
              <button type="button" aria-label={`Remove ${f.name} from your saved figures`} onClick={() => remove(f.id)} className="mt-2 text-xs underline text-gray-500">Remove</button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
