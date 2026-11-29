-- Rollback for 20261129150000_posted_sets_media_ids. Run by hand, in one transaction,
-- after a backup of public.posted_sets (db-migrate takes an in-database backup before any apply).
-- Removes only the two columns the migration added.
-- Warning: any media id written to these columns since the migration was applied is lost. Revert the code that writes
-- them in the same step, or the next post writes into a missing column and fails.
ALTER TABLE public.posted_sets DROP COLUMN IF EXISTS ig_reels_media_id;
ALTER TABLE public.posted_sets DROP COLUMN IF EXISTS ig_feed_media_id;
