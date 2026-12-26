-- boi:issue 1271
-- Hides the Skyline 76917 guide again. The row stays; nothing is deleted.
update public.guides set published_at = null where slug = 'lego-76917-nissan-skyline-india-price-retired-wait-or-buy' and published_at is not null;
