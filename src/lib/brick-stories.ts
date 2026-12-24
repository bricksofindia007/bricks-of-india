// Brick Stories: types and pure helpers. Stories live in src/content/brick-stories; no database read anywhere.
import { stripMarkdown } from '@/lib/utils';

export const STORY_SERIES = [
  'Origins',
  'Iconic Pieces',
  'Theme Naming',
  'Billund & Logistics',
  'Collector Controversies',
  'Behind the Scenes',
  'Trivia & History',
  'Global Milestones',
  'India Milestones',
] as const;
export type StorySeries = (typeof STORY_SERIES)[number];

export interface StoryPicture {
  src: string;
  alt: string;
  width: number;
  height: number;
}

export interface BrickStory {
  number: number;
  slug: string;
  title: string;
  series: StorySeries;
  description: string;
  /** The day it goes live (YYYY-MM-DD). Required before the section is switched on. */
  publishedOn: string | null;
  /** 16:9 picture. Required before the section is switched on. */
  hero: StoryPicture | null;
  /** Shown just before the named H2. */
  timeline: (StoryPicture & { beforeHeading: string }) | null;
  videoUrl: string | null;
  body: string;
  faq: { question: string; answer: string }[];
  sources: { title: string; url: string }[];
}

export function storyLabel(n: number): string {
  return `Story ${String(n).padStart(2, '0')}`;
}

export function headingId(text: string): string {
  return stripMarkdown(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The H2 headings of a body, for the contents list. */
export function storyHeadings(body: string): { id: string; text: string }[] {
  return [...body.matchAll(/^## (.+)$/gm)].map((m) => {
    const text = stripMarkdown(m[1]).trim();
    return { id: headingId(m[1]), text };
  });
}

/** Splits the body so the timeline sits just before its heading. No such heading: the timeline comes last. */
export function splitForTimeline(body: string, heading: string | null): [string, string] {
  const at = heading ? body.indexOf(`## ${heading}`) : -1;
  return at < 0 ? [body, ''] : [body.slice(0, at), body.slice(at)];
}

/** FAQPage data made from the questions shown on the page, so the two cannot differ. */
export function storyFaqItems(story: Pick<BrickStory, 'faq'>): { q: string; a: string }[] {
  return story.faq.map((f) => ({ q: f.question, a: stripMarkdown(f.answer) }));
}

/** The previous and next story by number. */
export function storyNeighbours(stories: BrickStory[], slug: string): { previous: BrickStory | null; next: BrickStory | null } {
  const sorted = [...stories].sort((a, b) => a.number - b.number);
  const i = sorted.findIndex((s) => s.slug === slug);
  return i < 0 ? { previous: null, next: null } : { previous: sorted[i - 1] ?? null, next: sorted[i + 1] ?? null };
}

/** The YouTube video id of a watch, shorts, embed or youtu.be address, or null. */
export function youtubeId(url: string | null): string | null {
  return url?.match(/(?:youtu\.be\/|\/shorts\/|\/embed\/|[?&]v=)([\w-]{11})/)?.[1] ?? null;
}
