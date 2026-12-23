-- boi:issue 1168
-- boi:backup-tables public.guides
-- boi:expect-before select count(*) from public.guides where slug in ('beginners-guide-lego-india-2026', 'best-lego-gifts-kids-india-2026', 'best-lego-marvel-sets-you-can-buy-in-india-right-now-2026', 'best-lego-sets-for-adults-india-2026', 'best-lego-sets-for-teenagers-in-india-2026-technic-speed-cha', 'best-lego-sets-under-1000-in-india-2026-the-budget-brick-hun', 'best-lego-sets-under-10000-in-india-2026', 'best-lego-sets-under-2000-india-2026', 'best-lego-sets-under-5000-india-2026', 'best-lego-star-wars-sets-india-2026', 'best-lego-technic-sets-india-2026', 'building-a-lego-display-shelf-on-a-budget-in-india', 'find-discontinued-lego-sets-india-2026', 'history-of-lego-in-india', 'how-to-buy-lego-india', 'how-to-store-display-lego-india', 'how-to-store-lego-collection-india', 'is-lego-worth-the-price-india', 'lego-creator-3-in-1-india-2026', 'lego-duplo-vs-lego-classic-which-bricks-are-right-for-your-t', 'lego-for-kids-vs-adults-india', 'lego-resale-market-india', 'lego-rewards-india-2026', 'lego-themes-explained-india', 'lego-vs-chinese-clones-india', 'lego-vs-fake-lego-how-to-spot-knockoff-india', 'new-lego-sets-india-2026-complete-list', 'what-is-lego-beginners-guide-india', 'where-to-buy-lego-india-2026') and answer_question is null = 29
-- boi:expect-after select count(*) from public.guides where slug in ('beginners-guide-lego-india-2026', 'best-lego-gifts-kids-india-2026', 'best-lego-marvel-sets-you-can-buy-in-india-right-now-2026', 'best-lego-sets-for-adults-india-2026', 'best-lego-sets-for-teenagers-in-india-2026-technic-speed-cha', 'best-lego-sets-under-1000-in-india-2026-the-budget-brick-hun', 'best-lego-sets-under-10000-in-india-2026', 'best-lego-sets-under-2000-india-2026', 'best-lego-sets-under-5000-india-2026', 'best-lego-star-wars-sets-india-2026', 'best-lego-technic-sets-india-2026', 'building-a-lego-display-shelf-on-a-budget-in-india', 'find-discontinued-lego-sets-india-2026', 'history-of-lego-in-india', 'how-to-buy-lego-india', 'how-to-store-display-lego-india', 'how-to-store-lego-collection-india', 'is-lego-worth-the-price-india', 'lego-creator-3-in-1-india-2026', 'lego-duplo-vs-lego-classic-which-bricks-are-right-for-your-t', 'lego-for-kids-vs-adults-india', 'lego-resale-market-india', 'lego-rewards-india-2026', 'lego-themes-explained-india', 'lego-vs-chinese-clones-india', 'lego-vs-fake-lego-how-to-spot-knockoff-india', 'new-lego-sets-india-2026-complete-list', 'what-is-lego-beginners-guide-india', 'where-to-buy-lego-india-2026') and answer_question is not null = 29
-- Guide answers and corrections: 15 guides are corrected in place, and 29 guides get a short answer.
-- Each text change is guarded: the run stops unless the old text is found exactly once in its guide at that point.
-- Rollback: docs/data-fix-rollbacks/1168-guide-answers-and-corrections-rollback.sql

-- 1. Text corrections, in order
-- edit 1
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$import duties, GST (18% on toys), and retailer margins$m$, ''))) / length($m$import duties, GST (18% on toys), and retailer margins$m$) FROM public.guides WHERE slug = 'where-to-buy-lego-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide where-to-buy-lego-india-2026: edit 1 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$import duties, GST (18% on toys), and retailer margins$m$, $r$import duties, GST and retailer margins$r$) WHERE slug = 'where-to-buy-lego-india-2026';
END $g$;

-- edit 2
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Use Rebrickable.com or BrickLink to catalogue your collection.$m$, ''))) / length($m$Use Rebrickable.com or BrickLink to catalogue your collection.$m$) FROM public.guides WHERE slug = 'how-to-store-lego-collection-india') <> 1 THEN
    RAISE EXCEPTION 'guide how-to-store-lego-collection-india: edit 2 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Use Rebrickable.com or BrickLink to catalogue your collection.$m$, $r$Use Rebrickable.com to catalogue your collection.$r$) WHERE slug = 'how-to-store-lego-collection-india';
END $g$;

-- edit 3
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Bricklink can generate piece images for labels.$m$, ''))) / length($m$Bricklink can generate piece images for labels.$m$) FROM public.guides WHERE slug = 'how-to-store-lego-collection-india') <> 1 THEN
    RAISE EXCEPTION 'guide how-to-store-lego-collection-india: edit 3 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Bricklink can generate piece images for labels.$m$, $r$A quick phone photo of what's inside does the job.$r$) WHERE slug = 'how-to-store-lego-collection-india';
END $g$;

-- edit 4
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$BrickLink (bricklink.com)$m$, ''))) / length($m$BrickLink (bricklink.com)$m$) FROM public.guides WHERE slug = 'find-discontinued-lego-sets-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide find-discontinued-lego-sets-india-2026: edit 4 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$BrickLink (bricklink.com)$m$, $r$BrickOwl (brickowl.com)$r$) WHERE slug = 'find-discontinued-lego-sets-india-2026';
END $g$;

