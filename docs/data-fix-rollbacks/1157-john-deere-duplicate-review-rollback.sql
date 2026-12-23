-- Rollback for data fix 1157 (John Deere 42157 duplicate review). Restores published_at and set_id from the backup table of the
-- apply run. At dispatch, replace <STAMP> with the apply run's backup stamp (private boi_backups schema, public__reviews__<STAMP>).
-- Run as one transaction. Expected after rollback: the 14 Oct copy published again, and the 24 Sep review with no set.
BEGIN;
CREATE TEMP TABLE review_updated_before ON COMMIT DROP AS
  SELECT id, updated_at FROM public.reviews
   WHERE slug IN ('lego-john-deere-948l-ii-skidder-42157-worth-19999', 'lego-john-deere-948l-ii-skidder-42157-worth-19999-2');
ALTER TABLE public.reviews DISABLE TRIGGER reviews_updated_at;
UPDATE public.reviews r SET published_at = b.published_at
  FROM boi_backups.public__reviews__<STAMP> b WHERE b.id = r.id AND r.published_at IS DISTINCT FROM b.published_at;
UPDATE public.reviews r SET set_id = b.set_id
  FROM boi_backups.public__reviews__<STAMP> b WHERE b.id = r.id AND r.set_id IS DISTINCT FROM b.set_id;
ALTER TABLE public.reviews ENABLE TRIGGER reviews_updated_at;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM review_updated_before b JOIN public.reviews r ON r.id = b.id WHERE r.updated_at IS DISTINCT FROM b.updated_at) THEN
    RAISE EXCEPTION 'reviews updated_at changed by the rollback; run rolled back';
  END IF;
END $$;
COMMIT;
