-- boi:issue 1260
-- Rollback for data fix 1260 (Shrek Series single figures, 71053).
-- Removes exactly the twelve rows that 1260 added, found by their figure numbers. Nothing else changes.
-- boi:backup-tables public.cmf_figures
-- boi:expect-before select count(*) from public.cmf_figures where figure_number in ('71053-1', '71053-2', '71053-3', '71053-4', '71053-5', '71053-6', '71053-7', '71053-8', '71053-9', '71053-10', '71053-11', '71053-12') and series_set_number = '71053' = 12
-- boi:expect-after select count(*) from public.cmf_figures where figure_number in ('71053-1', '71053-2', '71053-3', '71053-4', '71053-5', '71053-6', '71053-7', '71053-8', '71053-9', '71053-10', '71053-11', '71053-12') = 0

DELETE FROM public.cmf_figures
WHERE figure_number IN ('71053-1', '71053-2', '71053-3', '71053-4', '71053-5', '71053-6', '71053-7', '71053-8', '71053-9', '71053-10', '71053-11', '71053-12')
  AND series_set_number = '71053'
  AND series_name = 'Shrek Series';
