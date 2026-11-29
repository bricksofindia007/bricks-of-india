# Rollback for data fix 1041-autumn-cottage-garden-wording

The fix changes the content of one review, `lego-autumn-cottage-garden-11372-worth-8999`, in six sentences (F1 to F6).
The job copies `public.reviews` into `boi_backups` before it applies the fix (the backup name is in the run log).

To undo, with the same six sentences reversed, in one transaction, after checking that each after-sentence occurs exactly once:

- F1: "...LEGO.in's ₹11,999 MRP." becomes "...LEGO.in's ₹11,999."
- F2: "The ₹8,999 Toycra price point" becomes "The ₹8,999 price point"
- F3: "The ₹11,999 MRP, on the other hand" becomes "The ₹11,999 price, on the other hand"
- F4: "If you can snag it at Toycra's ₹8,999 price point" becomes "If you can snag it at the ₹8,999 price point"
- F5: "LEGO.in lists it at the ₹11,999 MRP." becomes "LEGO.in lists it for ₹11,999."
- F6: "On 30 Sep 2026, it was priced at ₹8,999 on Toycra" becomes "At review, it was priced at ₹8,999 on Toycra"

Or restore `content` for that slug from the backup copy named in the run log. Then remove the ledger row
(`delete from supabase_migrations.data_fix_log where name = '1041-autumn-cottage-garden-wording.sql';`).
