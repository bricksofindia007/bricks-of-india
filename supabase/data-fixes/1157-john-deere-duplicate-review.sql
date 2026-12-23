-- boi:issue 1157
-- boi:backup-tables public.reviews
-- boi:expect-before select count(*) from public.reviews where (slug = 'lego-john-deere-948l-ii-skidder-42157-worth-19999-2' and published_at is not null) or (slug = 'lego-john-deere-948l-ii-skidder-42157-worth-19999' and set_id is null) = 2
-- boi:expect-after select count(*) from public.reviews where (slug = 'lego-john-deere-948l-ii-skidder-42157-worth-19999-2' and published_at is null) or (slug = 'lego-john-deere-948l-ii-skidder-42157-worth-19999' and set_id is not null) = 2
-- Duplicate John Deere 42157 review (owner-approved, order 35 amendment 12 item 5a). The 14 Oct copy is unpublished (its row is kept,
-- as fix 1040 does); its address is forwarded to the 24 Sep review in next.config.mjs; the 24 Sep review is linked to set 42157.
-- The reviews trigger that sets updated_at is switched off for this run only, and the check below stops the run if any
-- of these two reviews' updated_at changed. Rollback: docs/data-fix-rollbacks/1157-john-deere-duplicate-review-rollback.sql

CREATE TEMP TABLE review_updated_before ON COMMIT DROP AS
  SELECT id, updated_at FROM public.reviews
   WHERE slug IN ('lego-john-deere-948l-ii-skidder-42157-worth-19999', 'lego-john-deere-948l-ii-skidder-42157-worth-19999-2');

ALTER TABLE public.reviews DISABLE TRIGGER reviews_updated_at;

UPDATE public.reviews
   SET published_at = NULL
 WHERE slug = 'lego-john-deere-948l-ii-skidder-42157-worth-19999-2'
   AND published_at IS NOT NULL;

UPDATE public.reviews
   SET set_id = (SELECT id FROM public.sets WHERE set_number = '42157')
 WHERE slug = 'lego-john-deere-948l-ii-skidder-42157-worth-19999'
   AND set_id IS NULL;

ALTER TABLE public.reviews ENABLE TRIGGER reviews_updated_at;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM review_updated_before b JOIN public.reviews r ON r.id = b.id
     WHERE r.updated_at IS DISTINCT FROM b.updated_at
  ) THEN
    RAISE EXCEPTION 'reviews updated_at changed by the John Deere fix (issue 1157); run rolled back';
  END IF;
END $$;
