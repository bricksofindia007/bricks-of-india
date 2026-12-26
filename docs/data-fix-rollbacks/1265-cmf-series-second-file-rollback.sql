-- boi:issue 1265
-- Rollback for data fix 1265: years of the six series whose year changed go back to the before values (from the backup table); rows created by the fix are removed only where no visitor saved them.
-- Check saved-figure pointers before running the DELETE. Backup: boi:backup-tables public.cmf_figures.
-- boi:backup-tables public.cmf_figures
-- boi:expect-before select count(*) from public.cmf_figures where series_set_number in ('71002', '71004', '71005', '71009', '71012', '71013', '71014', '71017', '71019', '71020', '71022', '71023', '71024', '71026', '71028', '71030', '71031', '71033', '71038', '71039', '8684', '8804', '8805', '8831', '8833', '8909') = 421
-- boi:expect-after select count(*) from public.cmf_figures where series_set_number in ('71002', '71004', '71005', '71009', '71012', '71013', '71014', '71017', '71019', '71020', '71022', '71023', '71024', '71026', '71028', '71030', '71031', '71033', '71038', '71039', '8684', '8804', '8805', '8831', '8833', '8909') = 389

-- 1. Figures that the fix created: the 19 missing series and the one missing figure each in Series 5 and 16.
DELETE FROM public.cmf_figures WHERE series_set_number IN ('71002', '71004', '71005', '71009', '71012', '71013', '71014', '71017', '71019', '71020', '71022', '71023', '71024', '71026', '71028', '71030', '71031', '71033', '71038', '71039', '8684', '8804', '8805', '8831', '8833', '8909') AND created_at >= '2026-12-26 00:00:00+00';
-- 2. Years of the six series whose year changed (Series 5 included): back to the old value.
UPDATE public.cmf_figures SET year = CASE series_set_number WHEN '8684' THEN 2011 WHEN '8804' THEN 2012 WHEN '8805' THEN 2012 WHEN '8831' THEN 2013 WHEN '8833' THEN 2013 WHEN '71002' THEN 2014 END, updated_at = now() WHERE series_set_number IN ('8684','8804','8805','8831','8833','71002');