-- edit 5
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$BrickLink is the global marketplace for LEGO®. Sellers list complete sets, individual pieces, minifigures, instructions, and original boxes. International shipping to India exists but can be expensive. Look for verified sellers with high feedback scores.$m$, ''))) / length($m$BrickLink is the global marketplace for LEGO®. Sellers list complete sets, individual pieces, minifigures, instructions, and original boxes. International shipping to India exists but can be expensive. Look for verified sellers with high feedback scores.$m$) FROM public.guides WHERE slug = 'find-discontinued-lego-sets-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide find-discontinued-lego-sets-india-2026: edit 5 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$BrickLink is the global marketplace for LEGO®. Sellers list complete sets, individual pieces, minifigures, instructions, and original boxes. International shipping to India exists but can be expensive. Look for verified sellers with high feedback scores.$m$, $r$BrickLink used to be the first stop for retired sets, but its marketplace closed in India in January 2026. BrickOwl is the main alternative: sellers around the world list complete sets, pieces, minifigures and instructions. Not every seller ships to India, so check before you fall in love. Look for high feedback scores.$r$) WHERE slug = 'find-discontinued-lego-sets-india-2026';
END $g$;

-- edit 6
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$For rare, expensive retired sets, BrickLink is often the only option.$m$, ''))) / length($m$For rare, expensive retired sets, BrickLink is often the only option.$m$) FROM public.guides WHERE slug = 'find-discontinued-lego-sets-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide find-discontinued-lego-sets-india-2026: edit 6 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$For rare, expensive retired sets, BrickLink is often the only option.$m$, $r$For rare, expensive retired sets, buying from abroad is often the only option. Add shipping and customs duty before you decide it's a bargain.$r$) WHERE slug = 'find-discontinued-lego-sets-india-2026';
END $g$;

-- edit 7
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$and BrickLink (international shipping)$m$, ''))) / length($m$and BrickLink (international shipping)$m$) FROM public.guides WHERE slug = 'find-discontinued-lego-sets-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide find-discontinued-lego-sets-india-2026: edit 7 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$and BrickLink (international shipping)$m$, $r$and BrickOwl (if the seller ships to India)$r$) WHERE slug = 'find-discontinued-lego-sets-india-2026';
END $g$;

-- edit 8
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Check BrickLink's average sold price (in USD, then convert) for a fair reference.$m$, ''))) / length($m$Check BrickLink's average sold price (in USD, then convert) for a fair reference.$m$) FROM public.guides WHERE slug = 'find-discontinued-lego-sets-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide find-discontinued-lego-sets-india-2026: edit 8 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Check BrickLink's average sold price (in USD, then convert) for a fair reference.$m$, $r$Compare several listings for the same set number before you agree a price.$r$) WHERE slug = 'find-discontinued-lego-sets-india-2026';
END $g$;

-- edit 9
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$on Rebrickable or BrickLink$m$, ''))) / length($m$on Rebrickable or BrickLink$m$) FROM public.guides WHERE slug = 'find-discontinued-lego-sets-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide find-discontinued-lego-sets-india-2026: edit 9 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$on Rebrickable or BrickLink$m$, $r$on Rebrickable$r$) WHERE slug = 'find-discontinued-lego-sets-india-2026';
END $g$;

-- edit 10
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Q: Are BrickLink sellers reliable for shipping to India?$m$, ''))) / length($m$Q: Are BrickLink sellers reliable for shipping to India?$m$) FROM public.guides WHERE slug = 'find-discontinued-lego-sets-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide find-discontinued-lego-sets-india-2026: edit 10 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Q: Are BrickLink sellers reliable for shipping to India?$m$, $r$Q: Can I buy retired LEGO® sets from abroad?$r$) WHERE slug = 'find-discontinued-lego-sets-india-2026';
END $g$;

-- edit 11
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$A: Generally yes for established sellers with high feedback. Check if they ship to India before purchasing, as some don't. Customs duties may apply on import.$m$, ''))) / length($m$A: Generally yes for established sellers with high feedback. Check if they ship to India before purchasing, as some don't. Customs duties may apply on import.$m$) FROM public.guides WHERE slug = 'find-discontinued-lego-sets-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide find-discontinued-lego-sets-india-2026: edit 11 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$A: Generally yes for established sellers with high feedback. Check if they ship to India before purchasing, as some don't. Customs duties may apply on import.$m$, $r$A: Yes, if the seller ships to India. Check the feedback score, ask for the shipping cost, and remember customs duty may be added on import.$r$) WHERE slug = 'find-discontinued-lego-sets-india-2026';
END $g$;

-- edit 12
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Yes, via BrickLink's "Wanted List" feature or by buying individual bags from other sellers. This is called "BrickLinking" a set and is common for rare or expensive sets.$m$, ''))) / length($m$Yes, via BrickLink's "Wanted List" feature or by buying individual bags from other sellers. This is called "BrickLinking" a set and is common for rare or expensive sets.$m$) FROM public.guides WHERE slug = 'find-discontinued-lego-sets-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide find-discontinued-lego-sets-india-2026: edit 12 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Yes, via BrickLink's "Wanted List" feature or by buying individual bags from other sellers. This is called "BrickLinking" a set and is common for rare or expensive sets.$m$, $r$Yes. Look up the parts list on Rebrickable, then buy the pieces from sellers who ship to India. It takes patience, and it is common for rare or expensive sets.$r$) WHERE slug = 'find-discontinued-lego-sets-india-2026';
END $g$;

