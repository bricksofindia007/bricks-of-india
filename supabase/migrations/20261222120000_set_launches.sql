-- boi:issue 1156
-- Launch dates for the upcoming sets page. One row per set and region.
-- Row security is on and no client policy is added: the public page reads this table only through the server client,
-- like the other public pages. The backup login may read it, with the same policy pattern as 20261219120000.
-- A row needs a source link: source_url cannot be empty.
-- Rollback: supabase/rollbacks/20261222120000_set_launches.rollback.sql

CREATE TABLE IF NOT EXISTS public.set_launches (
  set_number  text        NOT NULL,
  name        text        NOT NULL CHECK (length(btrim(name)) > 0),
  region      text        NOT NULL CHECK (region IN ('US', 'IN')),
  launch_date date        NOT NULL,
  status      text        NOT NULL CHECK (status IN ('announced', 'confirmed')),
  source_url  text        NOT NULL CHECK (length(btrim(source_url)) > 0),
  checked_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (set_number, region)
);

ALTER TABLE public.set_launches ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.set_launches TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'backup_reader') THEN
    RAISE NOTICE 'backup_reader role not present; grant skipped';
    RETURN;
  END IF;

  GRANT SELECT ON TABLE public.set_launches TO backup_reader;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'set_launches' AND policyname = 'backup_reader read') THEN
    EXECUTE 'CREATE POLICY "backup_reader read" ON public.set_launches FOR SELECT TO backup_reader USING (true)';
  END IF;
END $$;
