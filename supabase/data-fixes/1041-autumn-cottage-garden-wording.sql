-- boi:issue 1041
-- boi:backup-tables public.reviews
-- boi:expect-before select count(*) from public.reviews where slug = 'lego-autumn-cottage-garden-11372-worth-8999' and position('Toycra has it listed at a much more palatable ₹8,999, which is a significant difference from LEGO.in''s ₹11,999.' in content) > 0 and position('The ₹8,999 price point feels much more in line with the set''s size and piece count.' in content) > 0 and position('The ₹11,999 price, on the other hand, feels like a stretch for what is essentially a diorama-style build.' in content) > 0 and position('If you can snag it at the ₹8,999 price point, it''s a good buy.' in content) > 0 and position('LEGO.in lists it for ₹11,999.' in content) > 0 and position('At review, it was priced at ₹8,999 on Toycra (₹11,999 on LEGO.in).' in content) > 0 = 1
-- boi:expect-after select count(*) from public.reviews where slug = 'lego-autumn-cottage-garden-11372-worth-8999' and position('Toycra has it listed at a much more palatable ₹8,999, which is a significant difference from LEGO.in''s ₹11,999 MRP.' in content) > 0 and position('The ₹8,999 Toycra price point feels much more in line with the set''s size and piece count.' in content) > 0 and position('The ₹11,999 MRP, on the other hand, feels like a stretch for what is essentially a diorama-style build.' in content) > 0 and position('If you can snag it at Toycra''s ₹8,999 price point, it''s a good buy.' in content) > 0 and position('LEGO.in lists it at the ₹11,999 MRP.' in content) > 0 and position('On 30 Sep 2026, it was priced at ₹8,999 on Toycra (₹11,999 on LEGO.in).' in content) > 0 = 1
-- Owner-approved wording change (final list, 27 Nov 2026). Six sentences on one review only. Each replacement first checks
-- that its before-sentence occurs exactly once; a mismatch stops the run and nothing is written. The title and every other
-- line stay as they are.
-- Rollback: docs/data-fix-rollbacks/1041-autumn-cottage-garden-wording-rollback.md.

DO $fix$
DECLARE
  c text;
BEGIN
  SELECT content INTO c FROM public.reviews WHERE slug = 'lego-autumn-cottage-garden-11372-worth-8999';
  IF c IS NULL THEN RAISE EXCEPTION '4f: review lego-autumn-cottage-garden-11372-worth-8999 not found; stopped'; END IF;

  -- F1
  IF (length(c) - length(replace(c, 'Toycra has it listed at a much more palatable ₹8,999, which is a significant difference from LEGO.in''s ₹11,999.', ''))) <> length('Toycra has it listed at a much more palatable ₹8,999, which is a significant difference from LEGO.in''s ₹11,999.') THEN RAISE EXCEPTION '4f F1: live sentence does not match exactly once; stopped'; END IF;
  c := replace(c, 'Toycra has it listed at a much more palatable ₹8,999, which is a significant difference from LEGO.in''s ₹11,999.', 'Toycra has it listed at a much more palatable ₹8,999, which is a significant difference from LEGO.in''s ₹11,999 MRP.');

  -- F2
  IF (length(c) - length(replace(c, 'The ₹8,999 price point feels much more in line with the set''s size and piece count.', ''))) <> length('The ₹8,999 price point feels much more in line with the set''s size and piece count.') THEN RAISE EXCEPTION '4f F2: live sentence does not match exactly once; stopped'; END IF;
  c := replace(c, 'The ₹8,999 price point feels much more in line with the set''s size and piece count.', 'The ₹8,999 Toycra price point feels much more in line with the set''s size and piece count.');

  -- F3
  IF (length(c) - length(replace(c, 'The ₹11,999 price, on the other hand, feels like a stretch for what is essentially a diorama-style build.', ''))) <> length('The ₹11,999 price, on the other hand, feels like a stretch for what is essentially a diorama-style build.') THEN RAISE EXCEPTION '4f F3: live sentence does not match exactly once; stopped'; END IF;
  c := replace(c, 'The ₹11,999 price, on the other hand, feels like a stretch for what is essentially a diorama-style build.', 'The ₹11,999 MRP, on the other hand, feels like a stretch for what is essentially a diorama-style build.');

  -- F4
  IF (length(c) - length(replace(c, 'If you can snag it at the ₹8,999 price point, it''s a good buy.', ''))) <> length('If you can snag it at the ₹8,999 price point, it''s a good buy.') THEN RAISE EXCEPTION '4f F4: live sentence does not match exactly once; stopped'; END IF;
  c := replace(c, 'If you can snag it at the ₹8,999 price point, it''s a good buy.', 'If you can snag it at Toycra''s ₹8,999 price point, it''s a good buy.');

  -- F5
  IF (length(c) - length(replace(c, 'LEGO.in lists it for ₹11,999.', ''))) <> length('LEGO.in lists it for ₹11,999.') THEN RAISE EXCEPTION '4f F5: live sentence does not match exactly once; stopped'; END IF;
  c := replace(c, 'LEGO.in lists it for ₹11,999.', 'LEGO.in lists it at the ₹11,999 MRP.');

  -- F6
  IF (length(c) - length(replace(c, 'At review, it was priced at ₹8,999 on Toycra (₹11,999 on LEGO.in).', ''))) <> length('At review, it was priced at ₹8,999 on Toycra (₹11,999 on LEGO.in).') THEN RAISE EXCEPTION '4f F6: live sentence does not match exactly once; stopped'; END IF;
  c := replace(c, 'At review, it was priced at ₹8,999 on Toycra (₹11,999 on LEGO.in).', 'On 30 Sep 2026, it was priced at ₹8,999 on Toycra (₹11,999 on LEGO.in).');

  UPDATE public.reviews SET content = c WHERE slug = 'lego-autumn-cottage-garden-11372-worth-8999';
END
$fix$;
