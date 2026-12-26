-- boi:issue 1258
-- boi:backup-tables public.reviews, public.news_articles
-- boi:expect-before select (select count(*) from public.reviews where content ~ '₹500\.(in|com)') + (select count(*) from public.news_articles where content ~ '₹500\.(in|com)') = 22
-- boi:expect-after select (select count(*) from public.reviews where content ~ '₹500\.(in|com)') + (select count(*) from public.news_articles where content ~ '₹500\.(in|com)') = 0
-- Joins LEGO.in and LEGO.com again and puts the affiliate offer sentence straight after its own sentence, word for word. Only texts with the
-- shape ₹500.in or ₹500.com are changed; one news item that already ends its sentence at LEGO. stays untouched. No other word changes.
-- Before and after counts are 11 reviews and 11 news items (checked in the DO block below); the expect lines take the sum, 22 and 0.
-- Rollback: docs/data-fix-rollbacks/1258-broken-code-line-rollback.sql (restores from the backup tables of the apply run).

-- Rows and lengths before the change, for the checks after it.
CREATE TEMP TABLE bcl_before ON COMMIT DROP AS
  SELECT 'reviews'::text AS tbl, slug, length(content) AS len FROM public.reviews WHERE content ~ '₹500\.(in|com)'
  UNION ALL
  SELECT 'news_articles', slug, length(content) FROM public.news_articles WHERE content ~ '₹500\.(in|com)';

DO $$
DECLARE r_n int; n_n int;
BEGIN
  SELECT count(*) INTO r_n FROM bcl_before WHERE tbl = 'reviews';
  SELECT count(*) INTO n_n FROM bcl_before WHERE tbl = 'news_articles';
  IF r_n <> 11 OR n_n <> 11 THEN
    RAISE EXCEPTION 'broken code line: expected 11 reviews and 11 news items before, found % and %', r_n, n_n;
  END IF;
END $$;

UPDATE public.reviews
   SET content = regexp_replace(content, 'LEGO\. (Code ABHINAV12[^\n]{0,80}₹500\.)(in|com)((?:[^\n.!?]|[.!?](?=\S))*[.!?])(?=\s|$)', 'LEGO.\2\3 \1')
 WHERE content ~ '₹500\.(in|com)';

UPDATE public.news_articles
   SET content = regexp_replace(content, 'LEGO\. (Code ABHINAV12[^\n]{0,80}₹500\.)(in|com)((?:[^\n.!?]|[.!?](?=\S))*[.!?])(?=\s|$)', 'LEGO.\2\3 \1')
 WHERE content ~ '₹500\.(in|com)';

DO $$
DECLARE bad int;
BEGIN
  -- Every changed text keeps its length (the same words, moved), and none is left broken.
  SELECT count(*) INTO bad FROM bcl_before b
   WHERE (b.tbl = 'reviews' AND (SELECT length(r.content) FROM public.reviews r WHERE r.slug = b.slug) <> b.len)
      OR (b.tbl = 'news_articles' AND (SELECT length(n.content) FROM public.news_articles n WHERE n.slug = b.slug) <> b.len);
  IF bad <> 0 THEN
    RAISE EXCEPTION 'broken code line: % text(s) changed length; run rolled back', bad;
  END IF;
END $$;
