// The title of a set page: "LEGO <number> Price in India: <name>", the words people search for first.
// A set without a number keeps the title it had, with the year of today.
import { titleYear } from '@/lib/title-year';

export function setPageTitle(set: { name: string; set_number?: string | null }): string {
  if (set.set_number) return `LEGO ${set.set_number} Price in India: ${set.name}`;
  return `${set.name} Price in India ${titleYear()}`;
}
