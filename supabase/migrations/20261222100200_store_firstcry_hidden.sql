-- boi:issue 333
-- Registers FirstCry as a hidden store (display_enabled = false, no MRP anchor). Writes no prices.
-- anchor_policy is left NULL (Tier 2 only; not needed while mrp_anchor_rank is NULL).
-- price_precision 2: the shop shows paise.
INSERT INTO public.stores (id, name, site_url, display_enabled, affiliate_note, mrp_anchor_rank,
                           price_precision, scraper_kind, scraper_config)
VALUES ('firstcry', 'FirstCry', 'https://www.firstcry.com', false, NULL, NULL, 2, 'firstcry_html',
        '{"domain": "www.firstcry.com", "path": "/lego/0/0/354"}'::jsonb);
