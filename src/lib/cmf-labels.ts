// The label a CMF series gets on the Minifig HQ and CMF tracker pages: the theme with its " Minifigures" ending removed, then the year.
// "Series 28 Minifigures" -> "Series 28"; "Collectible Minifigures" -> "Classic"; the other names are shown as they are,
// so "F1 Collectible Race Cars" keeps its word.
export function shortLabel(theme: string): string {
  if (theme === 'Collectible Minifigures') return 'Classic';
  const ending = ' Minifigures';
  return theme.endsWith(ending) ? theme.slice(0, -ending.length) : theme;
}

export function tabLabel(s: { theme: string; year: number }): string {
  return `${shortLabel(s.theme)} (${s.year})`;
}