-- edit 13
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$A: DUPLO from age 4 (large bricks, safe for small children). Standard LEGO® from age 6 (small pieces, choking hazard below 3 years old).$m$, ''))) / length($m$A: DUPLO from age 4 (large bricks, safe for small children). Standard LEGO® from age 6 (small pieces, choking hazard below 3 years old).$m$) FROM public.guides WHERE slug = 'best-lego-gifts-kids-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide best-lego-gifts-kids-india-2026: edit 13 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$A: DUPLO from age 4 (large bricks, safe for small children). Standard LEGO® from age 6 (small pieces, choking hazard below 3 years old).$m$, $r$A: DUPLO from about 18 months (large bricks, made for small hands). Regular LEGO® from about age 4. Keep small pieces away from children under 3.$r$) WHERE slug = 'best-lego-gifts-kids-india-2026';
END $g$;

-- edit 14
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Three stores worth knowing:$m$, ''))) / length($m$Three stores worth knowing:$m$) FROM public.guides WHERE slug = 'what-is-lego-beginners-guide-india') <> 1 THEN
    RAISE EXCEPTION 'guide what-is-lego-beginners-guide-india: edit 14 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Three stores worth knowing:$m$, $r$Two stores worth knowing:$r$) WHERE slug = 'what-is-lego-beginners-guide-india';
END $g$;

-- edit 15
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$minimum order ₹500), LEGO.in$m$, ''))) / length($m$minimum order ₹500), LEGO.in$m$) FROM public.guides WHERE slug = 'what-is-lego-beginners-guide-india') <> 1 THEN
    RAISE EXCEPTION 'guide what-is-lego-beginners-guide-india: edit 15 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$minimum order ₹500), LEGO.in$m$, $r$minimum order ₹500) and LEGO.in$r$) WHERE slug = 'what-is-lego-beginners-guide-india';
END $g$;

-- edit 16
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$The three stores worth knowing$m$, ''))) / length($m$The three stores worth knowing$m$) FROM public.guides WHERE slug = 'how-to-buy-lego-india') <> 1 THEN
    RAISE EXCEPTION 'guide how-to-buy-lego-india: edit 16 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$The three stores worth knowing$m$, $r$The two stores worth knowing$r$) WHERE slug = 'how-to-buy-lego-india';
END $g$;

-- edit 17
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$the most price-competitive of the three for most sets$m$, ''))) / length($m$the most price-competitive of the three for most sets$m$) FROM public.guides WHERE slug = 'how-to-buy-lego-india') <> 1 THEN
    RAISE EXCEPTION 'guide how-to-buy-lego-india: edit 17 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$the most price-competitive of the three for most sets$m$, $r$often the more price-competitive of the two$r$) WHERE slug = 'how-to-buy-lego-india';
END $g$;

-- edit 18 (paragraph and its blank line removed)
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Toycra tends to price at or near MRP. Useful as a reference point and sometimes the only store with stock on older or less common sets.

$m$, ''))) / length($m$Toycra tends to price at or near MRP. Useful as a reference point and sometimes the only store with stock on older or less common sets.

$m$) FROM public.guides WHERE slug = 'how-to-buy-lego-india') <> 1 THEN
    RAISE EXCEPTION 'guide how-to-buy-lego-india: edit 18 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Toycra tends to price at or near MRP. Useful as a reference point and sometimes the only store with stock on older or less common sets.

$m$, $r$$r$) WHERE slug = 'how-to-buy-lego-india';
END $g$;

-- edit 19
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Three stores. Check all three before buying$m$, ''))) / length($m$Three stores. Check all three before buying$m$) FROM public.guides WHERE slug = 'how-to-buy-lego-india') <> 1 THEN
    RAISE EXCEPTION 'guide how-to-buy-lego-india: edit 19 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Three stores. Check all three before buying$m$, $r$Two stores. Check both before buying$r$) WHERE slug = 'how-to-buy-lego-india';
END $g$;

-- edit 20
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$stick to the three stores above$m$, ''))) / length($m$stick to the three stores above$m$) FROM public.guides WHERE slug = 'how-to-buy-lego-india') <> 1 THEN
    RAISE EXCEPTION 'guide how-to-buy-lego-india: edit 20 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$stick to the three stores above$m$, $r$stick to the two stores above$r$) WHERE slug = 'how-to-buy-lego-india';
END $g$;

-- edit 21
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$New sets typically arrive in Indian stores 4–6 weeks after global launch. If you are seeing a set announced online and cannot find it in India yet, wait. It is coming.$m$, ''))) / length($m$New sets typically arrive in Indian stores 4–6 weeks after global launch. If you are seeing a set announced online and cannot find it in India yet, wait. It is coming.$m$) FROM public.guides WHERE slug = 'how-to-buy-lego-india') <> 1 THEN
    RAISE EXCEPTION 'guide how-to-buy-lego-india: edit 21 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$New sets typically arrive in Indian stores 4–6 weeks after global launch. If you are seeing a set announced online and cannot find it in India yet, wait. It is coming.$m$, $r$New sets usually reach Indian stores some time after the global launch, and there is no fixed gap. If you are seeing a set announced online and cannot find it in India yet, give it time.$r$) WHERE slug = 'how-to-buy-lego-india';
END $g$;

-- edit 22
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$All three store prices on one page$m$, ''))) / length($m$All three store prices on one page$m$) FROM public.guides WHERE slug = 'how-to-buy-lego-india') <> 1 THEN
    RAISE EXCEPTION 'guide how-to-buy-lego-india: edit 22 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$All three store prices on one page$m$, $r$Both store prices on one page$r$) WHERE slug = 'how-to-buy-lego-india';
END $g$;

-- edit 23
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Major sets typically arrive 1-3 months after global launch. Smaller sets sometimes arrive later or not at all.$m$, ''))) / length($m$Major sets typically arrive 1-3 months after global launch. Smaller sets sometimes arrive later or not at all.$m$) FROM public.guides WHERE slug = 'new-lego-sets-india-2026-complete-list') <> 1 THEN
    RAISE EXCEPTION 'guide new-lego-sets-india-2026-complete-list: edit 23 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Major sets typically arrive 1-3 months after global launch. Smaller sets sometimes arrive later or not at all.$m$, $r$Some arrive close to the global launch, some take months, and some never turn up.$r$) WHERE slug = 'new-lego-sets-india-2026-complete-list';
