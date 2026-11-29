-- Short-link hit counter (release 4, B4). One row per code and Indian calendar day: code is 'v/<n>' or 'q/<n>'.
-- No IP address, no user agent, no personal data. Written only through short_link_hit(), which only the service role may run.
-- NOT APPLIED here. It goes in the release 4 migration window with the other held migrations, after a staging rehearsal.

CREATE TABLE IF NOT EXISTS public.short_link_hits (
  code  text    NOT NULL,
  day   date    NOT NULL,
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (code, day)
);

ALTER TABLE public.short_link_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.short_link_hits FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.short_link_hit(p_code text, p_day date)
RETURNS void
LANGUAGE sql
SET search_path = public
AS $$
  INSERT INTO public.short_link_hits (code, day, count)
  VALUES (p_code, p_day, 1)
  ON CONFLICT (code, day) DO UPDATE SET count = public.short_link_hits.count + 1;
$$;

REVOKE ALL ON FUNCTION public.short_link_hit(text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.short_link_hit(text, date) TO service_role;

-- Backup grant rule (as in 20261129160000): the backup login may read the counter. Guarded: no-op if the role is absent.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'backup_reader') THEN
    RAISE NOTICE 'backup_reader role not present; grant skipped';
    RETURN;
  END IF;

  GRANT SELECT ON TABLE public.short_link_hits TO backup_reader;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'short_link_hits' AND policyname = 'backup_reader read'
  ) THEN
    CREATE POLICY "backup_reader read" ON public.short_link_hits
      FOR SELECT TO backup_reader USING (true);
  END IF;
END $$;
