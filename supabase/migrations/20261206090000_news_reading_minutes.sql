-- boi:issue egress
-- News list size: the reading time is stored with each article, so the news list no longer reads every article's text.
-- A generated column: worked out by the database whenever the text changes; no writer has to set it.
-- Word count matches the site's readingTime() (src/lib/utils.ts): text trimmed, split on the same whitespace characters
-- as JavaScript's \s, minutes = ceil(words / 200). Null when there is no text (the card then shows no reading time).
-- Applied only after a staging rehearsal, through the migration job.

ALTER TABLE public.news_articles
  ADD COLUMN IF NOT EXISTS reading_minutes integer
  GENERATED ALWAYS AS (
    CASE
      WHEN content IS NULL OR content = '' THEN NULL
      ELSE ceil(
        array_length(
          regexp_split_to_array(
            btrim(content, E' \t\n\r\f\v                 　﻿'),
            E'[ \t\n\r\f\v   -     　﻿]+'
          ),
          1
        ) / 200.0
      )::integer
    END
  ) STORED;
