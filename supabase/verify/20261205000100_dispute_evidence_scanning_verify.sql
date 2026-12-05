-- Verify 20261205000100_dispute_evidence_scanning. Every row must be true.
--
-- Structural checks only: the columns, the constraints, the table, the functions
-- and their privileges. The behaviour is proved by
-- supabase/tests/dispute_evidence_scanning_test.sh, which seeds a product file
-- and an evidence file and calls every function on both.

SELECT 'dispute_evidence_scanning is recorded in app_migrations' AS check,
       EXISTS (
         SELECT 1 FROM public.app_migrations
          WHERE version = '20261205000100' AND name = 'dispute_evidence_scanning'
       ) AS ok
UNION ALL
SELECT 'dispute_evidence has the eleven new columns',
       (SELECT count(*) = 11
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'dispute_evidence'
           AND column_name IN (
             'original_name', 'status', 'scan_detail', 'current_scan_id',
             'scan_requested_at', 'scanned_at', 'scan_attempts', 'sha256',
             'detected_mime', 'scan_engine', 'scan_signature_version'
           ))
UNION ALL
SELECT 'status defaults to uploaded and is not null',
       (SELECT is_nullable = 'NO' AND column_default LIKE '''uploaded''%'
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'dispute_evidence'
           AND column_name = 'status')
UNION ALL
SELECT 'scan_attempts defaults to zero and is not null',
       (SELECT is_nullable = 'NO' AND column_default LIKE '0%'
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'dispute_evidence'
           AND column_name = 'scan_attempts')
UNION ALL
SELECT 'the status check allows exactly pending and uploaded',
       (SELECT pg_get_constraintdef(oid) LIKE '%pending%uploaded%'
          FROM pg_constraint
         WHERE conrelid = 'public.dispute_evidence'::regclass
           AND conname = 'dispute_evidence_status_check')
UNION ALL
SELECT 'the scan_status check now speaks the product_files vocabulary',
       (SELECT pg_get_constraintdef(oid) LIKE '%rejected%'
           AND pg_get_constraintdef(oid) LIKE '%needs_review%'
          FROM pg_constraint
         WHERE conrelid = 'public.dispute_evidence'::regclass
           AND conname = 'dispute_evidence_scan_status_check')
UNION ALL
SELECT 'dispute_evidence_scan_events exists and is keyed on the scan id',
       (SELECT count(*) = 1
          FROM pg_constraint
         WHERE conrelid = 'public.dispute_evidence_scan_events'::regclass
           AND contype = 'u'
           AND pg_get_constraintdef(oid) LIKE '%scan_id%')
UNION ALL
SELECT 'the scan log cascades with its evidence row',
       (SELECT pg_get_constraintdef(oid) LIKE '%ON DELETE CASCADE%'
          FROM pg_constraint
         WHERE conrelid = 'public.dispute_evidence_scan_events'::regclass
           AND contype = 'f')
UNION ALL
SELECT 'the scan log has row level security on and no policy',
       (SELECT relrowsecurity
           AND NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = c.oid)
          FROM pg_class c
         WHERE c.oid = 'public.dispute_evidence_scan_events'::regclass)
UNION ALL
SELECT 'no browser role may read or write the scan log',
       (SELECT NOT has_table_privilege('anon', 'public.dispute_evidence_scan_events', 'SELECT')
           AND NOT has_table_privilege('authenticated', 'public.dispute_evidence_scan_events', 'SELECT')
           AND NOT has_table_privilege('anon', 'public.dispute_evidence_scan_events', 'INSERT')
           AND NOT has_table_privilege('authenticated', 'public.dispute_evidence_scan_events', 'INSERT'))
UNION ALL
SELECT 'the service role owns the scan log',
       (SELECT has_table_privilege('service_role', 'public.dispute_evidence_scan_events', 'SELECT')
           AND has_table_privilege('service_role', 'public.dispute_evidence_scan_events', 'INSERT')
           AND has_table_privilege('service_role', 'public.dispute_evidence_scan_events', 'DELETE'))
UNION ALL
SELECT 'get_file_scan_info reports the kind of object it found',
       (SELECT pg_get_function_result(oid) LIKE '%object_kind%'
           AND pg_get_function_result(oid) LIKE '%dispute_id%'
          FROM pg_proc
         WHERE oid = 'public.get_file_scan_info(uuid)'::regprocedure)
UNION ALL
SELECT 'list_files_due_for_scan returns the kind and the attempt count',
       (SELECT pg_get_function_result(oid) LIKE '%object_kind%'
           AND pg_get_function_result(oid) LIKE '%attempts%'
          FROM pg_proc
         WHERE oid = 'public.list_files_due_for_scan(int)'::regprocedure)
UNION ALL
SELECT 'add_dispute_evidence takes the name and then the id',
       (SELECT pronargs = 10
           AND pg_get_function_arguments(oid) LIKE '%p_original_name text%'
           AND pg_get_function_arguments(oid) LIKE '%p_id uuid%'
          FROM pg_proc
         WHERE oid = 'public.add_dispute_evidence(uuid, uuid, text, text, text, text, bigint, text, text, uuid)'::regprocedure)
UNION ALL
SELECT 'the six new evidence functions exist',
       (SELECT count(*) = 6
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'confirm_dispute_evidence_upload', 'purge_dispute_evidence_upload',
             'retry_dispute_evidence_scan', 'record_evidence_scan_result',
             'dispute_evidence_upload_target', 'dispute_evidence_download'
           ))
UNION ALL
SELECT 'no browser role may execute any of the new or changed functions',
       (SELECT count(*) = 0
          FROM pg_proc p
          CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(role_name)
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'get_file_scan_info', 'list_files_due_for_scan', 'request_file_scan',
             'mark_file_scanning', 'record_scan_result', 'record_evidence_scan_result',
             'add_dispute_evidence', 'confirm_dispute_evidence_upload',
             'purge_dispute_evidence_upload', 'retry_dispute_evidence_scan',
             'dispute_evidence_upload_target', 'dispute_evidence_download',
             'list_dispute_evidence'
           )
           AND has_function_privilege(r.role_name, p.oid, 'EXECUTE'))
UNION ALL
SELECT 'the service role may execute every scan and evidence function',
       (SELECT bool_and(has_function_privilege('service_role', p.oid, 'EXECUTE'))
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'get_file_scan_info', 'list_files_due_for_scan', 'request_file_scan',
             'mark_file_scanning', 'record_scan_result',
             'add_dispute_evidence', 'confirm_dispute_evidence_upload',
             'purge_dispute_evidence_upload', 'retry_dispute_evidence_scan',
             'dispute_evidence_upload_target', 'dispute_evidence_download',
             'list_dispute_evidence', 'remove_dispute_evidence'
           ))
UNION ALL
SELECT 'the old add_dispute_evidence signatures are gone',
       (SELECT count(*) = 0
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname = 'add_dispute_evidence'
           AND p.pronargs IN (8, 9))
UNION ALL
SELECT 'resolve_dispute is still the two-argument function it was',
       (SELECT count(*) = 1
          FROM pg_proc p
         WHERE p.oid = 'public.resolve_dispute(uuid, text)'::regprocedure
           AND p.pronargs = 2)
UNION ALL
SELECT 'no ledger, order, refund or payout function was redefined here',
       (SELECT count(*) = 0
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN (
             'post_order_paid', 'process_refund', 'request_withdrawal',
             'approve_withdrawal', 'complete_withdrawal', 'fail_withdrawal',
             'record_daily_reconciliation'
           )
           AND p.prosrc LIKE '%dispute_evidence_scan_events%');
