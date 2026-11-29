# Rollback for data fix 1040-duplicate-reviews

The fix sets `published_at` to NULL on two review rows, and changes one title and seo_title. It is recorded in the
`data_fix_log` ledger under the name `1040-duplicate-reviews.sql`. Its job run copies `public.reviews` into `boi_backups`
first (the backup name is printed in the run log, as `backupName`).

To undo, in this order (staging first, then production in its own window):

1. Restore the two `published_at` values from the backup copy taken by that run:
   `update public.reviews r set published_at = b.published_at from boi_backups.<backup of reviews> b where b.id = r.id and r.slug in ('lego-sagrada-famlia-21065-worth-76400-2','lego-ideas-21373-downton-abbey-worth-33600') and r.published_at is null;`
2. Put the Downton title back:
   `update public.reviews set title = 'LEGO Ideas 21373 Downton Abbey: Worth the Wait?', seo_title = 'LEGO Ideas 21373 Downton Abbey: Worth the Wait?' where slug = 'lego-ideas-21373-downton-abbey-worth-the-wait' and title = 'LEGO Ideas 21373 Downton Abbey: Worth It?' and seo_title = 'LEGO Ideas 21373 Downton Abbey: Worth It?';`
3. Remove the ledger row: `delete from supabase_migrations.data_fix_log where name = '1040-duplicate-reviews.sql';`
4. Set `review_duplicate_redirects` back to false in config/review-redirect-switch.json and redeploy.

Step 1 needs the backup's table name, which the job log prints. Do not run it without that name.
