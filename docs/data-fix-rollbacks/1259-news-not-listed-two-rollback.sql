-- Rollback for the two news items marked not listed. Expected after rollback: both not_listed = false (2 rows).
BEGIN;
UPDATE public.news_articles
   SET not_listed = false
 WHERE slug IN ('lego-italy-turns-65-unpacking-6-decades-of-bricks-in-italy', 'bricklink-copenhagen-moves-15-new-roles-listed-on-lego-caree')
   AND not_listed = true;
COMMIT;
