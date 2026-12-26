-- boi:issue 1040
-- boi:backup-tables public.reviews
-- boi:expect-before select count(*) from public.reviews where (slug in ('lego-sagrada-famlia-21065-worth-76400-2','lego-ideas-21373-downton-abbey-worth-33600') and published_at is not null) or (slug = 'lego-ideas-21373-downton-abbey-worth-the-wait' and title = 'LEGO Ideas 21373 Downton Abbey: Worth the Wait?' and seo_title = 'LEGO Ideas 21373 Downton Abbey: Worth the Wait?') = 3
-- boi:expect-after select count(*) from public.reviews where (slug in ('lego-sagrada-famlia-21065-worth-76400-2','lego-ideas-21373-downton-abbey-worth-33600') and published_at is null) or (slug = 'lego-ideas-21373-downton-abbey-worth-the-wait' and title = 'LEGO Ideas 21373 Downton Abbey: Worth It?' and seo_title = 'LEGO Ideas 21373 Downton Abbey: Worth It?') = 3
-- Owner-approved duplicate-review fix. Duplicate reviews unpublished, rows kept (published_at set to NULL: the
-- sitemap, the reviews list and the review pages leave them out). Redirects to the kept pages are in next.config.mjs.
-- The kept Downton page's title and seo_title change to "Worth It?". Nothing else changes.
-- Rollback: docs/data-fix-rollbacks/1040-duplicate-reviews-rollback.md.

UPDATE public.reviews
   SET published_at = NULL
 WHERE slug IN ('lego-sagrada-famlia-21065-worth-76400-2', 'lego-ideas-21373-downton-abbey-worth-33600')
   AND published_at IS NOT NULL;

UPDATE public.reviews
   SET title = 'LEGO Ideas 21373 Downton Abbey: Worth It?',
       seo_title = 'LEGO Ideas 21373 Downton Abbey: Worth It?'
 WHERE slug = 'lego-ideas-21373-downton-abbey-worth-the-wait'
   AND title = 'LEGO Ideas 21373 Downton Abbey: Worth the Wait?'
   AND seo_title = 'LEGO Ideas 21373 Downton Abbey: Worth the Wait?';
