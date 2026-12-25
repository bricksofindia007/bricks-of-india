// Every Brick Story on the site, newest number first. Only finished, approved stories are added here.
import type { BrickStory } from '@/lib/brick-stories';
import { story01 } from './story-01';
import { story02 } from './story-02';

export const STORIES: BrickStory[] = [story01, story02].sort((a, b) => b.number - a.number);

export function storyPath(slug: string): string {
  return `/brick-stories/${slug}`;
}

export function storyBySlug(slug: string): BrickStory | null {
  return STORIES.find((s) => s.slug === slug) ?? null;
}
