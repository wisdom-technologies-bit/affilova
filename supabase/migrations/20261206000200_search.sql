-- ============================================================================
-- 20261206000200_search.sql
--
-- The federated search behind the command palette.
--
-- The palette fans out to several sources at once. Every source is a small
-- function here, and every one of them is actor-scoped: it takes the caller's id
-- and returns only the rows that person may see, filtered by their own id or by
-- a role they actually hold. The browser never sends an owner id, and a wrong
-- role gets an empty array rather than an error, so a probe cannot learn what
-- exists.
--
-- The matching is the project's existing one: a prefix match first, then a
-- trigram similarity for typos. There is no LIKE anywhere, so a query
-- containing % or _ is a literal character and not a wildcard, and nothing can
-- be escaped wrongly. The query is trimmed, whitespace-collapsed and cut to 64
-- characters here as well as in TypeScript.
--
-- Depends on:
--   20261112000100_foundation.sql      (profiles, user_roles, app_migrations)
--   20261114000100_catalog.sql         (products, product_categories)
--   20261118000200_affiliate_tracking.sql (affiliate_links)
--   20261119000100_affiliate_read_models.sql (public.affiliate_marketplace)
--   20261121000200_account_vendor_read_models.sql (entitlements, orders)
--
-- Safe to run twice: every index is IF NOT EXISTS, every function is CREATE OR
-- REPLACE, every privilege is restated and the app_migrations row is inserted
-- ON CONFLICT DO NOTHING.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Why there is no new index here
--
-- Every function filters by ownership first (this vendor's products, this
-- affiliate's links) and only then compares text, and those owner columns are
-- already indexed. The fuzzy comparison is an explicit
-- `word_similarity(...) >= 0.45` rather than the `%` operator on purpose: the
-- operator reads its threshold from a session setting, so the same query could
-- answer differently on two connections. The marketplace keeps its own trigram
-- index and its own search function; nothing here duplicates them.
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- 2. public.search_query(text) -> text
--
-- One normaliser, so every source compares the same string: trimmed, internal
-- whitespace collapsed, cut to 64 characters, null when there is nothing left.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_query(p_q text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT nullif(
           pg_catalog.left(
             pg_catalog.regexp_replace(
               pg_catalog.btrim(coalesce(p_q, '')),
               '\s+', ' ', 'g'
             ),
             64
           ),
           ''
         );
$$;

-- ----------------------------------------------------------------------------
-- 3. public.search_holds_role(uuid, app_role[]) -> boolean
--
-- The one role check every staff source uses. A person's role rows are the only
-- thing consulted; nothing is inferred from a profile.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_holds_role(p_actor uuid, p_roles public.app_role[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_actor IS NOT NULL
     AND EXISTS (
           SELECT 1
           FROM public.user_roles ur
           WHERE ur.user_id = p_actor
             AND ur.role = ANY (p_roles)
             AND ur.status = 'active'
         );
$$;

-- ----------------------------------------------------------------------------
-- 4. public.search_marketplace_products(uuid, text, int) -> jsonb
--
-- Affiliate: the marketplace, searched by the function that already owns that
-- search (public.affiliate_marketplace). This one only re-shapes the answer, so
-- there is one implementation of marketplace search in the database, not two.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_marketplace_products(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
  v_page  jsonb;
BEGIN
  IF v_q IS NULL OR NOT public.search_holds_role(p_actor, ARRAY['affiliate']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  v_page := public.affiliate_marketplace(p_actor, v_q, NULL, NULL, 'newest', v_limit, NULL);

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       item ->> 'product_id',
                 'title',    item ->> 'title',
                 'subtitle', concat_ws(' · ', item ->> 'vendor_name', item ->> 'category_slug')
               )
               ORDER BY ordinality
             )
      FROM pg_catalog.jsonb_array_elements(coalesce(v_page -> 'items', '[]'::jsonb))
             WITH ORDINALITY AS t (item, ordinality)
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. public.search_my_links(uuid, text, int) -> jsonb
--
-- Affiliate: the person's own links, by short code, label or product title.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_my_links(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL OR NOT public.search_holds_role(p_actor, ARRAY['affiliate']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.code,
                 'subtitle', matches.subtitle
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.created_at DESC, matches.id
             )
      FROM (
        SELECT
          l.id,
          l.code,
          concat_ws(' · ', nullif(l.label, ''), p.title) AS subtitle,
          l.created_at,
          CASE
            WHEN pg_catalog.starts_with(pg_catalog.lower(l.code), pg_catalog.lower(v_q)) THEN 0
            WHEN pg_catalog.starts_with(pg_catalog.lower(p.title), pg_catalog.lower(v_q)) THEN 1
            ELSE 2
          END AS prefix,
          greatest(
            extensions.similarity(l.code, v_q),
            extensions.similarity(coalesce(l.label, ''), v_q),
            extensions.similarity(p.title, v_q)
          ) AS sim
        FROM public.affiliate_links l
        JOIN public.products p ON p.id = l.product_id
        WHERE l.affiliate_id = p_actor
          AND (
            pg_catalog.starts_with(pg_catalog.lower(l.code), pg_catalog.lower(v_q))
            OR pg_catalog.starts_with(pg_catalog.lower(p.title), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(coalesce(l.label, '')), pg_catalog.lower(v_q)) > 0
            OR pg_catalog.strpos(pg_catalog.lower(p.title), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, l.code) >= 0.45
            OR extensions.word_similarity(v_q, coalesce(l.label, '')) >= 0.45
            OR extensions.word_similarity(v_q, p.title) >= 0.45
          )
        ORDER BY prefix, sim DESC, l.created_at DESC
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. public.search_my_products(uuid, text, int) -> jsonb
--
-- Merchant: the person's own products, whatever their status.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_my_products(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL OR NOT public.search_holds_role(p_actor, ARRAY['vendor']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.title,
                 'subtitle', matches.status
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.created_at DESC, matches.id
             )
      FROM (
        SELECT
          p.id,
          p.title,
          p.status::text AS status,
          p.created_at,
          CASE WHEN pg_catalog.starts_with(pg_catalog.lower(p.title), pg_catalog.lower(v_q)) THEN 0 ELSE 1 END AS prefix,
          extensions.similarity(p.title, v_q) AS sim
        FROM public.products p
        WHERE p.vendor_id = p_actor
          AND (
            pg_catalog.starts_with(pg_catalog.lower(p.title), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(p.title), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, p.title) >= 0.45
          )
        ORDER BY prefix, sim DESC, p.created_at DESC
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. public.search_my_sales(uuid, text, int) -> jsonb
--
-- Merchant: orders that contain one of this vendor's items, by order number.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_my_sales(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL OR NOT public.search_holds_role(p_actor, ARRAY['vendor']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.number,
                 'subtitle', matches.title_snapshot
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.created_at DESC, matches.id
             )
      FROM (
        SELECT DISTINCT ON (o.id)
          o.id,
          o.number,
          oi.title_snapshot,
          o.created_at,
          CASE WHEN pg_catalog.starts_with(pg_catalog.lower(o.number), pg_catalog.lower(v_q)) THEN 0 ELSE 1 END AS prefix,
          extensions.similarity(o.number, v_q) AS sim
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
        WHERE oi.vendor_id = p_actor
          AND (
            pg_catalog.starts_with(pg_catalog.lower(o.number), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(o.number), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, o.number) >= 0.45
          )
        ORDER BY o.id, o.created_at DESC
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. public.search_my_affiliates(uuid, text, int) -> jsonb
--
-- Merchant: affiliates who have promoted this vendor's products. Display name
-- only: no username, no address, nothing that identifies a person off-platform.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_my_affiliates(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL OR NOT public.search_holds_role(p_actor, ARRAY['vendor']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.name,
                 'subtitle', 'Affiliate'
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.name
             )
      FROM (
        SELECT DISTINCT
          pr.id,
          coalesce(nullif(pg_catalog.btrim(pr.display_name), ''), 'Affiliate') AS name,
          CASE WHEN pg_catalog.starts_with(pg_catalog.lower(coalesce(pr.display_name, '')), pg_catalog.lower(v_q)) THEN 0 ELSE 1 END AS prefix,
          extensions.similarity(coalesce(pr.display_name, ''), v_q) AS sim
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        JOIN public.profiles pr ON pr.id = oi.affiliate_id
        WHERE oi.vendor_id = p_actor
          AND oi.affiliate_id IS NOT NULL
          AND (
            pg_catalog.starts_with(pg_catalog.lower(coalesce(pr.display_name, '')), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(coalesce(pr.display_name, '')), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, coalesce(pr.display_name, '')) >= 0.45
          )
        ORDER BY prefix, sim DESC, name
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. public.search_my_purchases(uuid, text, int) -> jsonb
--
-- Customer: the person's own entitlements, by product title or order number.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_my_purchases(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL OR p_actor IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.title,
                 'subtitle', matches.number
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.created_at DESC, matches.id
             )
      FROM (
        SELECT DISTINCT ON (e.id)
          e.id,
          p.title,
          o.number,
          o.created_at,
          CASE
            WHEN pg_catalog.starts_with(pg_catalog.lower(p.title), pg_catalog.lower(v_q)) THEN 0
            WHEN pg_catalog.starts_with(pg_catalog.lower(o.number), pg_catalog.lower(v_q)) THEN 1
            ELSE 2
          END AS prefix,
          greatest(extensions.similarity(p.title, v_q), extensions.similarity(o.number, v_q)) AS sim
        FROM public.entitlements e
        JOIN public.order_items oi ON oi.id = e.order_item_id
        JOIN public.orders o ON o.id = oi.order_id
        JOIN public.products p ON p.id = e.product_id
        WHERE e.buyer_user_id = p_actor
          AND (
            pg_catalog.starts_with(pg_catalog.lower(p.title), pg_catalog.lower(v_q))
            OR pg_catalog.starts_with(pg_catalog.lower(o.number), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(p.title), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, p.title) >= 0.45
            OR extensions.word_similarity(v_q, o.number) >= 0.45
          )
        ORDER BY e.id, prefix, sim DESC
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. public.search_admin_users(uuid, text, int) -> jsonb
--
-- Staff (admin, support): people, by name. The email is masked to its domain
-- before it leaves the database: "•••@example.com" is enough to tell two people
-- with the same name apart and is not an address.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_admin_users(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL
     OR NOT public.search_holds_role(p_actor, ARRAY['admin', 'support']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.name,
                 'subtitle', matches.masked
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.name
             )
      FROM (
        SELECT
          pr.id,
          coalesce(nullif(pg_catalog.btrim(pr.display_name), ''), 'Account') AS name,
          CASE
            WHEN pr.email IS NULL THEN NULL
            ELSE '•••@' || pg_catalog.split_part(pr.email::text, '@', 2)
          END AS masked,
          CASE WHEN pg_catalog.starts_with(pg_catalog.lower(coalesce(pr.display_name, '')), pg_catalog.lower(v_q)) THEN 0 ELSE 1 END AS prefix,
          extensions.similarity(coalesce(pr.display_name, ''), v_q) AS sim
        FROM public.profiles pr
        WHERE (
            pg_catalog.starts_with(pg_catalog.lower(coalesce(pr.display_name, '')), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(coalesce(pr.display_name, '')), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, coalesce(pr.display_name, '')) >= 0.45
          )
        ORDER BY prefix, sim DESC, name
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. public.search_admin_orders(uuid, text, int) -> jsonb
--
-- Staff (admin, support, finance): any order, by number.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_admin_orders(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL
     OR NOT public.search_holds_role(p_actor, ARRAY['admin', 'support', 'finance']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.number,
                 'subtitle', matches.status
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.created_at DESC, matches.id
             )
      FROM (
        SELECT
          o.id,
          o.number,
          o.status::text AS status,
          o.created_at,
          CASE WHEN pg_catalog.starts_with(pg_catalog.lower(o.number), pg_catalog.lower(v_q)) THEN 0 ELSE 1 END AS prefix,
          extensions.similarity(o.number, v_q) AS sim
        FROM public.orders o
        WHERE (
            pg_catalog.starts_with(pg_catalog.lower(o.number), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(o.number), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, o.number) >= 0.45
          )
        ORDER BY prefix, sim DESC, o.created_at DESC
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. public.search_admin_withdrawals(uuid, text, int) -> jsonb
--
-- Staff (admin, finance): any withdrawal, by reference.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_admin_withdrawals(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL
     OR NOT public.search_holds_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.reference,
                 'subtitle', matches.status
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.created_at DESC, matches.id
             )
      FROM (
        SELECT
          w.id,
          w.reference,
          w.status,
          w.created_at,
          CASE WHEN pg_catalog.starts_with(pg_catalog.lower(w.reference), pg_catalog.lower(v_q)) THEN 0 ELSE 1 END AS prefix,
          extensions.similarity(w.reference, v_q) AS sim
        FROM public.withdrawals w
        WHERE (
            pg_catalog.starts_with(pg_catalog.lower(w.reference), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(w.reference), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, w.reference) >= 0.45
          )
        ORDER BY prefix, sim DESC, w.created_at DESC
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 13. public.search_admin_products(uuid, text, int) -> jsonb
--
-- Staff (admin, moderator): products waiting for review, by title.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_admin_products(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL
     OR NOT public.search_holds_role(p_actor, ARRAY['admin', 'moderator']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.title,
                 'subtitle', 'Waiting for review'
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.created_at DESC, matches.id
             )
      FROM (
        SELECT
          p.id,
          p.title,
          p.created_at,
          CASE WHEN pg_catalog.starts_with(pg_catalog.lower(p.title), pg_catalog.lower(v_q)) THEN 0 ELSE 1 END AS prefix,
          extensions.similarity(p.title, v_q) AS sim
        FROM public.products p
        WHERE p.status = 'submitted'
          AND (
            pg_catalog.starts_with(pg_catalog.lower(p.title), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(p.title), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, p.title) >= 0.45
          )
        ORDER BY prefix, sim DESC, p.created_at DESC
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 14. public.search_admin_disputes(uuid, text, int) -> jsonb
--
-- Staff (admin, support, finance): open disputes, by order number.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_admin_disputes(
  p_actor uuid,
  p_q     text,
  p_limit int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q     text := public.search_query(p_q);
  v_limit int  := least(greatest(coalesce(p_limit, 5), 1), 5);
BEGIN
  IF v_q IS NULL
     OR NOT public.search_holds_role(p_actor, ARRAY['admin', 'support', 'finance']::public.app_role[]) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce(
    (
      SELECT pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id',       matches.id,
                 'title',    matches.number,
                 'subtitle', matches.outcome
               )
               ORDER BY matches.prefix, matches.sim DESC, matches.opened_at DESC, matches.id
             )
      FROM (
        SELECT
          d.id,
          o.number,
          d.outcome,
          d.opened_at,
          CASE WHEN pg_catalog.starts_with(pg_catalog.lower(o.number), pg_catalog.lower(v_q)) THEN 0 ELSE 1 END AS prefix,
          extensions.similarity(o.number, v_q) AS sim
        FROM public.order_disputes d
        JOIN public.orders o ON o.id = d.order_id
        WHERE d.outcome = 'open'
          AND (
            pg_catalog.starts_with(pg_catalog.lower(o.number), pg_catalog.lower(v_q))
            OR pg_catalog.strpos(pg_catalog.lower(o.number), pg_catalog.lower(v_q)) > 0
            OR extensions.word_similarity(v_q, o.number) >= 0.45
          )
        ORDER BY prefix, sim DESC, d.opened_at DESC
        LIMIT v_limit
      ) AS matches
    ),
    '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 15. Privileges: service role only, like every other reader in this project.
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.search_query(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_holds_role(uuid, public.app_role[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_marketplace_products(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_my_links(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_my_products(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_my_sales(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_my_affiliates(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_my_purchases(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_admin_users(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_admin_orders(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_admin_withdrawals(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_admin_products(uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_admin_disputes(uuid, text, int) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.search_query(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_holds_role(uuid, public.app_role[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_marketplace_products(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_my_links(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_my_products(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_my_sales(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_my_affiliates(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_my_purchases(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_admin_users(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_admin_orders(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_admin_withdrawals(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_admin_products(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_admin_disputes(uuid, text, int) TO service_role;

-- ----------------------------------------------------------------------------
-- 16. Record the migration
-- ----------------------------------------------------------------------------
INSERT INTO public.app_migrations (version, name)
VALUES ('20261206000200', 'search')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- ============================================================================
-- Rollback (commented, run by hand)
--
-- The indexes are dropped first, then the functions, then the row. Nothing else
-- in the database refers to any of them: the palette is the only caller.
--
-- BEGIN;
--
--   DROP FUNCTION IF EXISTS public.search_marketplace_products(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_my_links(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_my_products(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_my_sales(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_my_affiliates(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_my_purchases(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_admin_users(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_admin_orders(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_admin_withdrawals(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_admin_products(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_admin_disputes(uuid, text, int);
--   DROP FUNCTION IF EXISTS public.search_holds_role(uuid, public.app_role[]);
--   DROP FUNCTION IF EXISTS public.search_query(text);
--
--   DELETE FROM public.app_migrations WHERE version = '20261206000200';
-- COMMIT;
-- ============================================================================
