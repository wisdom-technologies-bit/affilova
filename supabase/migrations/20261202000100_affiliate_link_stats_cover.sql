-- ============================================================================
-- Migration 20261202000100_affiliate_link_stats_cover
-- Target: Supabase Postgres. Run in the Supabase SQL Editor as the postgres role.
-- Scope:  one field added to public.affiliate_link_stats, so the my-links row can
--         draw the product's cover instead of the designed fallback block.
-- This file is idempotent: running it twice must not raise an error.
-- Depends on 20261112000100_foundation.sql (app_migrations) and on
-- 20261119000100_affiliate_read_models.sql, which created this function.
--
-- What changes: the item objects the function returns gain one key,
-- "cover_public_id". It is the public id of the product's cover image: the
-- product_images row with is_cover set, read with the same sub-select
-- affiliate_marketplace already uses in 20261119000100, and null when the product
-- has no cover. The application turns it into a URL through
-- lib/affiliate/media.ts, exactly as the marketplace grid already does, so no image
-- URL is stored or built here.
--
-- What does not change: the filters (the affiliate's own links only), the
-- ordering (clicks, then link id), the keyset cursor, the limit cap, the words it
-- raises, every other key in the object, and the privileges. The two CTEs gain the
-- column the new key reads, because the product's cover is not in the row the
-- aggregate carries; that is the whole of the change. (There is no
-- products.cover_public_id column to read: every read model derives the cover from
-- product_images, and this one derives it the same way.)
--
-- Why this is a migration at all: the my-links screen reads a link's numbers from
-- this function, not from a table, and a function's jsonb shape is fixed by its
-- body. There is no view or column to alter, and no query to add.
--
-- SECURITY DEFINER is kept exactly as it was: the function checks the actor it was
-- given and must be able to read the affiliate's rows to do it. It still refuses
-- anybody who is not an active affiliate, and the caller is still the server, with
-- the actor's id in the first argument.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. public.affiliate_link_stats(uuid, date, date, int, jsonb) -> jsonb
--
-- The body below is the body from 20261119000100 with one added key. Everything
-- else, including the comments, is unchanged on purpose: a reader comparing the
-- two files should see one new line in the `base` CTE and one new line in the
-- jsonb_build_object.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.affiliate_link_stats(
  p_affiliate uuid,
  p_from      date,
  p_to        date,
  p_limit     int,
  p_cursor    jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit     int;
  v_cursor_v  numeric;
  v_cursor_id uuid;
  v_items     jsonb;
  v_next      jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.affiliate_profiles ap
    JOIN public.user_roles ur
      ON ur.user_id = ap.user_id
     AND ur.role = 'affiliate'
     AND ur.status = 'active'
    WHERE ap.user_id = p_affiliate
      AND ap.status = 'active'
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'invalid_range';
  END IF;

  IF (p_to - p_from) > 366 THEN
    RAISE EXCEPTION 'invalid_range';
  END IF;

  v_limit := least(greatest(coalesce(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND p_cursor <> 'null'::jsonb THEN
    IF pg_catalog.jsonb_typeof(p_cursor) <> 'object'
       OR pg_catalog.jsonb_typeof(p_cursor -> 'v') <> 'string'
       OR pg_catalog.jsonb_typeof(p_cursor -> 'id') <> 'string' THEN
      RAISE EXCEPTION 'invalid_cursor';
    END IF;

    BEGIN
      v_cursor_v := (p_cursor ->> 'v')::numeric;
      v_cursor_id := (p_cursor ->> 'id')::uuid;
    EXCEPTION
      WHEN others THEN
        RAISE EXCEPTION 'invalid_cursor';
    END;

    IF v_cursor_v IS NULL OR v_cursor_id IS NULL THEN
      RAISE EXCEPTION 'invalid_cursor';
    END IF;
  END IF;

  WITH agg AS (
    SELECT
      s.link_id,
      pg_catalog.sum(s.clicks)::int           AS clicks,
      pg_catalog.sum(s.unique_clicks)::int    AS unique_clicks,
      pg_catalog.sum(s.orders)::int           AS orders,
      pg_catalog.sum(s.commission_kobo)::bigint AS commission_kobo
    FROM public.affiliate_daily_stats s
    WHERE s.affiliate_id = p_affiliate
      AND s.day BETWEEN p_from AND p_to
      AND s.link_id IS NOT NULL
    GROUP BY s.link_id
  ),
  base AS (
    SELECT
      l.id                       AS link_id,
      l.code,
      l.alias::text              AS alias,
      l.label,
      pr.title                   AS product_title,
      (
        SELECT i.cloudinary_public_id
        FROM public.product_images i
        WHERE i.product_id = pr.id
          AND i.is_cover
        LIMIT 1
      )                          AS cover_public_id,
      l.status,
      coalesce(a.clicks, 0)      AS clicks,
      coalesce(a.unique_clicks, 0) AS unique_clicks,
      coalesce(a.orders, 0)      AS orders,
      coalesce(a.commission_kobo, 0) AS commission_kobo,
      coalesce(a.clicks, 0)::numeric AS sort_value
    FROM public.affiliate_links l
    JOIN public.products pr ON pr.id = l.product_id
    LEFT JOIN agg a ON a.link_id = l.id
    WHERE l.affiliate_id = p_affiliate
  ),
  ranked AS (
    SELECT
      base.*,
      pg_catalog.row_number() OVER (ORDER BY sort_value DESC, link_id DESC) AS rn
    FROM base
    WHERE v_cursor_v IS NULL
       OR sort_value < v_cursor_v
       OR (sort_value = v_cursor_v AND link_id < v_cursor_id)
  )
  SELECT
    coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'link_id', link_id,
          'code', code,
          'alias', alias,
          'label', label,
          'product_title', product_title,
          'cover_public_id', cover_public_id,
          'status', status,
          'clicks', clicks,
          'unique_clicks', unique_clicks,
          'orders', orders,
          'commission_kobo', commission_kobo
        )
        ORDER BY rn
      ) FILTER (WHERE rn <= v_limit),
      '[]'::jsonb
    ),
    CASE
      WHEN pg_catalog.count(*) > v_limit THEN (
        SELECT pg_catalog.jsonb_build_object('v', sort_value::text, 'id', link_id)
        FROM ranked
        WHERE rn = v_limit
      )
      ELSE NULL
    END
  INTO v_items, v_next
  FROM ranked;

  RETURN pg_catalog.jsonb_build_object('items', v_items, 'next_cursor', v_next);
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Function privileges
--
-- Unchanged, and restated so this file leaves no doubt: nothing here is callable
-- by a browser role. CREATE OR REPLACE keeps a function's existing privileges, but
-- the grant is written out because a reader should not have to know that.
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.affiliate_link_stats(uuid, date, date, int, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.affiliate_link_stats(uuid, date, date, int, jsonb) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Record the migration
-- ----------------------------------------------------------------------------
INSERT INTO public.app_migrations (version, name)
VALUES ('20261202000100', 'affiliate_link_stats_cover')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- ============================================================================
-- ROLLBACK
--
-- Run the block below to undo this migration. It is commented out on purpose:
-- the file above is what runs. It restores the previous body exactly, which
-- returns the ten keys it returned before and no "cover_public_id", then removes
-- the migration's record.
--
-- BEGIN;
--
-- CREATE OR REPLACE FUNCTION public.affiliate_link_stats(
--   p_affiliate uuid,
--   p_from      date,
--   p_to        date,
--   p_limit     int,
--   p_cursor    jsonb
-- )
-- RETURNS jsonb
-- LANGUAGE plpgsql
-- STABLE
-- SECURITY DEFINER
-- SET search_path = ''
-- AS $$
-- DECLARE
--   v_limit     int;
--   v_cursor_v  numeric;
--   v_cursor_id uuid;
--   v_items     jsonb;
--   v_next      jsonb;
-- BEGIN
--   IF NOT EXISTS (
--     SELECT 1
--     FROM public.affiliate_profiles ap
--     JOIN public.user_roles ur
--       ON ur.user_id = ap.user_id
--      AND ur.role = 'affiliate'
--      AND ur.status = 'active'
--     WHERE ap.user_id = p_affiliate
--       AND ap.status = 'active'
--   ) THEN
--     RAISE EXCEPTION 'forbidden';
--   END IF;
--
--   IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
--     RAISE EXCEPTION 'invalid_range';
--   END IF;
--
--   IF (p_to - p_from) > 366 THEN
--     RAISE EXCEPTION 'invalid_range';
--   END IF;
--
--   v_limit := least(greatest(coalesce(p_limit, 20), 1), 50);
--
--   IF p_cursor IS NOT NULL AND p_cursor <> 'null'::jsonb THEN
--     IF pg_catalog.jsonb_typeof(p_cursor) <> 'object'
--        OR pg_catalog.jsonb_typeof(p_cursor -> 'v') <> 'string'
--        OR pg_catalog.jsonb_typeof(p_cursor -> 'id') <> 'string' THEN
--       RAISE EXCEPTION 'invalid_cursor';
--     END IF;
--
--     BEGIN
--       v_cursor_v := (p_cursor ->> 'v')::numeric;
--       v_cursor_id := (p_cursor ->> 'id')::uuid;
--     EXCEPTION
--       WHEN others THEN
--         RAISE EXCEPTION 'invalid_cursor';
--     END;
--
--     IF v_cursor_v IS NULL OR v_cursor_id IS NULL THEN
--       RAISE EXCEPTION 'invalid_cursor';
--     END IF;
--   END IF;
--
--   WITH agg AS (
--     SELECT
--       s.link_id,
--       pg_catalog.sum(s.clicks)::int           AS clicks,
--       pg_catalog.sum(s.unique_clicks)::int    AS unique_clicks,
--       pg_catalog.sum(s.orders)::int           AS orders,
--       pg_catalog.sum(s.commission_kobo)::bigint AS commission_kobo
--     FROM public.affiliate_daily_stats s
--     WHERE s.affiliate_id = p_affiliate
--       AND s.day BETWEEN p_from AND p_to
--       AND s.link_id IS NOT NULL
--     GROUP BY s.link_id
--   ),
--   base AS (
--     SELECT
--       l.id                       AS link_id,
--       l.code,
--       l.alias::text              AS alias,
--       l.label,
--       pr.title                   AS product_title,
--       l.status,
--       coalesce(a.clicks, 0)      AS clicks,
--       coalesce(a.unique_clicks, 0) AS unique_clicks,
--       coalesce(a.orders, 0)      AS orders,
--       coalesce(a.commission_kobo, 0) AS commission_kobo,
--       coalesce(a.clicks, 0)::numeric AS sort_value
--     FROM public.affiliate_links l
--     JOIN public.products pr ON pr.id = l.product_id
--     LEFT JOIN agg a ON a.link_id = l.id
--     WHERE l.affiliate_id = p_affiliate
--   ),
--   ranked AS (
--     SELECT
--       base.*,
--       pg_catalog.row_number() OVER (ORDER BY sort_value DESC, link_id DESC) AS rn
--     FROM base
--     WHERE v_cursor_v IS NULL
--        OR sort_value < v_cursor_v
--        OR (sort_value = v_cursor_v AND link_id < v_cursor_id)
--   )
--   SELECT
--     coalesce(
--       pg_catalog.jsonb_agg(
--         pg_catalog.jsonb_build_object(
--           'link_id', link_id,
--           'code', code,
--           'alias', alias,
--           'label', label,
--           'product_title', product_title,
--           'status', status,
--           'clicks', clicks,
--           'unique_clicks', unique_clicks,
--           'orders', orders,
--           'commission_kobo', commission_kobo
--         )
--         ORDER BY rn
--       ) FILTER (WHERE rn <= v_limit),
--       '[]'::jsonb
--     ),
--     CASE
--       WHEN pg_catalog.count(*) > v_limit THEN (
--         SELECT pg_catalog.jsonb_build_object('v', sort_value::text, 'id', link_id)
--         FROM ranked
--         WHERE rn = v_limit
--       )
--       ELSE NULL
--     END
--   INTO v_items, v_next
--   FROM ranked;
--
--   RETURN pg_catalog.jsonb_build_object('items', v_items, 'next_cursor', v_next);
-- END;
-- $$;
--
-- DELETE FROM public.app_migrations WHERE version = '20261202000100';
--
-- COMMIT;
-- ============================================================================
