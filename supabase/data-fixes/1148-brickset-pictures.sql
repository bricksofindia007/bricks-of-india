-- boi:issue 1148
-- boi:backup-tables public.news_articles, public.guides, public.reviews, public.cmf_figures
-- boi:expect-before select (select count(*) from public.news_articles where hero_image ilike '%brickset.com%') + (select count(*) from public.guides where featured_image_url ilike '%brickset.com%') + (select count(*) from public.reviews where hero_image ilike '%brickset.com%') + (select count(*) from public.cmf_figures where image_url ilike '%brickset.com%') = 828
-- boi:expect-after select (select count(*) from public.news_articles where hero_image ilike '%brickset.com%') + (select count(*) from public.guides where featured_image_url ilike '%brickset.com%') + (select count(*) from public.reviews where hero_image ilike '%brickset.com%') + (select count(*) from public.cmf_figures where image_url ilike '%brickset.com%') = 0
-- Some pictures do not load for visitors. These stored picture addresses are replaced with pictures that load:
-- news articles: the picture of the one set named in the title (one set number, years and NCC-1701 ignored), otherwise the news picture;
-- guides: the guide picture; reviews: the picture of the set reviewed, otherwise the guide picture;
-- minifigures: the picture at the figure's own address (the table holds one row per figure number).
-- The rollback restores the old addresses from the backup tables: docs/data-fix-rollbacks/1148-brickset-pictures-rollback.sql
-- Reviews: the trigger reviews_updated_at sets updated_at to now on every update, and the review page shows that date as
-- "Updated". This fix changes the picture only, so that one trigger is switched off for the update and switched on again
-- in the same transaction, and the check below stops the run if any review's updated_at changed.

-- Keep each review's updated_at, to check it after the update.
CREATE TEMP TABLE review_updated_before ON COMMIT DROP AS
  SELECT id, updated_at FROM public.reviews WHERE hero_image ILIKE '%brickset.com%';

ALTER TABLE public.reviews DISABLE TRIGGER reviews_updated_at;

-- News articles.
WITH one AS (
  SELECT n.id,
         (SELECT array_agg(DISTINCT m[1])
            FROM regexp_matches(n.title, '(?<![0-9])([0-9]{4,6})(?![0-9])', 'g') m
           WHERE m[1] !~ '^(19|20)[0-9]{2}$' AND m[1] <> '1701') AS nums
    FROM public.news_articles n
   WHERE n.hero_image ILIKE '%brickset.com%'
), pick AS (
  SELECT o.id, s.image_url
    FROM one o
    JOIN public.sets s ON s.set_number = o.nums[1]
   WHERE cardinality(o.nums) = 1
     AND s.image_url IS NOT NULL AND s.image_url NOT ILIKE '%brickset%'
)
UPDATE public.news_articles n
   SET hero_image = COALESCE(p.image_url, '/lego-news-fallback.png')
  FROM one o LEFT JOIN pick p ON p.id = o.id
 WHERE n.id = o.id;

-- Guides.
UPDATE public.guides
   SET featured_image_url = '/fallback-hero.png'
 WHERE featured_image_url ILIKE '%brickset.com%';

-- Reviews: the reviewed set's picture, otherwise the guide picture (updated_at is kept; see above).
UPDATE public.reviews r
   SET hero_image = COALESCE(
         (SELECT s.image_url FROM public.sets s
           WHERE s.id = r.set_id AND s.image_url IS NOT NULL AND s.image_url NOT ILIKE '%brickset%'),
         '/fallback-hero.png')
 WHERE r.hero_image ILIKE '%brickset.com%';

-- Minifigures: the picture at the figure's own address.
UPDATE public.cmf_figures
   SET image_url = 'https://cdn.rebrickable.com/media/sets/' || figure_number || '.jpg',
       image_source = 'rebrickable'
 WHERE image_url ILIKE '%brickset.com%';

ALTER TABLE public.reviews ENABLE TRIGGER reviews_updated_at;

-- The check: no review's updated_at changed. Any change raises, which rolls the whole run back.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM review_updated_before b JOIN public.reviews r ON r.id = b.id
     WHERE r.updated_at IS DISTINCT FROM b.updated_at
  ) THEN
    RAISE EXCEPTION 'reviews updated_at changed by the picture fix (issue 1148); run rolled back';
  END IF;
END $$;
