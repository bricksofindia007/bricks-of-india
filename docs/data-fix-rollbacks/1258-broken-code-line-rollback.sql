-- Rollback for the broken code line fix. Restores content from the backup tables of the apply run.
-- At dispatch, replace <STAMP> with the apply run's backup stamp (private boi_backups schema).
-- Run as one transaction. Expected after rollback: the 22 texts hold the broken shape again (11 reviews, 11 news items).
BEGIN;
UPDATE public.reviews r SET content = b.content
  FROM boi_backups.public__reviews__<STAMP> b
 WHERE b.id = r.id AND r.content IS DISTINCT FROM b.content;
UPDATE public.news_articles n SET content = b.content
  FROM boi_backups.public__news_articles__<STAMP> b
 WHERE b.id = n.id AND n.content IS DISTINCT FROM b.content;
COMMIT;
