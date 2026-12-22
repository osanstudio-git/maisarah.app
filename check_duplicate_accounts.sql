-- READ ONLY: changes and deletes nothing in the app's data.
-- Shows, for every login with "mujtaba" in the email, when it was last used
-- and how many records in each table point to it (by account id or email).
-- Run the whole file. For another person, change the word on the line marked <-- .

DROP TABLE IF EXISTS pg_temp.account_links;
CREATE TEMP TABLE account_links (email TEXT, found_in TEXT, records TEXT, sort INT);

DO $$
DECLARE
  u RECORD;
  c RECORD;
  n BIGINT;
BEGIN
  FOR u IN SELECT id, email, created_at, last_sign_in_at FROM auth.users
           WHERE email ILIKE '%mujtaba%'          -- <-- the person
  LOOP
    INSERT INTO account_links VALUES
      (u.email, '1. LOGIN last used', COALESCE(u.last_sign_in_at::date::text, 'never'), 1),
      (u.email, '2. LOGIN created', u.created_at::date::text, 2),
      (u.email, '3. Account id', u.id::text, 3);

    FOR c IN
      SELECT col.table_name, col.column_name
      FROM information_schema.columns col
      JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE col.table_schema = 'public' AND t.table_type = 'BASE TABLE'
        AND col.data_type IN ('uuid', 'text', 'character varying')
    LOOP
      EXECUTE format('SELECT count(*) FROM public.%I WHERE lower(%I::text) IN ($1, $2)', c.table_name, c.column_name)
        INTO n USING u.id::text, lower(u.email);
      IF n > 0 THEN
        INSERT INTO account_links VALUES (u.email, c.table_name || ' . ' || c.column_name, n::text, 4);
      END IF;
    END LOOP;
  END LOOP;
END $$;

SELECT email, found_in, records FROM account_links ORDER BY email, sort, found_in;
