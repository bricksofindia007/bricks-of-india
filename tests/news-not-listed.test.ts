import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// An old article marked "not listed" stays open at its address, but is not in any public list and carries noindex.
const ROOT = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

describe('news marked not listed', () => {
  it('the migration adds the column with the default false, and changes no row; the rollback removes it', () => {
    const m = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).find((f) => f.endsWith('_news_not_listed.sql'));
    expect(m).toBeDefined();
    const name = m as string;
    const sql = read(`supabase/migrations/${name}`);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS not_listed boolean NOT NULL DEFAULT false/);
    expect(sql).not.toMatch(/\bUPDATE\b/i);
    expect(sql).toMatch(/GRANT SELECT \(not_listed\) ON TABLE public\.news_articles TO anon, authenticated, service_role/);
    expect(sql).toMatch(/RUN THIS MIGRATION BEFORE THE CODE GOES LIVE/);
    const rb = read(`supabase/rollbacks/${name.replace('.sql', '.rollback.sql')}`);
    expect(rb).toMatch(/DROP COLUMN IF EXISTS not_listed/);
  });

  it.each([
    ['the author page', 'src/app/author/[slug]/page.tsx'],
    ['the news list', 'src/app/news/page.tsx'],
    ['the related items on an article', 'src/app/news/[slug]/page.tsx'],
    ['the sitemap', 'src/app/sitemap.ts'],
    ['the home page news', 'src/lib/home-copy.ts'],
  ])('%s leaves out the not listed articles', (_name, file) => {
    expect(read(file)).toMatch(/\.eq\('not_listed', false\)/);
  });

  it('the home page news count leaves them out too', () => {
    expect(read('src/lib/home-copy.ts')).toMatch(/head: true \}\)\.eq\('not_listed', false\)/);
  });

  it('the article itself stays open, and gets noindex when it is not listed', () => {
    const src = read('src/app/news/[slug]/page.tsx');
    expect(src).toMatch(/article\.not_listed === true \? \{ \.\.\.meta, robots: \{ index: false, follow: true \} \} : meta/);
  });
});
