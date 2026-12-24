import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STORIES, storyBySlug } from '@/content/brick-stories';
import { STORY_SERIES, headingId, splitForTimeline, storyFaqItems, storyHeadings, storyLabel, storyNeighbours, youtubeId, type BrickStory } from '@/lib/brick-stories';
import { FEATURE_FLAGS } from '@/lib/feature-flags';

const root = process.cwd();
const src = (p: string) => readFileSync(join(root, p), 'utf8');

describe('Brick Stories helpers', () => {
  it('labels, ids and video addresses', () => {
    expect(storyLabel(1)).toBe('Story 01');
    expect(headingId('1932: The Pivot Nobody Asked For')).toBe('1932-the-pivot-nobody-asked-for');
    expect(youtubeId('https://www.youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(youtubeId('https://youtu.be/abcdefghijk')).toBe('abcdefghijk');
    expect(youtubeId(null)).toBeNull();
    expect(youtubeId('https://example.com/x')).toBeNull();
  });
  it('splits at the heading and loses no text', () => {
    expect(splitForTimeline('a\n## B\nc', 'B')).toEqual(['a\n', '## B\nc']);
    expect(splitForTimeline('a', 'missing')).toEqual(['a', '']);
  });
  it('orders the previous and next story by number', () => {
    const s = (number: number) => ({ number, slug: `s${number}` }) as BrickStory;
    const n = storyNeighbours([s(3), s(1), s(2)], 's2');
    expect([n.previous?.slug, n.next?.slug]).toEqual(['s1', 's3']);
    expect(storyNeighbours([s(1)], 's1')).toEqual({ previous: null, next: null });
  });
});

describe('every story', () => {
  it('numbers and slugs are unique', () => {
    expect(new Set(STORIES.map((s) => s.number)).size).toBe(STORIES.length);
    expect(new Set(STORIES.map((s) => s.slug)).size).toBe(STORIES.length);
  });
  it.each(STORIES.map((s) => [storyLabel(s.number), s] as const))('%s is complete', (_label, s) => {
    expect(storyBySlug(s.slug)).toBe(s);
    expect(STORY_SERIES).toContain(s.series);
    expect(s.slug).toMatch(/^[a-z0-9-]+$/);
    expect(s.sources.length).toBeGreaterThan(0);
    for (const x of s.sources) {
      expect(x.url).toMatch(/^https:\/\//);
      expect(x.url).not.toMatch(/wikipedia/i);
    }
    expect(s.body).toContain('where every brick tells a story');
    expect(s.body).toContain("today's story is NOT going to cost you any money");
    const text = JSON.stringify(s);
    expect(text).not.toMatch(/brick vault|LORE-\d|<script|shorts \/ reels|target_keyword/i);
    const ids = storyHeadings(s.body).map((h) => h.id);
    expect(new Set(ids).size).toBe(ids.length);
    if (s.timeline) expect(s.body).toContain(`## ${s.timeline.beforeHeading}\n`);
    for (const p of [s.hero, s.timeline]) {
      if (!p) continue;
      const file = join(root, 'public', p.src);
      expect(existsSync(file), p.src).toBe(true);
      expect(statSync(file).size, p.src).toBeLessThan(250 * 1024);
    }
    for (const f of storyFaqItems(s)) expect(f.a).not.toMatch(/[*\]]|\]\(/);
  });
  it('the section cannot be switched on with a story that has no date or main picture', () => {
    const unfinished = STORIES.filter((s) => !s.hero || !/^\d{4}-\d{2}-\d{2}$/.test(s.publishedOn ?? '')).map((s) => s.slug);
    if (FEATURE_FLAGS.brickStories) expect(unfinished).toEqual([]);
  });
});

describe('the switch', () => {
  it('is the same in both files', () => {
    const on = /"brick_stories": True,/.test(src('config/feature_flags.py'));
    expect(src('config/feature_flags.py')).toMatch(/"brick_stories": (True|False),/);
    expect(on).toBe(FEATURE_FLAGS.brickStories);
  });
  it('guards both pages, the menu, the footer and the sitemap', () => {
    expect(src('src/app/brick-stories/page.tsx')).toContain('if (!FEATURE_FLAGS.brickStories) notFound();');
    expect(src('src/app/brick-stories/[slug]/page.tsx')).toContain('if (!FEATURE_FLAGS.brickStories || !story) notFound();');
    for (const f of ['src/components/layout/Navbar.tsx', 'src/components/layout/Footer.tsx']) {
      expect(src(f)).toContain("...(FEATURE_FLAGS.brickStories ? [{ href: '/brick-stories', label: 'Brick Stories' }] : [])");
    }
    expect(src('src/app/sitemap.ts')).toContain('(FEATURE_FLAGS.brickStories ? STORIES : [])');
  });
  it('reads no database', () => {
    for (const f of ['src/app/brick-stories/page.tsx', 'src/app/brick-stories/[slug]/page.tsx', 'src/content/brick-stories/index.ts', 'src/lib/brick-stories.ts']) {
      expect(src(f)).not.toMatch(/supabase/i);
    }
  });
});
