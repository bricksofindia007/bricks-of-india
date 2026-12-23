-- Rollback for data fix 1162 (five duplicate review pairs). Restores published_at from the backup table of the apply run.
-- At dispatch, replace <STAMP> with the apply run's backup stamp (private boi_backups schema, public__reviews__<STAMP>).
-- Run as one transaction. Expected after rollback: the five copies in the second column published again.
BEGIN;
CREATE TEMP TABLE review_updated_before ON COMMIT DROP AS
  SELECT id, updated_at FROM public.reviews
   WHERE slug IN ('lego-architecture-tower-bridge-21067-worth-29999', 'lego-donkey-kong-arcade-72051-worth-17999', 'lego-bmw-m3-e30-77263-worth-2999', 'lego-77264-jaguar-project-7-land-rover-defender-worth-5999', 'lego-heartlake-city-grand-hotel-42704-worth-15999', 'lego-tower-bridge-21067-worth-10300', 'lego-don-donkey-kong-arcade-72051-worth-25700', 'lego-bmw-m3-e30-77263-worth-2900', 'lego-77264-jaguar-f-type-project-7-land-rover-defender-class', 'lego-heartlake-city-grand-hotel-42704-worth-15999-2');
ALTER TABLE public.reviews DISABLE TRIGGER reviews_updated_at;
UPDATE public.reviews r SET published_at = b.published_at
  FROM boi_backups.public__reviews__<STAMP> b WHERE b.id = r.id AND r.published_at IS DISTINCT FROM b.published_at;
ALTER TABLE public.reviews ENABLE TRIGGER reviews_updated_at;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM review_updated_before b JOIN public.reviews r ON r.id = b.id WHERE r.updated_at IS DISTINCT FROM b.updated_at) THEN
    RAISE EXCEPTION 'reviews updated_at changed by the rollback; run rolled back';
  END IF;
END $$;
COMMIT;