END $g$;

-- edit 24
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Major sets typically launch in India 1-3 months after global release.$m$, ''))) / length($m$Major sets typically launch in India 1-3 months after global release.$m$) FROM public.guides WHERE slug = 'new-lego-sets-india-2026-complete-list') <> 1 THEN
    RAISE EXCEPTION 'guide new-lego-sets-india-2026-complete-list: edit 24 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Major sets typically launch in India 1-3 months after global release.$m$, $r$There is no fixed gap. Some sets arrive close to the global release and some take months.$r$) WHERE slug = 'new-lego-sets-india-2026-complete-list';
END $g$;

-- edit 25
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$was acquired by LEGO and shut down operations in India in early 2025$m$, ''))) / length($m$was acquired by LEGO and shut down operations in India in early 2025$m$) FROM public.guides WHERE slug = 'lego-resale-market-india') <> 1 THEN
    RAISE EXCEPTION 'guide lego-resale-market-india: edit 25 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$was acquired by LEGO and shut down operations in India in early 2025$m$, $r$was bought by LEGO and closed its marketplace in India in January 2026$r$) WHERE slug = 'lego-resale-market-india';
END $g$;

-- edit 26
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$One certified store is a beginning, not an arrival. LEGO's stated target is 50 stores across India by 2030 — an aggressive expansion plan that would put certified retail within reach of consumers in every major Indian city.$m$, ''))) / length($m$One certified store is a beginning, not an arrival. LEGO's stated target is 50 stores across India by 2030 — an aggressive expansion plan that would put certified retail within reach of consumers in every major Indian city.$m$) FROM public.guides WHERE slug = 'history-of-lego-in-india') <> 1 THEN
    RAISE EXCEPTION 'guide history-of-lego-in-india: edit 26 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$One certified store is a beginning, not an arrival. LEGO's stated target is 50 stores across India by 2030 — an aggressive expansion plan that would put certified retail within reach of consumers in every major Indian city.$m$, $r$The first store was a beginning, not an arrival. Bengaluru, Chennai, Mumbai, Hyderabad and Delhi have certified stores now too. LEGO's stated target is 50 stores across India by 2030 — an aggressive expansion plan that would put certified retail within reach of consumers in every major Indian city.$r$) WHERE slug = 'history-of-lego-in-india';
END $g$;

-- edit 27
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$The catalogue is still subject to the 4–6 week lag from global launches.$m$, ''))) / length($m$The catalogue is still subject to the 4–6 week lag from global launches.$m$) FROM public.guides WHERE slug = 'history-of-lego-in-india') <> 1 THEN
    RAISE EXCEPTION 'guide history-of-lego-in-india: edit 27 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$The catalogue is still subject to the 4–6 week lag from global launches.$m$, $r$New sets still tend to arrive after the global launch.$r$) WHERE slug = 'history-of-lego-in-india';
END $g$;

-- edit 28
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$roughly four times the size of standard LEGO bricks$m$, ''))) / length($m$roughly four times the size of standard LEGO bricks$m$) FROM public.guides WHERE slug = 'lego-duplo-vs-lego-classic-which-bricks-are-right-for-your-t') <> 1 THEN
    RAISE EXCEPTION 'guide lego-duplo-vs-lego-classic-which-bricks-are-right-for-your-t: edit 28 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$roughly four times the size of standard LEGO bricks$m$, $r$twice as long, wide and tall as standard LEGO bricks$r$) WHERE slug = 'lego-duplo-vs-lego-classic-which-bricks-are-right-for-your-t';
END $g$;

-- edit 29
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$though availability can sometimes lag 4–6 weeks behind global launches$m$, ''))) / length($m$though availability can sometimes lag 4–6 weeks behind global launches$m$) FROM public.guides WHERE slug = 'lego-duplo-vs-lego-classic-which-bricks-are-right-for-your-t') <> 1 THEN
    RAISE EXCEPTION 'guide lego-duplo-vs-lego-classic-which-bricks-are-right-for-your-t: edit 29 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$though availability can sometimes lag 4–6 weeks behind global launches$m$, $r$though new sets can take a while to reach India$r$) WHERE slug = 'lego-duplo-vs-lego-classic-which-bricks-are-right-for-your-t';
END $g$;

-- edit 30
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$These sets often have a 4–6 week lag in India after their global launch.$m$, ''))) / length($m$These sets often have a 4–6 week lag in India after their global launch.$m$) FROM public.guides WHERE slug = 'best-lego-sets-for-teenagers-in-india-2026-technic-speed-cha') <> 1 THEN
    RAISE EXCEPTION 'guide best-lego-sets-for-teenagers-in-india-2026-technic-speed-cha: edit 30 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$These sets often have a 4–6 week lag in India after their global launch.$m$, $r$New sets can take a while to reach India after their global launch.$r$) WHERE slug = 'best-lego-sets-for-teenagers-in-india-2026-technic-speed-cha';
END $g$;

