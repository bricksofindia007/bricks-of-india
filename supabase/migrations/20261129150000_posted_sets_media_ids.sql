-- boi:issue 1037
-- boi:backup-tables public.posted_sets
-- BOI Social posts keep their Instagram media ids (posted_sets).
-- The publisher already returns and prints the id; the pipeline now passes it to the row.
-- Older posts are not back-filled. Additive only: no existing column changes.

ALTER TABLE public.posted_sets ADD COLUMN IF NOT EXISTS ig_feed_media_id text;
ALTER TABLE public.posted_sets ADD COLUMN IF NOT EXISTS ig_reels_media_id text;
