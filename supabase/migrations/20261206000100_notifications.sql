-- ============================================================================
-- Migration 20261206000100_notifications
-- Target: Supabase Postgres. Run in the Supabase SQL Editor as the postgres role.
-- Scope:  the notification centre: the rows, the per-kind preferences, and the
--         five functions the server calls to write, list, count, mark and prune.
-- This file is idempotent: running it twice must not raise an error.
-- Depends on 20261112000100_foundation.sql (public.app_migrations,
-- public.profiles) and 20261113000100_roles_onboarding.sql (the roles a person
-- holds, which decide the kinds they may be offered).
--
-- The rules, in one place:
--   * a notification is a row of plain text: a title, one line of body and a
--     relative path. Nothing here holds an email address, a token or a link that
--     contains one, and the href CHECK refuses anything that is not a single
--     leading slash followed by a path;
--   * every function is SECURITY DEFINER with an empty search_path, and only the
--     service role may execute it. The application decides who is asking (from
--     the session, never from the browser), passes that id as p_actor, and every
--     statement here is scoped to it: one person's function call can only read or
--     mark that person's rows;
--   * a write is idempotent on its dedupe key. A webhook delivered twice, a job
--     retried, a double click: the second insert finds the unique index and
--     writes nothing;
--   * money and security kinds cannot be switched off. The application passes the
--     catalogue's mandatory list and the catalogue's full kind list; the function
--     refuses to disable a mandatory kind and ignores a kind the catalogue does
--     not know;
--   * row level security is on and there is no policy at all, so the browser can
--     read nothing even if it reaches the table. The service role bypasses RLS,
--     which is what the functions and the server use.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. public.notifications
--
-- One row is one thing that happened to one person. read_at is the only mutable
-- column: a notification is a record of an event, so it is never edited.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id          uuid        PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  kind        text        NOT NULL
                          CHECK (kind ~ '^[a-z][a-z_]*\.[a-z][a-z_]*$'
                                 AND char_length(kind) <= 60),
  -- The same two limits lib/notifications/catalog.ts declares (TITLE_LIMIT and
  -- BODY_LIMIT). The writer clamps to them before it calls, so this CHECK is the
  -- backstop that keeps a runaway body out of the table, not the thing a long
  -- product title trips over.
  title       text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body        text        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 240),
  -- A relative path: one leading slash, no second one, no scheme, no backslash
  -- and no whitespace. "/sales" and "/transactions?tab=reconciliation" pass;
  -- "https://...", "//evil.example" and "/a\b" do not.
  href        text        NOT NULL
                          CHECK (
                            href ~ '^/[^/[:space:]][^[:space:]]*$'
                            AND pg_catalog.strpos(href, '://') = 0
                            AND pg_catalog.strpos(href, pg_catalog.chr(92)) = 0
                            AND char_length(href) <= 300
                          ),
  dedupe_key  text        CHECK (
                            dedupe_key IS NULL
                            OR (char_length(dedupe_key) BETWEEN 1 AND 200)
                          ),
  created_at  timestamptz NOT NULL DEFAULT pg_catalog.now(),
  read_at     timestamptz
);

-- One notification per person per event. A null key is not deduplicated: a
-- notification that has no natural key (a support reply, say) may repeat.
CREATE UNIQUE INDEX IF NOT EXISTS notifications_user_dedupe_key
  ON public.notifications (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

-- The list: newest first, for one person.
CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON public.notifications (user_id, created_at DESC);

-- The badge: only unread rows, which is a small fraction of the table.
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
  ON public.notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

-- ----------------------------------------------------------------------------
-- 2. public.notification_preferences
--
-- Absent row means "as the catalogue says": in-app on, email on. A row exists
-- only when somebody changed something.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id    uuid        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  kind       text        NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 60),
  in_app     boolean     NOT NULL DEFAULT true,
  email      boolean     NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (user_id, kind)
);

-- ----------------------------------------------------------------------------
-- 3. Row level security: on, with no policy.
--
-- Nothing reaches these tables from a browser. The two functions below are the
-- only doors, and they run as the definer.
-- ----------------------------------------------------------------------------
ALTER TABLE public.notifications            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notifications_no_direct_access ON public.notifications;
DROP POLICY IF EXISTS notification_preferences_no_direct_access ON public.notification_preferences;

