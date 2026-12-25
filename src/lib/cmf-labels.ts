// The label a CMF series gets on the Minifig HQ and CMF tracker pages: the theme with its "Minifigures" word removed, then the year.
// "Series 28 Minifigures" -> "Series 28"; "Collectible Minifigures" -> "Classic"; the four names from 25 Dec 2026 are shown as they are.
export function shortLabel(theme: string): string {
  return theme.replace(' Minifigures', '').replace('Collectible', 'Classic');
}

export function tabLabel(s: { theme: string; year: number }): string {
  return `${shortLabel(s.theme)} (${s.year})`;
}
