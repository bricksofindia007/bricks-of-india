-- Rollback for 1105-bricklink-article-correction. Run by hand, in one transaction, only when approved.
-- Restores the BrickLink article from the backup the fix took first: boi_backups.public__news_articles__<STAMP>.
-- Only that one row is touched (slug bricklink-to-relocate-to-copenhagen-in-2027-set-2027). Proof: the title is the old title again.
begin;
update public.news_articles n
set title = b.title,
    seo_title = b.seo_title,
    content = b.content
from boi_backups.public__news_articles__<STAMP> b
where b.id = n.id
  and n.slug = 'bricklink-to-relocate-to-copenhagen-in-2027-set-2027';
select count(*) = 1 as restored_old_title
from public.news_articles
where slug = 'bricklink-to-relocate-to-copenhagen-in-2027-set-2027'
  and title = 'Bricklink to Relocate to Copenhagen in 2027 (Set 2027)';
commit;
