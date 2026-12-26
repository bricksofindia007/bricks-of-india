-- boi:issue 1271
-- boi:backup-tables public.guides
-- boi:expect-before select count(*) from public.guides where slug = 'lego-76917-nissan-skyline-india-price-retired-wait-or-buy' = 0
-- boi:expect-after select count(*) from public.guides where slug = 'lego-76917-nissan-skyline-india-price-retired-wait-or-buy' and category = 'Buying Guides' and published_at is not null = 1
-- One new guide: the Skyline 76917 buying guide, owner-approved text word for word. The search fields, the answer box and the picture come from the For Google part.
-- Written only when the slug is not there yet, so a re-run changes nothing.
insert into public.guides (slug, title, excerpt, content, category, published_at, seo_title, seo_description, answer_question, answer_text, featured_image_url)
select 'lego-76917-nissan-skyline-india-price-retired-wait-or-buy', 'Should You Wait for a Sale on the LEGO Nissan Skyline GT-R (76917) in India?', 'The LEGO Nissan Skyline GT-R (76917) is retired. MRP ₹2,749, about ₹2,419 with ABHINAV12 at Toycra. Buy now or wait for a sale? The honest answer.',
$guide$*Nothing tests Indian patience quite like hunting a LEGO car for a friend's birthday, finding it out of stock on the official site, and wondering whether to hold out for a Republic Day sale. Well, I checked, and waiting might leave you gifting an empty box. Let's gooooo!*

Hello Brickfans, I'm Abhinav and I once again warmly welcome you all to **Bricks of India**, the only channel where we build LEGO, overthink LEGO, and occasionally judge LEGO like it owes us money.

A buyer on r/LegoIndia asked a sharp question: is there any way to get the *2 Fast 2 Furious* Nissan Skyline GT-R (R34), set [76917](/sets/76917-2-fast-2-furious-nissan-skyline-gt-r-r34), for less, or is it better to wait for the next big sale? One detail flips the whole decision: **76917 is already retired.**

## The short answer

Buy it now if you want this exact car or have a gift deadline. LEGO retired it at the end of July 2026, so shops are selling what is left. Don't buy it as an investment. More on that below, and it isn't pretty.

## The facts

| | |
|---|---|
| Set | 76917, Speed Champions, 2023 |
| Pieces | 319 |
| Minifigure | 1, Brian O'Conner |
| Size | About 16 cm long, 7 cm wide, 5 cm high |
| Age | 9+ |
| MRP in India | ₹2,749 |
| Status | Retired, 31 July 2026 |

## Why waiting is a gamble

Once a set retires, the factory moves on. Whatever sits in Indian warehouses is what there is. LEGO.in has already sold out.

Gambling on a January 26 sale makes sense for sets still in production. It makes very little sense for a retired car with a birthday attached. You might save ₹150. Or you might spend the evening explaining to your friend why their gift is a printed photo of Brian O'Conner.

## Where to buy it in India

**Toycra** sells it at the full MRP of ₹2,749. Code **ABHINAV12** takes 12% off full-price sets there, minimum order ₹500. That brings it to about **₹2,419** before shipping. **Amazon India** has listed it at ₹2,474.

That's roughly two decent biryanis and a chai, except unlike dinner, this silver-and-blue R34 won't disappear twenty minutes later.

Prices move, so check the [Skyline's price page](/sets/76917-2-fast-2-furious-nissan-skyline-gt-r-r34) before you pay.

## But isn't a retired set an investment?

Not this one. Not yet, anyway. Abroad, sealed copies have been changing hands for about a quarter *less* than the original $24.99. LEGO made a lot of these, and shops discounted them for years. Buy it because you want a Skyline on your desk. Your mutual fund can relax.

## The pothole test

Could this 5 cm-tall Skyline survive a commute through monsoon-season Mumbai? Not a chance. It has zero ground clearance, which makes it structurally rubbish for Andheri West potholes and utterly glorious on a study desk.

## Missed it? Two cars from the same films

- [*2 Fast 2 Furious* Honda S2000 (77241)](/sets/77241-2-fast-2-furious-honda-s2000), MRP ₹3,199
- [*The Fast and The Furious* Toyota Supra MK4 (77260)](/sets/77260-the-fast-and-the-furious-toyota-supra-mk4), MRP ₹2,999

Neither is retired, so for these two, waiting for a sale is a perfectly respectable life choice.

## Verdict: buy, if you want the car

Get it while Indian shops still have it, from whichever final total is lower at checkout, shipping and bank offers included. Your wallet won't fully recover. It never does.

## FAQ

### Q: Is the LEGO Nissan Skyline 76917 retired?

A: Yes. It retired on 31 July 2026. Shops are selling their remaining stock.

### Q: What does LEGO 76917 cost in India?

A: The MRP is ₹2,749. At Toycra, code ABHINAV12 brings it to about ₹2,419 before shipping.

### Q: Should I wait for the January 26 sale?

A: Not if you have a deadline. A sale only helps if the set is still in stock when it starts.

### Q: Will LEGO 76917 go up in value?

A: Nobody can promise that. So far, sealed copies abroad have sold below the original price.

And on that bombshell, it's time to say goodbye. Don't let your wallet see your LEGO wishlist. I'll see you on the next one. Bubyee!

*Bricks of India earns a commission if you buy with the Toycra code ABHINAV12. Always check the final price on the store's website before you buy.*
$guide$,
'Buying Guides', now(),
'LEGO 76917 Nissan Skyline Price in India: Buy Now or Wait?',
'The LEGO Nissan Skyline GT-R (76917) is retired. MRP ₹2,749, about ₹2,419 with ABHINAV12 at Toycra. Buy now or wait for a sale? The honest answer.',
'Should I wait for a sale on LEGO 76917 in India?',
'Not if you want this exact car or have a deadline. LEGO retired the Skyline in July 2026, so shops are selling what is left. The MRP is ₹2,749, and code ABHINAV12 brings it to about ₹2,419 at Toycra before shipping. Don''t buy it as an investment, though. Your wallet has been through enough.',
'https://cdn.rebrickable.com/media/sets/76917-1/129886.jpg'
where not exists (select 1 from public.guides where slug = 'lego-76917-nissan-skyline-india-price-retired-wait-or-buy');

-- After the release the group moves: update public.guides set category = 'You Asked' where slug = 'lego-76917-nissan-skyline-india-price-retired-wait-or-buy';
