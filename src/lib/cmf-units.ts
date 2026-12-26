// Minifig HQ: what a series holds (figures, or cars for the race cars), the count words, and the years from the data.
import type { SeriesData } from '@/app/minifig-hq/page';

/** The race cars series (71049) holds cars, not figures. */
export const CAR_SERIES_SET_NUMBERS: ReadonlySet<string> = new Set(['71049']);

export function unitOf(setNumber: string): 'cars' | 'figures' {
  return CAR_SERIES_SET_NUMBERS.has(setNumber.split('-')[0].trim()) ? 'cars' : 'figures';
}

/** "12 figures" or "12 cars", singular at one. */
export function countWords(n: number, unit: 'cars' | 'figures'): string {
  const word = n === 1 ? (unit === 'cars' ? 'car' : 'figure') : unit;
  return `${n} ${word}`;
}

/** The total in the head line: "figures and cars" only when there are cars. */
export function totalWords(figures: number, cars: number): string {
  if (cars === 0) return `${figures} figures`;
  return `${figures} figures and ${cars} cars`;
}

/** The first and last year in the data, as "2010–2026". */
export function yearRange(list: readonly Pick<SeriesData, 'year'>[]): string {
  const years = list.map((s) => s.year).filter((y) => y > 0);
  if (years.length === 0) return '';
  const lo = Math.min(...years);
  const hi = Math.max(...years);
  return lo === hi ? `${lo}` : `${lo}–${hi}`;
}

/** Newest first by year; inside a year, the higher set number first. */
export function compareSeries(a: { year: number; setNumber: string }, b: { year: number; setNumber: string }): number {
  if (b.year !== a.year) return b.year - a.year;
  const na = Number(a.setNumber), nb = Number(b.setNumber);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return nb - na;
  return b.setNumber.localeCompare(a.setNumber);
}
