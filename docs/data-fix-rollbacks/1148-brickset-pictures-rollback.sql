-- Rollback for data fix 1148 (brickset pictures). Restores the stored addresses from the backup tables of the apply run.
-- At dispatch, replace <STAMP> with the apply run's backup stamp (the backup tables are in the private boi_backups schema,
-- named public__<table>__<STAMP>). Run as one transaction. Expected after rollback: 828 brickset addresses again.
BEGIN;
-- The reviews trigger that sets updated_at is off for this restore only, and back on before COMMIT. updated_at is not changed.
CREATE TEMP TABLE review_updated_before ON COMMIT DROP AS SELECT id, updated_at FROM public.reviews;
ALTER TABLE public.reviews DISABLE TRIGGER reviews_updated_at;
UPDATE public.news_articles n SET hero_image = b.hero_image
  FROM boi_backups.public__news_articles__<STAMP> b WHERE b.id = n.id AND n.hero_image IS DISTINCT FROM b.hero_image;
UPDATE public.guides g SET featured_image_url = b.featured_image_url
  FROM boi_backups.public__guides__<STAMP> b WHERE b.id = g.id AND g.featured_image_url IS DISTINCT FROM b.featured_image_url;
UPDATE public.reviews r SET hero_image = b.hero_image
  FROM boi_backups.public__reviews__<STAMP> b WHERE b.id = r.id AND r.hero_image IS DISTINCT FROM b.hero_image;
UPDATE public.cmf_figures c SET image_url = b.image_url, image_source = b.image_source
  FROM boi_backups.public__cmf_figures__<STAMP> b WHERE b.id = c.id AND c.image_url IS DISTINCT FROM b.image_url;
ALTER TABLE public.reviews ENABLE TRIGGER reviews_updated_at;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM review_updated_before b JOIN public.reviews r ON r.id = b.id WHERE r.updated_at IS DISTINCT FROM b.updated_at) THEN
    RAISE EXCEPTION 'reviews updated_at changed by the rollback; run rolled back';
  END IF;
END $$;
COMMIT;
