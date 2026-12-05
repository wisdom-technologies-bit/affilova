-- Verify 20261204000200_reconciliation_items. Every row must be true.
--
-- Structural checks only. The behaviour is proved by
-- supabase/tests/reconciliation_items_test.sh.

SELECT 'reconciliation_items is recorded in app_migrations' AS check,
       EXISTS (
         SELECT 1 FROM public.app_migrations
          WHERE version = '20261204000200' AND name = 'reconciliation_items'
       ) AS ok
UNION ALL
SELECT 'reconciliation_runs gained the day and the two counts',
       (SELECT count(*) = 3
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'reconciliation_runs'
           AND column_name IN ('run_date', 'transactions_checked', 'mismatches_found'))
UNION ALL
SELECT 'the counts are not null and default to zero',
       (SELECT bool_and(is_nullable = 'NO' AND column_default = '0')
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'reconciliation_runs'
           AND column_name IN ('transactions_checked', 'mismatches_found'))
UNION ALL
SELECT 'reconciliation_items exists with every column the brief lists',
       (SELECT count(*) = 12
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'reconciliation_items'
           AND column_name IN (
             'id', 'run_id', 'run_date', 'kind', 'reference', 'expected_kobo',
             'actual_kobo', 'status', 'note', 'resolved_by', 'resolved_at', 'created_at'
           ))
UNION ALL
SELECT 'the kind list is closed to the seven classes',
       (SELECT pg_get_constraintdef(oid) LIKE '%paid_at_paystack_not_here%settlement_total%'
          FROM pg_constraint
         WHERE conrelid = 'public.reconciliation_items'::regclass
           AND conname = 'reconciliation_items_kind_check')
UNION ALL
SELECT 'status is open or resolved',
       (SELECT pg_get_constraintdef(oid) LIKE '%open%resolved%'
          FROM pg_constraint
         WHERE conrelid = 'public.reconciliation_items'::regclass
           AND conname = 'reconciliation_items_status_check')
UNION ALL
SELECT 'one row per day, kind and reference',
       (SELECT pg_get_constraintdef(oid) LIKE '%UNIQUE (run_date, kind, reference)%'
          FROM pg_constraint
         WHERE conrelid = 'public.reconciliation_items'::regclass
           AND conname = 'reconciliation_items_one_per_day')
UNION ALL
SELECT 'a resolved item must carry a note, a resolver and a time',
       (SELECT pg_get_constraintdef(oid) LIKE '%status = ''resolved''%'
           AND pg_get_constraintdef(oid) LIKE '%note IS NOT NULL%'
           AND pg_get_constraintdef(oid) LIKE '%resolved_at IS NOT NULL%'
           AND pg_get_constraintdef(oid) LIKE '%resolved_by IS NOT NULL%'
          FROM pg_constraint
         WHERE conrelid = 'public.reconciliation_items'::regclass
           AND conname = 'reconciliation_items_resolved_check')
UNION ALL
SELECT 'an open item cannot carry a resolution',
       (SELECT pg_get_constraintdef(oid) LIKE '%status = ''open''%resolved_at IS NULL%'
          FROM pg_constraint
         WHERE conrelid = 'public.reconciliation_items'::regclass
           AND conname = 'reconciliation_items_resolved_check')
UNION ALL
SELECT 'reconciliation_items has row level security on and no policy',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reconciliation_items'::regclass)
       AND (SELECT count(*) = 0 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reconciliation_items')
UNION ALL
SELECT 'no browser role may read the items table',
       (SELECT NOT has_table_privilege('anon', 'public.reconciliation_items', 'SELECT')
           AND NOT has_table_privilege('authenticated', 'public.reconciliation_items', 'SELECT'))
UNION ALL
SELECT 'the four new functions are security definer with an empty search_path',
       (SELECT bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=""'])
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'record_daily_reconciliation', 'admin_reconciliation_items',
             'resolve_reconciliation_item', 'admin_reconciliation_overview'
           ))
UNION ALL
SELECT 'no browser role may execute any of them',
       (SELECT count(*) = 0
          FROM pg_proc p
          CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(role_name)
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'record_daily_reconciliation', 'admin_reconciliation_items',
             'resolve_reconciliation_item', 'admin_reconciliation_overview'
           )
           AND has_function_privilege(r.role_name, p.oid, 'EXECUTE'))
UNION ALL
SELECT 'the service role may execute all of them',
       (SELECT bool_and(has_function_privilege('service_role', p.oid, 'EXECUTE'))
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'record_daily_reconciliation', 'admin_reconciliation_items',
             'resolve_reconciliation_item', 'admin_reconciliation_overview'
           ))
UNION ALL
SELECT 'the old balance writer is untouched: still one argument',
       (SELECT count(*) = 1
          FROM pg_proc p
         WHERE p.oid = 'public.record_reconciliation_run(bigint)'::regprocedure
           AND p.pronargs = 1);
