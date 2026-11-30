-- boi:issue 1054
-- Authors table for the author page (search step 7, decision D-2026-11-30-01). Named, approved people only.
-- Anonymous readers see published rows only. Written by the owner and Chat through the migration job, never by the site.
-- Applied only after a staging rehearsal, through the migration job.

CREATE TABLE IF NOT EXISTS public.authors (
  slug       text        PRIMARY KEY CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name       text        NOT NULL,
  role       text        NOT NULL DEFAULT '',
  bio        text,
  published  boolean     NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.authors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.authors FROM anon, authenticated;
GRANT SELECT ON public.authors TO anon, authenticated;

DROP POLICY IF EXISTS "published authors read" ON public.authors;
CREATE POLICY "published authors read" ON public.authors
  FOR SELECT TO anon, authenticated USING (published);

-- Backup grant rule (as in 20261129170000): the backup login may read the table. Guarded: no-op if the role is absent.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'backup_reader') THEN
    RAISE NOTICE 'backup_reader role not present; grant skipped';
    RETURN;
  END IF;

  GRANT SELECT ON TABLE public.authors TO backup_reader;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'authors' AND policyname = 'backup_reader read'
  ) THEN
    CREATE POLICY "backup_reader read" ON public.authors
      FOR SELECT TO backup_reader USING (true);
  END IF;
END $$;

-- The owner is the first named author (D-2026-11-30-01). The bio is the approved wording (D-2026-11-30-06), copied exactly.
INSERT INTO public.authors (slug, name, role, bio, published)
VALUES ('abhinav-bhargav', 'Abhinav Bhargav', 'Founder', 'Abhinav Bhargav founded Bricks of India because comparing LEGO prices across a dozen tabs is not a hobby, it''s a cry for help. He built the site that does it for you, so you can close the tabs and open the box.', true)
ON CONFLICT (slug) DO NOTHING;