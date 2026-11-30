-- boi:issue 1057
-- Answer block for guides (search step 8, decision D-2026-11-30-02): an optional question and a short answer.
-- Both columns are nullable and start empty; the page hides the block until an answer is written.
-- Nullable column adds only: no row changes, no grants change. Applied only after a staging rehearsal, through the migration job.

ALTER TABLE public.guides ADD COLUMN IF NOT EXISTS answer_question text;
ALTER TABLE public.guides ADD COLUMN IF NOT EXISTS answer_text text;