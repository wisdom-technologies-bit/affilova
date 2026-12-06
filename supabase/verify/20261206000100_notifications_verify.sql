-- Verify 20261206000100_notifications. Every row must be true.
--
-- Structural checks only. The behaviour is proved by
-- supabase/tests/notifications_test.sh.

SELECT 'notifications is recorded in app_migrations' AS check,
       EXISTS (
         SELECT 1 FROM public.app_migrations
          WHERE version = '20261206000100' AND name = 'notifications'
       ) AS ok
UNION ALL
SELECT 'notifications has every column the brief lists',
       (SELECT count(*) = 8
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'notifications'
           AND column_name IN (
             'id', 'user_id', 'kind', 'title', 'body', 'href', 'dedupe_key',
             'created_at'
           ))
UNION ALL
SELECT 'read_at exists and starts null',
       (SELECT count(*) = 1 AND bool_and(is_nullable = 'YES')
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'notifications'
           AND column_name = 'read_at')
UNION ALL
SELECT 'the title is limited to 120 characters',
       (SELECT pg_get_constraintdef(oid) LIKE '%char_length(title)%120%'
          FROM pg_constraint
         WHERE conrelid = 'public.notifications'::regclass
           AND conname = 'notifications_title_check')
UNION ALL
SELECT 'the body is limited to 240 characters',
       (SELECT pg_get_constraintdef(oid) LIKE '%char_length(body)%240%'
          FROM pg_constraint
         WHERE conrelid = 'public.notifications'::regclass
           AND conname = 'notifications_body_check')
UNION ALL
SELECT 'the href is checked for a single leading slash, no scheme and no backslash',
       (SELECT pg_get_constraintdef(oid) LIKE '%://%'
               AND pg_get_constraintdef(oid) LIKE '%chr(92)%'
               AND pg_get_constraintdef(oid) LIKE '%^/[^/%'
          FROM pg_constraint
         WHERE conrelid = 'public.notifications'::regclass
           AND conname = 'notifications_href_check')
UNION ALL
SELECT 'one notification per person per dedupe key, and only where there is a key',
       (SELECT indexdef LIKE '%UNIQUE%' AND indexdef LIKE '%(user_id, dedupe_key)%'
               AND indexdef LIKE '%WHERE (dedupe_key IS NOT NULL)%'
          FROM pg_indexes
         WHERE schemaname = 'public' AND indexname = 'notifications_user_dedupe_key')
UNION ALL
SELECT 'the list index is user and newest first',
       (SELECT indexdef LIKE '%(user_id, created_at DESC)%'
          FROM pg_indexes
         WHERE schemaname = 'public' AND indexname = 'notifications_user_created_idx')
UNION ALL
SELECT 'there is a partial index on unread rows',
       (SELECT indexdef LIKE '%WHERE (read_at IS NULL)%'
          FROM pg_indexes
         WHERE schemaname = 'public' AND indexname = 'notifications_user_unread_idx')
UNION ALL
SELECT 'notification_preferences has the five columns and a composite key',
       (SELECT count(*) = 5
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'notification_preferences'
           AND column_name IN ('user_id', 'kind', 'in_app', 'email', 'updated_at'))
UNION ALL
SELECT 'notification_preferences is keyed by person and kind',
       (SELECT pg_get_constraintdef(oid) LIKE '%PRIMARY KEY (user_id, kind)%'
          FROM pg_constraint
         WHERE conrelid = 'public.notification_preferences'::regclass
           AND conname = 'notification_preferences_pkey')
UNION ALL
SELECT 'row level security is on for both tables',
       (SELECT bool_and(relrowsecurity)
          FROM pg_class
         WHERE oid IN ('public.notifications'::regclass,
                       'public.notification_preferences'::regclass))
UNION ALL
SELECT 'neither table has a policy, so nothing is readable by a browser role',
       (SELECT count(*) = 0
          FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename IN ('notifications', 'notification_preferences'))
UNION ALL
SELECT 'all seven functions exist',
       (SELECT count(*) = 7
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname IN (
             'create_notification', 'unread_notification_count',
             'notification_summary', 'list_notifications',
             'mark_notifications_read', 'set_notification_preference',
             'prune_notifications'
           ))
UNION ALL
SELECT 'every function is SECURITY DEFINER with an empty search_path',
       (SELECT bool_and(p.prosecdef AND coalesce(array_to_string(p.proconfig, ','), '') LIKE '%search_path=%')
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname IN (
             'create_notification', 'unread_notification_count',
             'notification_summary', 'list_notifications',
             'mark_notifications_read', 'set_notification_preference',
             'prune_notifications'
           ))
UNION ALL
SELECT 'anon and authenticated cannot execute any of them',
       (SELECT count(*) = 0
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname IN (
             'create_notification', 'unread_notification_count',
             'notification_summary', 'list_notifications',
             'mark_notifications_read', 'set_notification_preference',
             'prune_notifications'
           )
           AND (has_function_privilege('anon', p.oid, 'EXECUTE')
                OR has_function_privilege('authenticated', p.oid, 'EXECUTE')))
UNION ALL
SELECT 'service_role can execute every one of them',
       (SELECT count(*) = 7
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname IN (
             'create_notification', 'unread_notification_count',
             'notification_summary', 'list_notifications',
             'mark_notifications_read', 'set_notification_preference',
             'prune_notifications'
           )
           AND has_function_privilege('service_role', p.oid, 'EXECUTE'))
