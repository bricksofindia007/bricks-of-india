-- boi:issue 1090
-- boi:backup-tables public.news_articles
-- boi:expect-before select count(*) from public.news_articles where slug = 'bricklink-to-relocate-to-copenhagen-in-2027-set-2027' and title = 'Bricklink to Relocate to Copenhagen in 2027 (Set 2027)' and seo_title = 'Bricklink to Relocate to Copenhagen in 2027 (Set 2027)' and content like '%Official Indian pricing hasn''t been announced yet.%' and content like '%The 2027 Alpha Pen Pack, a 172-piece item,%' and content like '%**Verdict: WAIT**%' = 1
-- boi:expect-after select count(*) from public.news_articles where slug = 'bricklink-to-relocate-to-copenhagen-in-2027-set-2027' and title = 'Bricklink to Relocate to Copenhagen in 2027' and seo_title = 'Bricklink to Relocate to Copenhagen in 2027' and content like '%Corrected 19 December 2026: this is news about BrickLink, not a set.%' and content not like '%Official Indian pricing%' and content not like '%Verdict: WAIT%' and content not like '%ABHINAV12%' = 1
-- A-N17 (G16): corrected in place, URL kept. Only the one article row is touched; the old text is in boi_backups first.
-- Removes the set tag from the title and SEO title, removes three paragraphs (a set price line with a discount code, a gift item, a buy verdict), and adds a dated correction at the end. The closing sign-off is kept.
update public.news_articles
set title = replace(title, ' (Set 2027)', ''),
    seo_title = replace(seo_title, ' (Set 2027)', ''),
    content = replace(
                replace(
                  replace(
                    content,
'Official Indian pricing hasn''t been announced yet. LEGO.in and Toycra are the stores to watch. Code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500. If this were officially sold in India, it would cost roughly the same as 18 months of Netflix Premium.

', ''),
'The 2027 Alpha Pen Pack, a 172-piece item, is not sold separately. It’s a gift with purchase tied to a spending threshold, so don''t expect to find it on shelves by itself. The full implications of this relocation are still unfolding, and more in-depth discussions are planned, so stay tuned for further updates.

', ''),
'**Verdict: WAIT** — check prices at LEGO.in and Toycra before pulling the trigger.

', '')
                || '

Corrected 19 December 2026: this is news about BrickLink, not a set. An earlier version carried a set tag, a price line, a gift item and a buy verdict that did not belong. We have removed them.'
where slug = 'bricklink-to-relocate-to-copenhagen-in-2027-set-2027'
  and title = 'Bricklink to Relocate to Copenhagen in 2027 (Set 2027)';
