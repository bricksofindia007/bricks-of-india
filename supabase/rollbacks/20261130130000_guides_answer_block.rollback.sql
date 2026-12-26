-- Rollback for 20261130130000_guides_answer_block.sql (PR 1058). Drops the two answer columns.
-- Only run if no answer text is kept: any answer the owner has written is lost when the columns go.
ALTER TABLE public.guides DROP COLUMN IF EXISTS answer_question;
ALTER TABLE public.guides DROP COLUMN IF EXISTS answer_text;
