-- boi:issue draft I-N17 (no issue number yet)
-- set_page_data: the related sets are the next four PRICED sets of the theme in set-number order, in a circle from this set,
-- instead of the four newest sets of the theme (most of which have no price, so the page hid them and showed nothing).
-- Starting point: supabase/migrations/20261222110000_set_page_data_enabled_stores.sql (the live definition). Every other
-- part of the function is unchanged. Rollback: supabase/rollbacks/20261226230000_set_page_data_priced_related.rollback.sql.
CREATE OR REPLACE FUNCTION public.set_page_data(p_set_number text, p_slug text) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH s AS (
    SELECT * FROM public.sets WHERE set_number = p_set_number LIMIT 1
  ),
  rel AS (
    -- Related sets: the next four PRICED, listed sets of the same theme in set-number order, in a circle from this set
    -- The set number is compared as 20-character zero-padded text, so 9 sorts before 10. A set that is not
    -- priced still gets the four priced sets that follow its number. Listed = not tier3 and not noindex_override.
    SELECT r.id, r.set_number, r.name, r.theme, r.year, r.pieces, r.image_url,
           r.age_range, r.lego_mrp_inr, r.mrp_verified
    FROM public.sets r, s
    WHERE s.theme IS NOT NULL AND s.theme <> ''
      AND r.theme = s.theme AND r.set_number <> s.set_number
      AND COALESCE(r.index_tier, '') <> 'tier3' AND NOT COALESCE(r.noindex_override, false)
      AND (
        EXISTS (
          SELECT 1 FROM public.store_prices sp JOIN public.stores st ON st.id = sp.store_id AND st.display_enabled
          WHERE sp.set_id = r.set_number AND sp.price_inr > 0)
        OR EXISTS (SELECT 1 FROM public.set_price_summary v WHERE v.set_id = r.set_number AND v.best_price_inr > 0)
      )
    ORDER BY (lpad(r.set_number, 20, '0') > lpad(s.set_number, 20, '0')) DESC, lpad(r.set_number, 20, '0')
    LIMIT 4
  ),
  pat AS (SELECT '%](/sets/' || p_slug || ')%' AS p)
  SELECT jsonb_build_object(
    'set', (
      SELECT to_jsonb(s) || jsonb_build_object('reviews', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'slug', rv.slug, 'rating', rv.rating, 'verdict', rv.verdict,
                 'youtube_url', rv.youtube_url, 'excerpt', rv.excerpt)
               ORDER BY rv.published_at DESC NULLS LAST)
        FROM public.reviews rv WHERE rv.set_id = s.id), '[]'::jsonb))
      FROM s
    ),
    'store_prices', coalesce((
      SELECT jsonb_agg(to_jsonb(sp) ORDER BY sp.store_id)
      FROM public.store_prices sp JOIN public.stores st ON st.id = sp.store_id AND st.display_enabled WHERE sp.set_id = p_set_number), '[]'::jsonb),
    'related', coalesce((SELECT jsonb_agg(to_jsonb(rel)) FROM rel), '[]'::jsonb),
    'related_prices', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'set_id', rp.set_id, 'price_inr', rp.price_inr, 'store_id', rp.store_id,
               'product_url', rp.product_url, 'in_stock', rp.in_stock, 'scraped_at', rp.scraped_at))
      FROM public.store_prices rp JOIN public.stores st ON st.id = rp.store_id AND st.display_enabled WHERE rp.set_id IN (SELECT set_number FROM rel)), '[]'::jsonb),
    'summary', (SELECT to_jsonb(v) FROM public.set_price_summary v WHERE v.set_id = p_set_number),
    'related_summaries', coalesce((
      SELECT jsonb_agg(to_jsonb(v))
      FROM public.set_price_summary v WHERE v.set_id IN (SELECT set_number FROM rel)), '[]'::jsonb),
    'coverage', jsonb_build_object(
      'news', coalesce((
        SELECT jsonb_agg(jsonb_build_object('slug', n.slug, 'title', n.title,
                                            'published_at', n.published_at, 'category', n.category))
        FROM public.news_articles n, pat WHERE n.content ILIKE pat.p), '[]'::jsonb),
      'guides', coalesce((
        SELECT jsonb_agg(jsonb_build_object('slug', g.slug, 'title', g.title, 'published_at', g.published_at))
        FROM public.guides g, pat WHERE g.content ILIKE pat.p), '[]'::jsonb),
      'reviews', coalesce((
        SELECT jsonb_agg(jsonb_build_object('slug', r2.slug, 'title', r2.title, 'published_at', r2.published_at))
        FROM public.reviews r2, pat WHERE r2.content ILIKE pat.p), '[]'::jsonb)
    )
  );
$$;
