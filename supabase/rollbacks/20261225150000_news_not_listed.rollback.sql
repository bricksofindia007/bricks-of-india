-- Rollback of 20261225150000_news_not_listed: the column grant goes, then the column.
REVOKE SELECT (not_listed) ON TABLE public.news_articles FROM anon, authenticated, service_role;
ALTER TABLE public.news_articles DROP COLUMN IF EXISTS not_listed;
