-- boi:issue 1260
-- boi:backup-tables public.cmf_figures
-- boi:expect-before select count(*) from public.cmf_figures where series_set_number = '71053' = 0
-- boi:expect-after select count(*) from public.cmf_figures where series_set_number = '71053' and series_name = 'Shrek Series' and year = 2026 = 12
-- Shrek Series (71053) single figures, 12 rows, from the catalogue the sync script reads (one read, 26 Dec 2026).
-- Columns as the script writes them. No price is written. Other series are not touched.
-- Rollback: docs/data-fix-rollbacks/1260-cmf-shrek-figures-rollback.sql
INSERT INTO public.cmf_figures (figure_number, series_set_number, name, image_url, series_name, year, figure_index)
VALUES
  ('71053-1', '71053', 'Thelonious', 'https://cdn.rebrickable.com/media/sets/71053-1/179305.jpg', 'Shrek Series', 2026, 1),
  ('71053-2', '71053', 'Puss in Boots', 'https://cdn.rebrickable.com/media/sets/71053-2/179306.jpg', 'Shrek Series', 2026, 2),
  ('71053-3', '71053', 'Gingy', 'https://cdn.rebrickable.com/media/sets/71053-3/179307.jpg', 'Shrek Series', 2026, 3),
  ('71053-4', '71053', 'Shrek', 'https://cdn.rebrickable.com/media/sets/71053-4/179308.jpg', 'Shrek Series', 2026, 4),
  ('71053-5', '71053', 'Dragon', 'https://cdn.rebrickable.com/media/sets/71053-5/179309.jpg', 'Shrek Series', 2026, 5),
  ('71053-6', '71053', 'Fiona and Donkey', 'https://cdn.rebrickable.com/media/sets/71053-6/179310.jpg', 'Shrek Series', 2026, 6),
  ('71053-7', '71053', 'Merlin', 'https://cdn.rebrickable.com/media/sets/71053-7/179311.jpg', 'Shrek Series', 2026, 7),
  ('71053-8', '71053', 'Pinocchio', 'https://cdn.rebrickable.com/media/sets/71053-8/179318.jpg', 'Shrek Series', 2026, 8),
  ('71053-9', '71053', 'Big Bad Wolf', 'https://cdn.rebrickable.com/media/sets/71053-9/179317.jpg', 'Shrek Series', 2026, 9),
  ('71053-10', '71053', 'Lord Farquaad', 'https://cdn.rebrickable.com/media/sets/71053-10/179314.jpg', 'Shrek Series', 2026, 10),
  ('71053-11', '71053', 'Fairy Godmother', 'https://cdn.rebrickable.com/media/sets/71053-11/179315.jpg', 'Shrek Series', 2026, 11),
  ('71053-12', '71053', 'Prince Charming', 'https://cdn.rebrickable.com/media/sets/71053-12/179316.jpg', 'Shrek Series', 2026, 12);
