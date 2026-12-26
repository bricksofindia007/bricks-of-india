-- boi:issue 1264
-- Rollback for data fix 1264 (series 71046 to 71050).
-- Figures that the fix created are removed; figures that existed get their old series name and year back.
-- The before copy of the whole table is in boi_backups (boi:backup-tables). Use it if a figure name must go back too.
-- boi:backup-tables public.cmf_figures
-- boi:expect-before select count(*) from public.cmf_figures where series_set_number in ('71046', '71047', '71048', '71049', '71050') = 60
-- boi:expect-after select count(*) from public.cmf_figures where series_set_number in ('71046', '71047', '71048', '71049', '71050') = 22

-- 1. Absent before the fix: all of 71046, 71049, 71050, and the 71048 figures created in this run.
DELETE FROM public.cmf_figures WHERE series_set_number in ('71046', '71049', '71050');
DELETE FROM public.cmf_figures WHERE series_set_number = '71048' AND created_at >= '2026-12-26 00:00:00+00';
-- 2. Rows that existed: old series name and year.
UPDATE public.cmf_figures SET series_name = 'Series 26 Minifigures', year = 2024, updated_at = now() WHERE series_set_number = '71047';
UPDATE public.cmf_figures SET year = 2024, updated_at = now() WHERE series_set_number = '71048';