-- edit 31
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Official Indian pricing for specific shelving materials hasn't been announced yet. LEGO.in and Toycra are the stores to watch for LEGO sets themselves, though for shelving, Amazon India and Flipkart will likely offer the best prices. Expect a 4–6 week lag from global launch for new LEGO releases. Building your own display shelf on a budget is like finding a rare minifigure in a bulk bin – a satisfying win.$m$, ''))) / length($m$Official Indian pricing for specific shelving materials hasn't been announced yet. LEGO.in and Toycra are the stores to watch for LEGO sets themselves, though for shelving, Amazon India and Flipkart will likely offer the best prices. Expect a 4–6 week lag from global launch for new LEGO releases. Building your own display shelf on a budget is like finding a rare minifigure in a bulk bin – a satisfying win.$m$) FROM public.guides WHERE slug = 'building-a-lego-display-shelf-on-a-budget-in-india') <> 1 THEN
    RAISE EXCEPTION 'guide building-a-lego-display-shelf-on-a-budget-in-india: edit 31 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Official Indian pricing for specific shelving materials hasn't been announced yet. LEGO.in and Toycra are the stores to watch for LEGO sets themselves, though for shelving, Amazon India and Flipkart will likely offer the best prices. Expect a 4–6 week lag from global launch for new LEGO releases. Building your own display shelf on a budget is like finding a rare minifigure in a bulk bin – a satisfying win.$m$, $r$For sets, compare Toycra and LEGO.in. For shelving, your local hardware shop, Amazon India and Flipkart are the places to look. Building your own display shelf on a budget is like finding a rare minifigure in a bulk bin – a satisfying win.$r$) WHERE slug = 'building-a-lego-display-shelf-on-a-budget-in-india';
END $g$;

-- edit 32
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$The source material hints at a 2026 outlook for LEGO releases, and while specific set numbers aren't detailed here, the theme is clear: plan your purchases. We’ll touch on themes like Star Wars, Technic, and even the value proposition of multi-build sets, all within this budget-friendly bracket.$m$, ''))) / length($m$The source material hints at a 2026 outlook for LEGO releases, and while specific set numbers aren't detailed here, the theme is clear: plan your purchases. We’ll touch on themes like Star Wars, Technic, and even the value proposition of multi-build sets, all within this budget-friendly bracket.$m$) FROM public.guides WHERE slug = 'best-lego-sets-under-10000-in-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide best-lego-sets-under-10000-in-india-2026: edit 32 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$The source material hints at a 2026 outlook for LEGO releases, and while specific set numbers aren't detailed here, the theme is clear: plan your purchases. We’ll touch on themes like Star Wars, Technic, and even the value proposition of multi-build sets, all within this budget-friendly bracket.$m$, $r$The theme is clear: plan your purchases.$r$) WHERE slug = 'best-lego-sets-under-10000-in-india-2026';
END $g$;

-- edit 33
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$The source mentions a loyalty program, which can be somewhat complicated in India. While details aren't provided, it's worth keeping an eye on official channels and retailer promotions. Furthermore, the idea of retired sets is a perennial concern for collectors. While this guide focuses on currently available sets, the secondary market, though not discussed here, is a factor for those seeking older items – but that’s a different kind of wallet-draining adventure.$m$, ''))) / length($m$The source mentions a loyalty program, which can be somewhat complicated in India. While details aren't provided, it's worth keeping an eye on official channels and retailer promotions. Furthermore, the idea of retired sets is a perennial concern for collectors. While this guide focuses on currently available sets, the secondary market, though not discussed here, is a factor for those seeking older items – but that’s a different kind of wallet-draining adventure.$m$) FROM public.guides WHERE slug = 'best-lego-sets-under-10000-in-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide best-lego-sets-under-10000-in-india-2026: edit 33 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$The source mentions a loyalty program, which can be somewhat complicated in India. While details aren't provided, it's worth keeping an eye on official channels and retailer promotions. Furthermore, the idea of retired sets is a perennial concern for collectors. While this guide focuses on currently available sets, the secondary market, though not discussed here, is a factor for those seeking older items – but that’s a different kind of wallet-draining adventure.$m$, $r$So, names. Four sets under ₹10,000 at full price that earned a Buy in our reviews. Woodland Mushrooms (11505, 806 pieces) looks like something you foraged and will not need watering. The Charles Leclerc Ferrari Helmet (43014, 886 pieces) is for the F1 fan who already owns the cap. The Vintage Steam Train (60511) is the one the children will actually play with. And the Creative Build-and-Play Box (11044, 750 pieces) is a big box of possibilities, most of which will end up under the sofa.$r$) WHERE slug = 'best-lego-sets-under-10000-in-india-2026';
END $g$;

