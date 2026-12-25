-- boi:issue 1250
-- boi:backup-tables public.sets
-- boi:expect-before select count(*) from public.sets where (set_number = '71051' and name = 'Frog Suit') or (set_number = '71052' and name = 'Series 29 - Complete - All Sets' and lego_mrp_inr = 400) or (set_number = '71053' and name = 'Thelonious') = 3
-- boi:expect-after select count(*) from public.sets where (set_number = '71051' and name = 'Animals Series 28') or (set_number = '71052' and name = 'Series 29' and lego_mrp_inr = 399) or (set_number = '71053' and name = 'Shrek Series') = 3
-- Minifigure series names of 71051, 71052 and 71053 (approved by the owner), and the list price of 71052 from 400 to 399. The prices of 71051 and 71053 are not changed. Each row changes only if it still holds the value read before.
update public.sets set name = 'Animals Series 28' where set_number = '71051' and name = 'Frog Suit';
update public.sets set name = 'Series 29', lego_mrp_inr = 399 where set_number = '71052' and name = 'Series 29 - Complete - All Sets' and lego_mrp_inr = 400;
update public.sets set name = 'Shrek Series' where set_number = '71053' and name = 'Thelonious';
