-- Rollback for the data fix of this issue (not run by the job; run by hand only with approval).
begin;
update public.sets set name = 'Frog Suit' where set_number = '71051' and name = 'Animals Series 28';
update public.sets set name = 'Series 29 - Complete - All Sets', lego_mrp_inr = 400 where set_number = '71052' and name = 'Series 29' and lego_mrp_inr = 399;
update public.sets set name = 'Thelonious' where set_number = '71053' and name = 'Shrek Series';
commit;