-- ----------------------------------------------------------------------------
-- 4. public.create_notification(uuid, text, text, text, text, text, text[], boolean)
--    -> uuid
--
-- Write one notification, or nothing.
--
--   p_user           the person it is for. Never taken from the browser.
--   p_kind           the catalogue kind, "vendor.sale" and so on.
--   p_title, p_body  the words, already built by the catalogue.
--   p_href           the relative path the row links to.
--   p_dedupe_key     the event's key, or null when the event has no key.
--   p_allowed_kinds  every kind the catalogue knows. A kind outside it is
--                    ignored, which is the only way an unknown kind can be
--                    "allowed": by being in the catalogue the application sent.
--   p_optional       true when the catalogue says the person may switch the kind
--                    off. A disabled in_app preference then writes nothing.
--
-- Answers the new row's id, or null when nothing was written (a duplicate, a
-- kind the catalogue does not know, a switched-off kind).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_notification(
  p_user          uuid,
  p_kind          text,
  p_title         text,
  p_body          text,
  p_href          text,
  p_dedupe_key    text    DEFAULT NULL,
  p_allowed_kinds text[]  DEFAULT NULL,
  p_optional      boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kind text;
  v_key  text;
  v_id   uuid;
  v_off  boolean;
BEGIN
  IF p_user IS NULL THEN
    RETURN NULL;
  END IF;

  v_kind := pg_catalog.btrim(coalesce(p_kind, ''));

  IF v_kind = '' THEN
    RAISE EXCEPTION 'invalid_kind';
  END IF;

  -- The catalogue is the allow list. Without it nothing is known, so nothing is
  -- written: a caller that forgot to pass it gets a clear, safe no.
  IF p_allowed_kinds IS NULL OR NOT (v_kind = ANY (p_allowed_kinds)) THEN
    RETURN NULL;
  END IF;

  v_key := NULLIF(pg_catalog.btrim(coalesce(p_dedupe_key, '')), '');

  -- A kind the person may switch off, and has switched off, writes no row.
  IF p_optional THEN
    SELECT pref.in_app INTO v_off
    FROM public.notification_preferences pref
    WHERE pref.user_id = p_user
      AND pref.kind = v_kind;

    IF coalesce(v_off, true) = false THEN
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO public.notifications (user_id, kind, title, body, href, dedupe_key)
  VALUES (p_user, v_kind, p_title, p_body, p_href, v_key)
  ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. public.unread_notification_count(uuid) -> int
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.unread_notification_count(p_actor uuid)
RETURNS int
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(pg_catalog.count(*), 0)::int
  FROM public.notifications n
  WHERE n.user_id = p_actor
    AND n.read_at IS NULL;
$$;

-- ----------------------------------------------------------------------------
-- 6. public.notification_summary(uuid) -> jsonb
--
-- The cheap call the bell makes on mount, on focus and once a minute:
-- { "unread": 3, "latest": [ {..}, {..}, {..} ] }, the three newest rows.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notification_summary(p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unread int;
  v_latest jsonb;
BEGIN
  IF p_actor IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('unread', 0, 'latest', '[]'::jsonb);
  END IF;

  SELECT coalesce(pg_catalog.count(*), 0)::int
  INTO v_unread
  FROM public.notifications n
  WHERE n.user_id = p_actor
    AND n.read_at IS NULL;

  SELECT coalesce(
    pg_catalog.jsonb_agg(row_json ORDER BY created_at DESC),
    '[]'::jsonb
  )
  INTO v_latest
  FROM (
    SELECT
      pg_catalog.jsonb_build_object(
        'id', n.id,
        'kind', n.kind,
        'title', n.title,
        'body', n.body,
        'href', n.href,
        'created_at', n.created_at,
        'read_at', n.read_at
      ) AS row_json,
      n.created_at
    FROM public.notifications n
    WHERE n.user_id = p_actor
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT 3
  ) recent;

  RETURN pg_catalog.jsonb_build_object('unread', v_unread, 'latest', v_latest);
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. public.list_notifications(uuid, jsonb, int, boolean) -> jsonb
--
-- One page, newest first. The cursor is the last row of the previous page:
-- { "at": "<created_at>", "id": "<uuid>" }. It is parsed and checked, never
-- trusted, and a malformed one is refused rather than silently ignored.
--
-- p_unread_only narrows the list to the Unread tab. The answer also carries the
-- unread count, so one call refreshes the badge and the list together.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_notifications(
  p_actor       uuid,
  p_cursor      jsonb DEFAULT NULL,
  p_limit       int   DEFAULT 20,
  p_unread_only boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit     int;
  v_cursor_at timestamptz;
  v_cursor_id uuid;
  v_items     jsonb;
  v_next      jsonb;
  v_unread    int;
  v_rows      int;
BEGIN
  IF p_actor IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('items', '[]'::jsonb, 'next_cursor', NULL, 'unread', 0);
  END IF;

  v_limit := least(greatest(coalesce(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND p_cursor <> 'null'::jsonb THEN
    IF pg_catalog.jsonb_typeof(p_cursor) <> 'object'
       OR pg_catalog.jsonb_typeof(p_cursor -> 'at') <> 'string'
       OR pg_catalog.jsonb_typeof(p_cursor -> 'id') <> 'string' THEN
      RAISE EXCEPTION 'invalid_cursor';
    END IF;

    BEGIN
      v_cursor_at := (p_cursor ->> 'at')::timestamptz;
      v_cursor_id := (p_cursor ->> 'id')::uuid;
    EXCEPTION
      WHEN others THEN
        RAISE EXCEPTION 'invalid_cursor';
    END;

    IF v_cursor_at IS NULL OR v_cursor_id IS NULL THEN
      RAISE EXCEPTION 'invalid_cursor';
    END IF;
  END IF;

  WITH page AS (
    SELECT
      n.id,
      n.kind,
      n.title,
      n.body,
      n.href,
      n.created_at,
      n.read_at
    FROM public.notifications n
    WHERE n.user_id = p_actor
      AND (NOT p_unread_only OR n.read_at IS NULL)
      AND (
        v_cursor_at IS NULL
        OR (n.created_at, n.id) < (v_cursor_at, v_cursor_id)
      )
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT v_limit + 1
  ),
  trimmed AS (
    SELECT page.*, pg_catalog.row_number() OVER (ORDER BY page.created_at DESC, page.id DESC) AS rn
    FROM page
  )
  SELECT
    coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', trimmed.id,
          'kind', trimmed.kind,
          'title', trimmed.title,
          'body', trimmed.body,
          'href', trimmed.href,
          'created_at', trimmed.created_at,
          'read_at', trimmed.read_at
        )
        ORDER BY trimmed.created_at DESC, trimmed.id DESC
      ) FILTER (WHERE trimmed.rn <= v_limit),
      '[]'::jsonb
    ),
    pg_catalog.count(*) FILTER (WHERE trimmed.rn = v_limit + 1)
  INTO v_items, v_rows
  FROM trimmed;

  -- The cursor is built from the last row of this page, which is cheaper and
  -- clearer than remembering it in the aggregate above.
  IF v_rows > 0 THEN
    SELECT pg_catalog.jsonb_build_object('at', last_row.created_at, 'id', last_row.id)
    INTO v_next
    FROM (
      SELECT n.created_at, n.id
      FROM public.notifications n
      WHERE n.user_id = p_actor
        AND (NOT p_unread_only OR n.read_at IS NULL)
        AND (
          v_cursor_at IS NULL
          OR (n.created_at, n.id) < (v_cursor_at, v_cursor_id)
        )
      ORDER BY n.created_at DESC, n.id DESC
      OFFSET v_limit - 1
      LIMIT 1
    ) last_row;
  END IF;

  SELECT coalesce(pg_catalog.count(*), 0)::int
  INTO v_unread
  FROM public.notifications n
  WHERE n.user_id = p_actor
    AND n.read_at IS NULL;

  RETURN pg_catalog.jsonb_build_object(
    'items', v_items,
    'next_cursor', v_next,
    'unread', v_unread
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. public.mark_notifications_read(uuid, uuid[], boolean) -> int
--
-- Mark some of the actor's rows read, or all of them. The user_id filter is the
-- ownership check: passing somebody else's id marks nothing and counts nothing.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_notifications_read(
  p_actor uuid,
  p_ids   uuid[]  DEFAULT NULL,
  p_all   boolean DEFAULT false
)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count int;
BEGIN
  IF p_actor IS NULL THEN
    RETURN 0;
  END IF;

  IF p_all THEN
    UPDATE public.notifications n
    SET read_at = pg_catalog.now()
    WHERE n.user_id = p_actor
      AND n.read_at IS NULL;

    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN v_count;
  END IF;

  IF p_ids IS NULL OR pg_catalog.array_length(p_ids, 1) IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.notifications n
  SET read_at = pg_catalog.now()
  WHERE n.user_id = p_actor
    AND n.id = ANY (p_ids)
    AND n.read_at IS NULL;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN v_count;
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. public.set_notification_preference(uuid, text, boolean, boolean, text[])
--    -> jsonb
--
-- Save one switch. A mandatory kind cannot be switched off: the catalogue's
-- mandatory list is passed in, and the same rule is enforced again in TypeScript
-- before this is called, so a screen and the database cannot disagree.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_notification_preference(
  p_actor     uuid,
  p_kind      text,
  p_in_app    boolean,
  p_email     boolean,
  p_mandatory text[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kind text;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  v_kind := pg_catalog.btrim(coalesce(p_kind, ''));

  IF v_kind = '' THEN
    RAISE EXCEPTION 'invalid_kind';
  END IF;

  IF p_mandatory IS NOT NULL
     AND v_kind = ANY (p_mandatory)
     AND (p_in_app = false OR p_email = false) THEN
    RAISE EXCEPTION 'mandatory_kind';
  END IF;

  INSERT INTO public.notification_preferences (user_id, kind, in_app, email, updated_at)
  VALUES (p_actor, v_kind, coalesce(p_in_app, true), coalesce(p_email, true), pg_catalog.now())
  ON CONFLICT (user_id, kind) DO UPDATE
  SET in_app = EXCLUDED.in_app,
      email = EXCLUDED.email,
      updated_at = pg_catalog.now();

  RETURN pg_catalog.jsonb_build_object(
    'kind', v_kind,
    'in_app', coalesce(p_in_app, true),
    'email', coalesce(p_email, true)
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. public.prune_notifications(int, int) -> int
--
-- Read rows older than 90 days go, and anything at all older than 180 days goes
-- whether it was read or not. Both windows are clamped, so a caller cannot empty
-- the table by passing zero.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prune_notifications(
  p_read_days int DEFAULT 90,
  p_any_days  int DEFAULT 180
)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_read_days int;
  v_any_days  int;
  v_count     int;
BEGIN
  v_read_days := least(greatest(coalesce(p_read_days, 90), 1), 3650);
  v_any_days  := least(greatest(coalesce(p_any_days, 180), 30), 3650);

  DELETE FROM public.notifications n
  WHERE (n.read_at IS NOT NULL
         AND n.read_at < pg_catalog.now() - pg_catalog.make_interval(days => v_read_days))
     OR n.created_at < pg_catalog.now() - pg_catalog.make_interval(days => v_any_days);

  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN v_count;
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. Privileges: service role only.
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.create_notification(uuid, text, text, text, text, text, text[], boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.unread_notification_count(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notification_summary(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_notifications(uuid, jsonb, int, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_notifications_read(uuid, uuid[], boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_notification_preference(uuid, text, boolean, boolean, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prune_notifications(int, int) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_notification(uuid, text, text, text, text, text, text[], boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.unread_notification_count(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.notification_summary(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_notifications(uuid, jsonb, int, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(uuid, uuid[], boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_notification_preference(uuid, text, boolean, boolean, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.prune_notifications(int, int) TO service_role;

-- ----------------------------------------------------------------------------
-- 12. Record the migration
-- ----------------------------------------------------------------------------
INSERT INTO public.app_migrations (version, name)
VALUES ('20261206000100', 'notifications')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- ============================================================================
-- ROLLBACK
--
-- Run the block below to undo this migration. It is commented out on purpose:
-- the file above is what runs. Dropping the tables loses every notification and
-- every preference, which is the point: the rows are the feature.
--
-- BEGIN;
--
-- DROP FUNCTION IF EXISTS public.prune_notifications(int, int);
-- DROP FUNCTION IF EXISTS public.set_notification_preference(uuid, text, boolean, boolean, text[]);
-- DROP FUNCTION IF EXISTS public.mark_notifications_read(uuid, uuid[], boolean);
-- DROP FUNCTION IF EXISTS public.list_notifications(uuid, jsonb, int, boolean);
-- DROP FUNCTION IF EXISTS public.notification_summary(uuid);
-- DROP FUNCTION IF EXISTS public.unread_notification_count(uuid);
-- DROP FUNCTION IF EXISTS public.create_notification(uuid, text, text, text, text, text, text[], boolean);
--
-- DROP TABLE IF EXISTS public.notification_preferences;
-- DROP TABLE IF EXISTS public.notifications;
--
-- DELETE FROM public.app_migrations WHERE version = '20261206000100';
--
-- COMMIT;
-- ============================================================================
