-- boi:issue 1259
-- boi:backup-tables public.news_articles
-- boi:expect-before select count(*) from public.news_articles where slug in ('lego-italy-turns-65-unpacking-6-decades-of-bricks-in-italy', 'bricklink-copenhagen-moves-15-new-roles-listed-on-lego-caree') and not_listed = false = 2
-- boi:expect-after select count(*) from public.news_articles where slug in ('lego-italy-turns-65-unpacking-6-decades-of-bricks-in-italy', 'bricklink-copenhagen-moves-15-new-roles-listed-on-lego-caree') and not_listed = true = 2
-- Marks two news items as not listed. Nothing is deleted or unpublished; the rows and their text are unchanged.
-- Rollback: docs/data-fix-rollbacks/1259-news-not-listed-two-rollback.sql

UPDATE public.news_articles
   SET not_listed = true
 WHERE slug IN ('lego-italy-turns-65-unpacking-6-decades-of-bricks-in-italy', 'bricklink-copenhagen-moves-15-new-roles-listed-on-lego-caree')
   AND not_listed = false;
