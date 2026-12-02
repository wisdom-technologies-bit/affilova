-- Verify 20261202000100_affiliate_link_stats_cover. Every row must be true.
--
-- Structural checks: that the function is still the function the application
-- calls (same five arguments, same return type, still SECURITY DEFINER with an
-- empty search_path, still stable), that its body still returns every key it
-- returned before and now also returns "cover_public_id", and that no browser
-- role can execute it.
-- The behaviour is proved by supabase/tests/affiliate_link_stats_cover_test.sh,
-- which calls the function against seeded rows and compares every value.

SELECT 'affiliate_link_stats_cover is recorded in app_migrations' AS check,
       EXISTS (
         SELECT 1
         FROM public.app_migrations
         WHERE version = '20261202000100'
           AND name = 'affiliate_link_stats_cover'
       ) AS ok
UNION ALL
SELECT 'affiliate_link_stats still takes the same five arguments and returns jsonb',
       (SELECT count(*) = 1
          FROM pg_proc p
         WHERE p.oid = 'public.affiliate_link_stats(uuid, date, date, int, jsonb)'::regprocedure
           AND p.prorettype = 'jsonb'::regtype
           AND p.pronargs = 5)
UNION ALL
SELECT 'affiliate_link_stats is still SECURITY DEFINER',
       (SELECT p.prosecdef
          FROM pg_proc p
         WHERE p.oid = 'public.affiliate_link_stats(uuid, date, date, int, jsonb)'::regprocedure)
UNION ALL
SELECT 'affiliate_link_stats still pins search_path to the empty string',
       (SELECT p.proconfig @> ARRAY['search_path=""']
          FROM pg_proc p
         WHERE p.oid = 'public.affiliate_link_stats(uuid, date, date, int, jsonb)'::regprocedure)
UNION ALL
SELECT 'affiliate_link_stats is still stable and still plpgsql',
       (SELECT p.provolatile = 's' AND p.prolang = (SELECT l.oid FROM pg_language l WHERE l.lanname = 'plpgsql')
          FROM pg_proc p
         WHERE p.oid = 'public.affiliate_link_stats(uuid, date, date, int, jsonb)'::regprocedure)
UNION ALL
SELECT 'the body returns the new key, read from the product''s cover image',
       (SELECT p.prosrc LIKE '%''cover_public_id'', cover_public_id%'
               AND p.prosrc LIKE '%FROM public.product_images i%'
               AND p.prosrc LIKE '%i.is_cover%'
          FROM pg_proc p
         WHERE p.oid = 'public.affiliate_link_stats(uuid, date, date, int, jsonb)'::regprocedure)
UNION ALL
SELECT 'the body still returns all ten keys it returned before',
       (SELECT p.prosrc LIKE '%''link_id'', link_id%'
               AND p.prosrc LIKE '%''code'', code%'
               AND p.prosrc LIKE '%''alias'', alias%'
               AND p.prosrc LIKE '%''label'', label%'
               AND p.prosrc LIKE '%''product_title'', product_title%'
               AND p.prosrc LIKE '%''status'', status%'
               AND p.prosrc LIKE '%''clicks'', clicks%'
               AND p.prosrc LIKE '%''unique_clicks'', unique_clicks%'
               AND p.prosrc LIKE '%''orders'', orders%'
               AND p.prosrc LIKE '%''commission_kobo'', commission_kobo%'
          FROM pg_proc p
         WHERE p.oid = 'public.affiliate_link_stats(uuid, date, date, int, jsonb)'::regprocedure)
UNION ALL
SELECT 'the filters, the ordering and the limit cap are unchanged',
       (SELECT p.prosrc LIKE '%WHERE l.affiliate_id = p_affiliate%'
               AND p.prosrc LIKE '%ORDER BY sort_value DESC, link_id DESC%'
               AND p.prosrc LIKE '%least(greatest(coalesce(p_limit, 20), 1), 50)%'
          FROM pg_proc p
         WHERE p.oid = 'public.affiliate_link_stats(uuid, date, date, int, jsonb)'::regprocedure)
UNION ALL
SELECT 'no browser role and not PUBLIC may execute it',
       (SELECT NOT EXISTS (
                 SELECT 1
                   FROM pg_proc p,
                        aclexplode(p.proacl) a
                  WHERE p.oid = 'public.affiliate_link_stats(uuid, date, date, int, jsonb)'::regprocedure
                    AND a.privilege_type = 'EXECUTE'
                    AND (a.grantee = 0
                         OR a.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'anon')
                         OR a.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'authenticated'))
               ))
UNION ALL
SELECT 'anon cannot execute it',
       NOT has_function_privilege('anon', 'public.affiliate_link_stats(uuid, date, date, int, jsonb)', 'EXECUTE')
UNION ALL
SELECT 'authenticated cannot execute it',
       NOT has_function_privilege('authenticated', 'public.affiliate_link_stats(uuid, date, date, int, jsonb)', 'EXECUTE')
UNION ALL
SELECT 'the service role can execute it',
       has_function_privilege('service_role', 'public.affiliate_link_stats(uuid, date, date, int, jsonb)', 'EXECUTE');
