-- boi:issue 1162
-- boi:backup-tables public.reviews
-- boi:expect-before select count(*) from public.reviews where (slug in ('lego-architecture-tower-bridge-21067-worth-29999', 'lego-donkey-kong-arcade-72051-worth-17999', 'lego-bmw-m3-e30-77263-worth-2999', 'lego-77264-jaguar-project-7-land-rover-defender-worth-5999', 'lego-heartlake-city-grand-hotel-42704-worth-15999') and published_at is not null) or (slug in ('lego-tower-bridge-21067-worth-10300', 'lego-don-donkey-kong-arcade-72051-worth-25700', 'lego-bmw-m3-e30-77263-worth-2900', 'lego-77264-jaguar-f-type-project-7-land-rover-defender-class', 'lego-heartlake-city-grand-hotel-42704-worth-15999-2') and published_at is not null) = 10
-- boi:expect-after select count(*) from public.reviews where (slug in ('lego-architecture-tower-bridge-21067-worth-29999', 'lego-donkey-kong-arcade-72051-worth-17999', 'lego-bmw-m3-e30-77263-worth-2999', 'lego-77264-jaguar-project-7-land-rover-defender-worth-5999', 'lego-heartlake-city-grand-hotel-42704-worth-15999') and published_at is null) or (slug in ('lego-tower-bridge-21067-worth-10300', 'lego-don-donkey-kong-arcade-72051-worth-25700', 'lego-bmw-m3-e30-77263-worth-2900', 'lego-77264-jaguar-f-type-project-7-land-rover-defender-class', 'lego-heartlake-city-grand-hotel-42704-worth-15999-2') and published_at is not null) = 10
-- Five duplicate review pairs (owner-approved, D-2026-12-23-04). In each pair the copy listed in the second column is
-- unpublished (its row is kept); its address forwards to the review in the third column, in next.config.mjs. The kept
-- reviews are not changed. The reviews trigger that sets updated_at is switched off for this run only, and the check
-- below stops the run if any of these reviews' updated_at changed. Rollback: docs/data-fix-rollbacks/1162-duplicate-review-pairs-rollback.sql

CREATE TEMP TABLE review_updated_before ON COMMIT DROP AS
  SELECT id, updated_at FROM public.reviews
   WHERE slug IN ('lego-architecture-tower-bridge-21067-worth-29999', 'lego-donkey-kong-arcade-72051-worth-17999', 'lego-bmw-m3-e30-77263-worth-2999', 'lego-77264-jaguar-project-7-land-rover-defender-worth-5999', 'lego-heartlake-city-grand-hotel-42704-worth-15999', 'lego-tower-bridge-21067-worth-10300', 'lego-don-donkey-kong-arcade-72051-worth-25700', 'lego-bmw-m3-e30-77263-worth-2900', 'lego-77264-jaguar-f-type-project-7-land-rover-defender-class', 'lego-heartlake-city-grand-hotel-42704-worth-15999-2');

ALTER TABLE public.reviews DISABLE TRIGGER reviews_updated_at;

UPDATE public.reviews
   SET published_at = NULL
 WHERE slug IN ('lego-architecture-tower-bridge-21067-worth-29999', 'lego-donkey-kong-arcade-72051-worth-17999', 'lego-bmw-m3-e30-77263-worth-2999', 'lego-77264-jaguar-project-7-land-rover-defender-worth-5999', 'lego-heartlake-city-grand-hotel-42704-worth-15999')
   AND published_at IS NOT NULL;

ALTER TABLE public.reviews ENABLE TRIGGER reviews_updated_at;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM review_updated_before b JOIN public.reviews r ON r.id = b.id
     WHERE r.updated_at IS DISTINCT FROM b.updated_at
  ) THEN
    RAISE EXCEPTION 'reviews updated_at changed by the duplicate review pairs fix (issue 1162); run rolled back';
  END IF;
END $$;
