-- Verify 20261206000200_search. Every row must be true.
--
-- Structural checks only: that the functions exist with the signature the server
-- calls, that they are SECURITY DEFINER with a locked search_path, that the
-- indexes the prefix and trigram matches need are there, and that only the
-- service role may execute anything. The behaviour is proved by
-- supabase/tests/search_test.sh.

SELECT 'search is recorded in app_migrations' AS check,
       EXISTS (
         SELECT 1 FROM public.app_migrations
          WHERE version = '20261206000200' AND name = 'search'
       ) AS ok
UNION ALL
SELECT 'every source function exists with the (uuid, text, int) signature',
       (SELECT count(*) = 11
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname IN (
             'search_marketplace_products', 'search_my_links', 'search_my_products',
             'search_my_sales', 'search_my_affiliates', 'search_my_purchases',
             'search_admin_users', 'search_admin_orders', 'search_admin_withdrawals',
             'search_admin_products', 'search_admin_disputes'
           )
           AND pg_get_function_identity_arguments(p.oid) = 'p_actor uuid, p_q text, p_limit integer')
UNION ALL
SELECT 'the two helpers exist',
       (SELECT count(*) = 2
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND ((p.proname = 'search_query' AND pg_get_function_identity_arguments(p.oid) = 'p_q text')
             OR (p.proname = 'search_holds_role'
                 AND pg_get_function_identity_arguments(p.oid) = 'p_actor uuid, p_roles app_role[]')))
UNION ALL
SELECT 'every source function is SECURITY DEFINER with search_path locked',
       (SELECT bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=""'])
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname LIKE 'search\_%'
           AND p.proname <> 'search_query')
UNION ALL
SELECT 'no source function is callable by anon or authenticated',
       (SELECT count(*) = 0
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
          CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS acl
         WHERE n.nspname = 'public'
           AND p.proname LIKE 'search\_%'
           AND acl.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))
UNION ALL
SELECT 'the service role may execute every source function',
       (SELECT count(*) = 13
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname LIKE 'search\_%'
           AND has_function_privilege('service_role', p.oid, 'EXECUTE'))
UNION ALL
SELECT 'the fuzzy comparison uses an explicit threshold, not a session setting',
       (SELECT bool_and(pg_get_functiondef(p.oid) NOT LIKE '%OPERATOR(extensions.%')
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname LIKE 'search\_%')
UNION ALL
SELECT 'search_query trims, collapses whitespace and caps at 64 characters',
       (public.search_query('  lagos   guide  ') = 'lagos guide'
        AND pg_catalog.length(public.search_query(pg_catalog.repeat('a', 200))) = 64
        AND public.search_query('   ') IS NULL)
UNION ALL
SELECT 'search_holds_role reads roles and their status, and nothing else',
       (public.search_holds_role(NULL, ARRAY['admin']::public.app_role[]) = false)
UNION ALL
SELECT 'the marketplace source re-uses public.affiliate_marketplace rather than a copy',
       (SELECT pg_get_functiondef(p.oid) LIKE '%affiliate_marketplace(%'
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = 'search_marketplace_products')
UNION ALL
SELECT 'no source function selects a password, a token or an unmasked address',
       (SELECT bool_and(
                 pg_get_functiondef(p.oid) NOT LIKE '%password%'
                 AND pg_get_functiondef(p.oid) NOT LIKE '%token%'
                 AND (pg_get_functiondef(p.oid) NOT LIKE '%pr.email%'
                      OR pg_get_functiondef(p.oid) LIKE '%•••@%')
               )
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname LIKE 'search\_%')
;
