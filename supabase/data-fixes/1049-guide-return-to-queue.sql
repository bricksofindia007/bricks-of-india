-- boi:issue 1049
-- boi:backup-tables public.pending_drafts
-- boi:expect-before select count(*) from public.pending_drafts where draft_format = 'guide' and source_title = 'Best LEGO Speed Champions Sets in India (2026)' and status = 'rejected' and draft_body is not null = 1
-- boi:expect-after select count(*) from public.pending_drafts where draft_format = 'guide' and source_title = 'Best LEGO Speed Champions Sets in India (2026)' and status = 'approved' and draft_body is null = 1
-- One guide draft that was rejected at the opener gate goes back to the approved queue with its body cleared, so the next
-- daily run generates it again. Nothing else changes. The rejected text is kept in the backup copy taken by the job.

update public.pending_drafts
   set status = 'approved',
       draft_body = null,
       discard_reason = null,
       updated_at = now()
 where draft_format = 'guide'
   and source_title = 'Best LEGO Speed Champions Sets in India (2026)'
   and status = 'rejected'
   and draft_body is not null;
