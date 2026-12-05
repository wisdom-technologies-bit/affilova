-- Verify 20261204000100_dispute_deadlines_evidence. Every row must be true.
--
-- Structural checks only: the columns, the constraints, the functions and their
-- privileges. The behaviour is proved by
-- supabase/tests/dispute_deadlines_evidence_test.sh, which seeds orders and
-- disputes and calls every function.

SELECT 'dispute_deadlines_evidence is recorded in app_migrations' AS check,
       EXISTS (
         SELECT 1 FROM public.app_migrations
          WHERE version = '20261204000100' AND name = 'dispute_deadlines_evidence'
       ) AS ok
UNION ALL
SELECT 'order_disputes has the four new columns',
       (SELECT count(*) = 4
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'order_disputes'
           AND column_name IN ('due_at', 'provider_dispute_id', 'evidence_status', 'evidence_submitted_at'))
UNION ALL
SELECT 'evidence_status defaults to none and is not null',
       (SELECT is_nullable = 'NO' AND column_default LIKE '''none''%'
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'order_disputes'
           AND column_name = 'evidence_status')
UNION ALL
SELECT 'the evidence_status check allows exactly the four documented values',
       (SELECT pg_get_constraintdef(oid) LIKE '%none%drafting%submitted%not_required%'
          FROM pg_constraint
         WHERE conrelid = 'public.order_disputes'::regclass
           AND conname = 'order_disputes_evidence_status_check')
UNION ALL
SELECT 'a submitted time cannot exist without the submitted state',
       (SELECT pg_get_constraintdef(oid) LIKE '%evidence_submitted_at IS NULL%'
          FROM pg_constraint
         WHERE conrelid = 'public.order_disputes'::regclass
           AND conname = 'order_disputes_evidence_submitted_at_check')
UNION ALL
SELECT 'dispute_evidence exists with every column the brief lists',
       (SELECT count(*) = 11
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'dispute_evidence'
           AND column_name IN (
             'id', 'dispute_id', 'kind', 'body', 'storage_key', 'content_type',
             'size_bytes', 'content_hash', 'scan_status', 'created_by', 'created_at'
           ))
UNION ALL
SELECT 'dispute_evidence kind is checked to note, file and summary',
       (SELECT pg_get_constraintdef(oid) LIKE '%note%file%summary%'
          FROM pg_constraint
         WHERE conrelid = 'public.dispute_evidence'::regclass
           AND conname = 'dispute_evidence_kind_check')
UNION ALL
SELECT 'a note must have a body and a file must not',
       (SELECT pg_get_constraintdef(oid) LIKE '%body IS NOT NULL%'
          FROM pg_constraint
         WHERE conrelid = 'public.dispute_evidence'::regclass
           AND conname = 'dispute_evidence_body_check')
UNION ALL
SELECT 'a file is capped at ten megabytes in the table itself',
       (SELECT pg_get_constraintdef(oid) LIKE '%10485760%'
          FROM pg_constraint
         WHERE conrelid = 'public.dispute_evidence'::regclass
           AND conname = 'dispute_evidence_file_check')
UNION ALL
SELECT 'dispute_evidence has row level security on',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.dispute_evidence'::regclass)
UNION ALL
SELECT 'dispute_evidence has no policy at all',
       (SELECT count(*) = 0 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'dispute_evidence')
UNION ALL
SELECT 'the evidence caps are the documented ones',
       (SELECT public.dispute_evidence_limits() = '{"max_items": 10, "max_total_bytes": 26214400, "max_file_bytes": 10485760, "max_note_chars": 4000}'::jsonb)
UNION ALL
SELECT 'every new function that reads a table is security definer with an empty search_path',
       (SELECT bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=""'])
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'record_dispute_deadline', 'dispute_deadline_targets',
             'add_dispute_evidence', 'list_dispute_evidence', 'remove_dispute_evidence',
             'set_dispute_evidence_status', 'admin_dispute_queue', 'admin_dispute_detail',
             'dispute_evidence_facts'
           ))
UNION ALL
SELECT 'the caps function reads nothing, so it runs as its caller',
       (SELECT NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""']
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname = 'dispute_evidence_limits')
UNION ALL
SELECT 'all ten new functions exist',
       (SELECT count(DISTINCT p.proname) = 10
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'record_dispute_deadline', 'dispute_deadline_targets', 'dispute_evidence_limits',
             'add_dispute_evidence', 'list_dispute_evidence', 'remove_dispute_evidence',
             'set_dispute_evidence_status', 'admin_dispute_queue', 'admin_dispute_detail',
             'dispute_evidence_facts'
           ))
UNION ALL
SELECT 'no browser role may execute any of them',
       (SELECT count(*) = 0
          FROM pg_proc p
          CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(role_name)
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'record_dispute_deadline', 'dispute_deadline_targets', 'dispute_evidence_limits',
             'add_dispute_evidence', 'list_dispute_evidence', 'remove_dispute_evidence',
             'set_dispute_evidence_status', 'admin_dispute_queue', 'admin_dispute_detail',
             'dispute_evidence_facts'
           )
           AND has_function_privilege(r.role_name, p.oid, 'EXECUTE'))
UNION ALL
SELECT 'the service role may execute all of them',
       (SELECT bool_and(has_function_privilege('service_role', p.oid, 'EXECUTE'))
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'record_dispute_deadline', 'dispute_deadline_targets', 'dispute_evidence_limits',
             'add_dispute_evidence', 'list_dispute_evidence', 'remove_dispute_evidence',
             'set_dispute_evidence_status', 'admin_dispute_queue', 'admin_dispute_detail',
             'dispute_evidence_facts'
           ))
UNION ALL
SELECT 'no browser role may read the evidence table',
       (SELECT NOT has_table_privilege('anon', 'public.dispute_evidence', 'SELECT')
           AND NOT has_table_privilege('authenticated', 'public.dispute_evidence', 'SELECT'))
UNION ALL
SELECT 'resolve_dispute is still the two-argument function it was',
       (SELECT count(*) = 1
          FROM pg_proc p
         WHERE p.oid = 'public.resolve_dispute(uuid, text)'::regprocedure
           AND p.pronargs = 2)
UNION ALL
SELECT 'open_dispute is still the two-argument function it was',
       (SELECT count(*) = 1
          FROM pg_proc p
         WHERE p.oid = 'public.open_dispute(text, text)'::regprocedure
           AND p.pronargs = 2);
