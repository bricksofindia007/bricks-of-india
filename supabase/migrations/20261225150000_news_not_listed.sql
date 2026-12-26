-- boi:issue 1228
-- Old news can be kept at its address but not listed: a visitor can open it; it is not in the news list, the home page, the
-- author page, the related items or the sitemap, and it carries noindex. No row is changed by this migration (the default is false).
-- The pages read this table with the public key (src/lib/supabase.ts), so anon and authenticated need the column; the server
-- client (service_role) and the backup login read it as well. RUN THIS MIGRATION BEFORE THE CODE GOES LIVE: without the column
-- grant, every news page fails.
-- Rollback: supabase/rollbacks/20261225150000_news_not_listed.rollback.sql

ALTER TABLE public.news_articles ADD COLUMN IF NOT EXISTS not_listed boolean NOT NULL DEFAULT false;
-- anon-grant-ok: the news pages read with the public key (src/lib/supabase.ts). The flag is read on rows whose address anyone can already open; it is not a secret.
GRANT SELECT (not_listed) ON TABLE public.news_articles TO anon, authenticated, service_role;
