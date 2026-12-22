-- Rollback for 20261222100200_store_firstcry_hidden.sql (issue 333). Run only if no store_prices or price_history rows reference 'firstcry'.
DELETE FROM public.stores WHERE id = 'firstcry' AND display_enabled = false AND mrp_anchor_rank IS NULL;