-- edit 34
DO $g$ BEGIN
  IF (SELECT (length(content) - length(replace(content, $m$Given the absence of specific set numbers and official Indian pricing in the source, we'll estimate based on common USD retail prices for sets typically falling under the ₹10,000 mark. Keep an eye on Toycra and LEGO.in for actual availability and pricing, which usually sees a 4–6 week lag from global launch.$m$, ''))) / length($m$Given the absence of specific set numbers and official Indian pricing in the source, we'll estimate based on common USD retail prices for sets typically falling under the ₹10,000 mark. Keep an eye on Toycra and LEGO.in for actual availability and pricing, which usually sees a 4–6 week lag from global launch.$m$) FROM public.guides WHERE slug = 'best-lego-sets-under-10000-in-india-2026') <> 1 THEN
    RAISE EXCEPTION 'guide best-lego-sets-under-10000-in-india-2026: edit 34 old text not found exactly once; run stopped';
  END IF;
  UPDATE public.guides SET content = replace(content, $m$Given the absence of specific set numbers and official Indian pricing in the source, we'll estimate based on common USD retail prices for sets typically falling under the ₹10,000 mark. Keep an eye on Toycra and LEGO.in for actual availability and pricing, which usually sees a 4–6 week lag from global launch.$m$, $r$Prices move, so check Toycra and LEGO.in on the set page before you buy. The best set under ₹10,000 is still the one you didn't overpay for.$r$) WHERE slug = 'best-lego-sets-under-10000-in-india-2026';
END $g$;

-- 2. Full texts (replace the whole content)
UPDATE public.guides SET content = $c$LEGO® used to call it VIP. Now it's LEGO® Insiders, and it's free to join. You earn points when you buy, then swap them for rewards.

In India, there's a catch.

## The catch

India isn't on LEGO®'s list of places where Insiders points work in store. The LEGO® Certified Stores here are run by Ample, not by LEGO® itself, and they have their own scheme.

## What works in India instead

It's called the Brickhouse Fan Club. Full-price sets earn 3% of the pre-tax value in points, and discounted sets earn up to 1.5%. One point is worth ₹1, and points can cover up to half of a bill. They work at the LEGO® Certified Stores. They don't work on LEGO.in or other marketplaces.

## The better deal for most people

Honestly: use ABHINAV12 at Toycra. 12% off full-price sets, minimum order ₹500, right now, beats 3% back later. Points are nice. Money you never spent is nicer.

## FAQ

Q: Is it worth joining the Brickhouse Fan Club?

A: If you already shop at a LEGO® Certified Store, yes. Just don't pay more for a set to earn points on it.

Q: Can I use LEGO® points at Toycra?

A: No. Toycra has its own prices and offers. Use code ABHINAV12 there instead.

Q: Which saves more, points or the code?

A: On a full-price set at Toycra, the code. 12% off today is worth more than 3% back next time.

On that bombshell, bubyee.$c$ WHERE slug = 'lego-rewards-india-2026';

UPDATE public.guides SET content = $c$The wallet screamed. The wallet wailed. The wallet, frankly, threatened to leave. Because LEGO Marvel sets, let's be honest, can do that to you. We are talking about some serious cash for plastic bricks, even when they are as cool as Iron Man's armour or Captain America's shield.

So here is the short version. We have reviewed a stack of Marvel sets, and most of them are good builds at the wrong price. One is a clear yes. The rest are waiting for a sale, and so should you.

## The one to buy

**Miles Morales Mech vs. Spider-Man 2099 (76337, 135 pieces).** Small, cheap, and two Spider-Men in one box. It costs less than a family pizza night and lasts considerably longer. Our verdict: Buy.

## Worth having, worth waiting for

**Avengers Tower (76269, 5,202 pieces).** The big one. It will dominate your living room and possibly your marriage. Our verdict: Wait. At this size, even a modest discount is real money.

**S.H.I.E.L.D. Helicarrier (76354, 3,057 pieces).** A flying aircraft carrier, minus the flying. Our verdict: Wait.

**Iron Man Mark 3 Collectors' Edition (76344, 1,297 pieces).** Built for a shelf, and it knows it. Our verdict: Wait.

**The Fantastic Four H.E.R.B.I.E. (76339, 747 pieces).** A small robot with a not-so-small price. Our verdict: Wait.

## The one to skip

**Spider-Man vs. Hulk Epic Clash (76350, 534 pieces).** Our verdict: Avoid. The Hulk isn't the only one who gets angry at that price.

## How to buy Marvel LEGO without regret

Search the set number, not the name, and compare LEGO.in and Toycra before you pay. Code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500. If a set you want is at Wait, watch its price on our set page and pounce when it drops.

On that bombshell, it's time to say goodbye. I'll see you on the next one. Bubyee.

**Verdict: WAIT** — unless it's Miles Morales. He's fine.$c$ WHERE slug = 'best-lego-marvel-sets-you-can-buy-in-india-right-now-2026';

-- 3. Short answers (fill empty answer columns)
UPDATE public.guides SET answer_question = $q$Where should I buy LEGO in India?$q$, answer_text = $t$Buy from Toycra or LEGO.in, and check both before you pay. LEGO.in is run by Ample, the company behind India's LEGO Certified Stores. Toycra is an established toy shop with regular discounts. The same set can differ by thousands of rupees between them on the same day. Your wallet deserves a second opinion.$t$ WHERE slug = 'where-to-buy-lego-india-2026';
UPDATE public.guides SET answer_question = $q$Which LEGO set under ₹2,000 is worth buying in India?$q$, answer_text = $t$Our pick is Miles Morales Mech vs. Spider-Man 2099 (76337): 135 pieces and a Buy verdict in our review. Want to spend even less? Lloyd's Dragon Mech Battle Pack (71862) earned a Buy too. Both come in under ₹2,000 at full price, no sale needed. Small box, no remortgage.$t$ WHERE slug = 'best-lego-sets-under-2000-india-2026';
UPDATE public.guides SET answer_question = $q$Which LEGO set under ₹5,000 is best in India?$q$, answer_text = $t$For car fans, the Ferrari SF90 XX Stradale (77254, 339 pieces). For everyone else, the Creative Flower Shop (42693, 377 pieces). Both earned a Buy from us, and both come in under ₹5,000 at full price. No sale needed, no begging at the counter. The only Ferrari your accountant will approve.$t$ WHERE slug = 'best-lego-sets-under-5000-india-2026';
UPDATE public.guides SET answer_question = $q$Which LEGO Technic set is best in India?$q$, answer_text = $t$If the budget is big, the McLaren P1 (42172, 3,893 pieces). A step down, the Ducati Panigale V4 S (42202, 1,603 pieces). Both earned a Buy in our reviews. Just curious? Mighty Machines Series 1 (42233) is the pocket-money way in. Gears included, garage not required.$t$ WHERE slug = 'best-lego-technic-sets-india-2026';
UPDATE public.guides SET answer_question = $q$How can I tell if a LEGO set is fake?$q$, answer_text = $t$Look at the studs. Genuine LEGO bricks have the LEGO name moulded on them; blank studs mean it isn't LEGO. Before you buy, watch for a misspelt set name, blurry box pictures, a missing set number and a price that seems too good. If the deal looks like magic, the bricks will probably disappear too.$t$ WHERE slug = 'lego-vs-fake-lego-how-to-spot-knockoff-india';
UPDATE public.guides SET answer_question = $q$Which LEGO sets are best for adults in India?$q$, answer_text = $t$Three that earned a Buy in our reviews: the Eiffel Tower (10307, 10,001 pieces), Concorde (10318, 2,083 pieces) and The Milky Way Galaxy (31212, 3,091 pieces). Want something smaller for a shelf? Woodland Mushrooms (11505, 806 pieces). That one earned a Buy as well. Growing up remains optional.$t$ WHERE slug = 'best-lego-sets-for-adults-india-2026';
UPDATE public.guides SET answer_question = $q$What is the best way to store loose LEGO bricks?$q$, answer_text = $t$Sort them, box them, and keep them somewhere dry and away from heat, which is also what LEGO advises. Most fans sort by colour, type, size or set. Pick one system and stick to it. Shallow drawers beat one deep tub, because nobody enjoys digging for a single grey plate at midnight.$t$ WHERE slug = 'how-to-store-lego-collection-india';
UPDATE public.guides SET answer_question = $q$Is LEGO Creator 3-in-1 good value?$q$, answer_text = $t$Yes, if you like rebuilding. One box has instructions for three models, made one at a time from the same pieces. Two that earned a Buy from us are Forest Animals: Gray Wolf (31393, 657 pieces) and Unicorn Castle (31175, 390 pieces). Three builds, one bill. Even your wallet can follow that maths.$t$ WHERE slug = 'lego-creator-3-in-1-india-2026';
UPDATE public.guides SET answer_question = $q$Where can I find retired LEGO sets in India?$q$, answer_text = $t$Start with Toycra and LEGO.in, since old stock sometimes lingers. Then try OLX and Indian LEGO groups on Facebook, searching by set number. BrickLink closed its marketplace in India in January 2026. If you buy from abroad, add shipping and customs duty first. The hunt is half the fun. The invoice is the other half.$t$ WHERE slug = 'find-discontinued-lego-sets-india-2026';
UPDATE public.guides SET answer_question = $q$Which LEGO Star Wars set should I buy in India?$q$, answer_text = $t$Right now, patience. Every Star Wars set in our reviews that you can buy in India carries a Wait verdict, because the price is the problem, not the build. Pick the one you love, then watch its price at Toycra and LEGO.in. Do or do not. There is no full price.$t$ WHERE slug = 'best-lego-star-wars-sets-india-2026';
UPDATE public.guides SET answer_question = $q$Does LEGO Insiders work in India?$q$, answer_text = $t$Not in Indian shops. India isn't on LEGO's list of places where Insiders points work in store. India's LEGO Certified Stores have their own scheme, the Brickhouse Fan Club: 3% back in points on full-price sets and up to 1.5% on discounted ones, with one point worth ₹1. Small points, but free ones.$t$ WHERE slug = 'lego-rewards-india-2026';
UPDATE public.guides SET answer_question = $q$When do new LEGO sets reach India?$q$, answer_text = $t$There is no fixed gap. Some sets land close to the US date, some take months, and some never turn up. LEGO's US dates come first, and our Upcoming Sets page lists them. When a set reaches a shop we track, its price appears on Bricks of India. Until then, your savings are on borrowed time.$t$ WHERE slug = 'new-lego-sets-india-2026-complete-list';
UPDATE public.guides SET answer_question = $q$What is a good first LEGO set for a beginner in India?$q$, answer_text = $t$The one about something you already love. For your first build, look for a few hundred pieces and a price you won't regret. The Ferrari SF90 XX Stradale (77254) and the Creative Flower Shop (42693) both fit, and both earned a Buy from us. Start with one. Everyone says that. Nobody stops there.$t$ WHERE slug = 'beginners-guide-lego-india-2026';
UPDATE public.guides SET answer_question = $q$Which LEGO should I buy for a child, by age?$q$, answer_text = $t$Go by the age on the box. DUPLO suits toddlers from about 18 months to 5 years. Regular LEGO starts at around 4, with City, Friends and Classic the easy choices. Keep small pieces away from under-threes. From about 8, let the child choose the theme. They will have opinions. Loud ones.$t$ WHERE slug = 'best-lego-gifts-kids-india-2026';
UPDATE public.guides SET answer_question = $q$What is LEGO?$q$, answer_text = $t$LEGO is a building toy made of plastic bricks that lock together and pull apart. It comes from Denmark, where the company was founded in 1932 and is still family-owned. The name comes from "leg godt", Danish for "play well". Bricks made since 1958 still fit the ones sold today. Only your foot objects.$t$ WHERE slug = 'what-is-lego-beginners-guide-india';
UPDATE public.guides SET answer_question = $q$How do I avoid overpaying for LEGO in India?$q$, answer_text = $t$Search the set number, not the name, and compare Toycra with LEGO.in before you pay. Check whether the sale price really beats the other shop. At Toycra, code ABHINAV12 takes 12% off full-price sets, minimum order ₹500. Be wary of unknown sellers with huge discounts. Two minutes of checking beats two months of regret.$t$ WHERE slug = 'how-to-buy-lego-india';
UPDATE public.guides SET answer_question = $q$Which LEGO theme is right for me?$q$, answer_text = $t$Match the theme to the person. City or Friends for younger children, DUPLO for toddlers. Technic for people who ask how things work. Speed Champions for car fans. Botanicals for anyone who kills real plants. Icons and Architecture for adults with a shelf to fill. Star Wars, Harry Potter and Marvel for the already converted.$t$ WHERE slug = 'lego-themes-explained-india';
UPDATE public.guides SET answer_question = $q$Why is LEGO so expensive in India?$q$, answer_text = $t$Mostly because it is imported. India's standard customs duty on toys rose from 20% to 60% in 2020 and 70% in 2023, before tax and the shop's margin. Is it still worth it? For a set you will build and keep, often yes, but not at the first price you see. Compare, wait, then pounce.$t$ WHERE slug = 'is-lego-worth-the-price-india';
UPDATE public.guides SET answer_question = $q$How do I protect a LEGO display from dust and sunlight?$q$, answer_text = $t$Put it behind glass and away from the window. LEGO says direct sunlight, smoke and big temperature swings can all change brick colours over time. For cleaning, use a soft cloth and water no hotter than 40°C, never a dishwasher. In an Indian home the dust always wins eventually. Glass just makes it work for it.$t$ WHERE slug = 'how-to-store-display-lego-india';
UPDATE public.guides SET answer_question = $q$Is LEGO for kids or adults?$q$, answer_text = $t$Both. The age on the box tells you how hard the build is and warns about small parts for under-threes. It is not a limit on who may enjoy it. Children's sets are made to be played with; 18+ sets are mostly made for display. The bricks fit together either way. So do the excuses.$t$ WHERE slug = 'lego-for-kids-vs-adults-india';
UPDATE public.guides SET answer_question = $q$Can I sell used LEGO in India?$q$, answer_text = $t$Yes, but the market is small and informal: OLX, Facebook groups and Reddit. BrickLink closed its marketplace in India in January 2026. Complete sets with instructions and the box are easier to sell. Some retired sets gain value and many don't, so buy what you love, not what you hope to flip. It's a hobby, not a mutual fund.$t$ WHERE slug = 'lego-resale-market-india';
UPDATE public.guides SET answer_question = $q$Are LEGO clones as good as LEGO?$q$, answer_text = $t$Usually not. Fit, colour and instructions vary far more, and some brands simply copy LEGO's designs. The people behind Lepin were jailed for exactly that, and a Shanghai court upheld the sentences in 2020. Brands with their own designs are a fairer comparison. Cheaper on the bill, less certain in the click.$t$ WHERE slug = 'lego-vs-chinese-clones-india';
UPDATE public.guides SET answer_question = $q$When did LEGO open its first store in India?$q$, answer_text = $t$India's first LEGO Certified Store opened on 23 May 2025 at Ambience Mall, Gurugram, run by Ample Group. Stores in Bengaluru, Chennai, Mumbai, Hyderabad and Delhi followed. Before that, a trusted source was often a relative's suitcase. Uncles everywhere have been relieved of duty.$t$ WHERE slug = 'history-of-lego-in-india';
UPDATE public.guides SET answer_question = $q$Should I buy LEGO DUPLO or LEGO Classic for my toddler?$q$, answer_text = $t$DUPLO. Its bricks are twice as long, wide and tall as regular LEGO, made for ages 18 months to 5 years and much harder to swallow. Move to LEGO Classic from about age 4. The two systems connect, so nothing is wasted when they grow up. DUPLO also hurts slightly less underfoot. Slightly.$t$ WHERE slug = 'lego-duplo-vs-lego-classic-which-bricks-are-right-for-your-t';
UPDATE public.guides SET answer_question = $q$Which LEGO sets are good for teenagers in India?$q$, answer_text = $t$Go by what they are into. Cars: the Ferrari SF90 XX Stradale (77254). Gaming: KIT from Fortnite (77081, 1,230 pieces). A bigger challenge: the Technic Ducati Panigale V4 S (42202, 1,603 pieces). All three earned a Buy from us. Approval from the actual teenager not guaranteed.$t$ WHERE slug = 'best-lego-sets-for-teenagers-in-india-2026-technic-speed-cha';
UPDATE public.guides SET answer_question = $q$Which LEGO set under ₹1,000 is worth buying in India?$q$, answer_text = $t$Two earned a Buy in our reviews: Lloyd's Dragon Mech Battle Pack (71862, 81 pieces) and Mighty Machines Series 1 (42233), a surprise box where you don't know which machine you'll get. Both come in under ₹1,000 at full price. Your wallet barely looked up.$t$ WHERE slug = 'best-lego-sets-under-1000-in-india-2026-the-budget-brick-hun';
UPDATE public.guides SET answer_question = $q$Which LEGO sets under ₹10,000 are best in India?$q$, answer_text = $t$Four that earned a Buy from us: Woodland Mushrooms (11505) for a shelf, the Charles Leclerc Ferrari Helmet (43014) for F1 fans, the Vintage Steam Train (60511) for play, and the Creative Build-and-Play Box (11044) for families. All four come in under ₹10,000 at full price. Pick one. We said one.$t$ WHERE slug = 'best-lego-sets-under-10000-in-india-2026';
UPDATE public.guides SET answer_question = $q$Which LEGO Marvel set should I buy in India?$q$, answer_text = $t$Miles Morales Mech vs. Spider-Man 2099 (76337) is the one Marvel set we rate a Buy that you can walk in and get: small, cheap and fun. The big names, including Avengers Tower (76269) and the S.H.I.E.L.D. Helicarrier (76354), are at Wait until the price drops. Even heroes need a sale.$t$ WHERE slug = 'best-lego-marvel-sets-you-can-buy-in-india-right-now-2026';
UPDATE public.guides SET answer_question = $q$How can I display LEGO on a small budget?$q$, answer_text = $t$Use what you already own. A bookshelf, a cupboard top or a simple plank on brackets works well for most sets. Measure your biggest set first, use wall plugs that suit your wall, and check the shelf can take the weight. Keep it out of direct sunlight. Spend the money you save responsibly. We both know you won't.$t$ WHERE slug = 'building-a-lego-display-shelf-on-a-budget-in-india';
