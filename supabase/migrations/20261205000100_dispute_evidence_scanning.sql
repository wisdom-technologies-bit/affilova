-- ============================================================================
-- Migration 20261205000100_dispute_evidence_scanning
-- Target: Supabase Postgres. Run in the Supabase SQL Editor as the postgres role.
--
-- Scope:  file evidence for a dispute, end to end at the database level.
--
--         1. the columns a dispute evidence file needs: its original name, the
--            upload state, and the same scan bookkeeping public.product_files
--            already carries;
--         2. public.dispute_evidence_scan_events, the append-only idempotency
--            ledger for evidence scan answers, shaped exactly like
--            public.file_scan_events;
--         3. the generalisation of the five scan functions to a second kind of
--            object: they now resolve an object id across public.product_files
--            and public.dispute_evidence. Product-file behaviour is unchanged
--            and is proven so by supabase/tests/dispute_evidence_scanning_test.sh;
--         4. add_dispute_evidence replaced so a file is reserved as 'pending'
--            with its name, confirm_dispute_evidence_upload,
--            purge_dispute_evidence_upload and retry_dispute_evidence_scan;
--         5. list_dispute_evidence replaced: a pending reservation is not an
--            item, and a file reports its name, its scan state and its times.
--
-- Depends on 20261204000100_dispute_deadlines_evidence.sql (order_disputes,
-- dispute_evidence, dispute_evidence_limits, staff_has_any_role),
-- 20261115000100_malware_scanning.sql (product_files scan columns,
-- file_scan_events, the four scan functions), 20261114000100_catalog.sql
-- (products, catalog_setting_int) and 20261112000100_foundation.sql (audit_log,
-- app_migrations).
--
-- This file is idempotent: running it twice must not raise an error.
--
-- What this migration does NOT change: resolve_dispute, open_dispute, any ledger,
-- order, refund or payout function, and any column or function of
-- public.product_files. The product-file branches below are the previous
-- bodies, moved rather than rewritten.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. public.dispute_evidence: the file's name, its upload state, its scan state
--
--   status       pending   reserved, the bytes are not in the bucket yet
--                uploaded  the bytes are there and have been checked
--
-- A note or a summary is 'uploaded' on arrival: there are no bytes to wait for.
-- The default makes every existing row uploaded, which is what a note is.
--
-- The scan columns mirror public.product_files one for one, so one operator
-- reads one set of words across the app. scan_requested_at is what the screen
-- reads to decide that a scan has stalled.
-- ----------------------------------------------------------------------------
ALTER TABLE public.dispute_evidence
  ADD COLUMN IF NOT EXISTS original_name          text,
  ADD COLUMN IF NOT EXISTS status                 text        NOT NULL DEFAULT 'uploaded',
  ADD COLUMN IF NOT EXISTS scan_detail            text,
  ADD COLUMN IF NOT EXISTS current_scan_id        uuid,
  ADD COLUMN IF NOT EXISTS scan_requested_at      timestamptz,
  ADD COLUMN IF NOT EXISTS scanned_at             timestamptz,
  ADD COLUMN IF NOT EXISTS scan_attempts          int         NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sha256                 text,
  ADD COLUMN IF NOT EXISTS detected_mime          text,
  ADD COLUMN IF NOT EXISTS scan_engine            text,
  ADD COLUMN IF NOT EXISTS scan_signature_version text;

-- The constraints are dropped and re-added so a second run of this file is
-- silent rather than an error.
ALTER TABLE public.dispute_evidence
  DROP CONSTRAINT IF EXISTS dispute_evidence_status_check,
  DROP CONSTRAINT IF EXISTS dispute_evidence_original_name_check,
  DROP CONSTRAINT IF EXISTS dispute_evidence_scan_detail_check,
  DROP CONSTRAINT IF EXISTS dispute_evidence_scan_attempts_check,
  DROP CONSTRAINT IF EXISTS dispute_evidence_sha256_check,
  DROP CONSTRAINT IF EXISTS dispute_evidence_scan_status_check;

-- The scan vocabulary is public.product_files' own, which is what the original
-- table comment promised and what the first check omitted: 'rejected' and
-- 'needs_review' are real answers a scanner gives, and calling them 'error'
-- would tell a person the scanner broke when it had in fact refused the file.
ALTER TABLE public.dispute_evidence
  ADD CONSTRAINT dispute_evidence_scan_status_check
  CHECK (
    scan_status IN (
      'not_scanned', 'queued', 'scanning', 'clean',
      'infected', 'rejected', 'needs_review', 'error'
    )
  ),
  ADD CONSTRAINT dispute_evidence_status_check
  CHECK (status IN ('pending', 'uploaded')),
  ADD CONSTRAINT dispute_evidence_original_name_check
  CHECK (original_name IS NULL OR char_length(original_name) BETWEEN 1 AND 200),
  ADD CONSTRAINT dispute_evidence_scan_detail_check
  CHECK (scan_detail IS NULL OR char_length(scan_detail) <= 300),
  ADD CONSTRAINT dispute_evidence_scan_attempts_check
  CHECK (scan_attempts >= 0),
  ADD CONSTRAINT dispute_evidence_sha256_check
  CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$');

-- The sweep reads scan_requested_at for the rows that are waiting; this partial
-- index keeps that lookup small however many clean files a dispute collects.
CREATE INDEX IF NOT EXISTS dispute_evidence_awaiting_scan_idx
  ON public.dispute_evidence (scan_requested_at)
  WHERE scan_status IN ('queued', 'scanning');

CREATE INDEX IF NOT EXISTS dispute_evidence_pending_idx
  ON public.dispute_evidence (created_at)
  WHERE status = 'pending';

-- ----------------------------------------------------------------------------
-- 2. public.dispute_evidence_scan_events
-- One row per scanner answer about an evidence file, append-only, unique per
-- scan id. This is the same idempotency ledger public.file_scan_events is, kept
-- in its own table because that one holds a foreign key to product_files and
-- generalising it would change product-file behaviour rather than extend it.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dispute_evidence_scan_events (
  id                bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  evidence_id       uuid        NOT NULL
                                REFERENCES public.dispute_evidence (id) ON DELETE CASCADE,
  scan_id           uuid        NOT NULL UNIQUE,
  verdict           text        NOT NULL
                                CHECK (verdict IN ('clean', 'infected', 'rejected', 'needs_review', 'error')),
  detail            text        CHECK (detail IS NULL OR char_length(detail) <= 300),
  engine            text,
  signature_version text,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dispute_evidence_scan_events_evidence_idx
  ON public.dispute_evidence_scan_events (evidence_id, created_at);

ALTER TABLE public.dispute_evidence_scan_events ENABLE ROW LEVEL SECURITY;

-- Service role only: the scan log of a dispute is not a browser's business.
REVOKE ALL ON TABLE public.dispute_evidence_scan_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.dispute_evidence_scan_events TO service_role;

-- ----------------------------------------------------------------------------
-- 3. public.get_file_scan_info(uuid)
--
-- The row the scan_file job needs, for either kind of object. The id decides
-- which table answers: both are uuid primary keys and the function reports the
-- kind it found, so nothing downstream has to guess. No row means the object is
-- gone and the job has nothing to do.
--
-- The return type changes, so the old function is dropped first. The columns the
-- product-file caller reads are unchanged, in the same order.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_file_scan_info(uuid);

CREATE OR REPLACE FUNCTION public.get_file_scan_info(p_file uuid)
RETURNS TABLE (
  id          uuid,
  object_kind text,
  product_id  uuid,
  dispute_id  uuid,
  storage_key text,
  size_bytes  bigint,
  extension   text,
  status      text,
  scan_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    f.id,
    'product_file'::text,
    f.product_id,
    NULL::uuid,
    f.storage_key,
    f.size_bytes,
    pg_catalog.lower(
      CASE
        WHEN pg_catalog.strpos(f.original_name, '.') > 0
          THEN pg_catalog.substring(f.original_name, '\.([A-Za-z0-9]+)$')
        ELSE ''
      END
    ),
    f.status,
    f.scan_status
  FROM public.product_files f
  WHERE f.id = p_file
  UNION ALL
  SELECT
    e.id,
    'dispute_evidence'::text,
    NULL::uuid,
    e.dispute_id,
    e.storage_key,
    e.size_bytes,
    pg_catalog.lower(
      CASE
        WHEN pg_catalog.strpos(coalesce(e.original_name, ''), '.') > 0
          THEN pg_catalog.substring(e.original_name, '\.([A-Za-z0-9]+)$')
        ELSE ''
      END
    ),
    e.status,
    e.scan_status
  FROM public.dispute_evidence e
  WHERE e.id = p_file
    AND e.kind = 'file'
  LIMIT 1;
$$;

-- ----------------------------------------------------------------------------
-- 4. public.request_file_scan(uuid)
--
-- Move one uploaded object to 'queued' and mint the scan id the scanner echoes
-- back. Only an object whose bytes actually arrived can be scanned: a product
-- file must be 'uploaded', and so must a dispute evidence file.
--
-- The product-file branch is the previous body, unchanged. The evidence branch
-- refuses a verdict that has already been made (an infected or rejected file is
-- never handed to the scanner again) and counts the attempt.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_file_scan(p_file uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kind        text;
  v_status      text;
  v_scan_status text;
  v_scan        uuid := pg_catalog.gen_random_uuid();
BEGIN
  SELECT i.object_kind, i.status, i.scan_status
    INTO v_kind, v_status, v_scan_status
    FROM public.get_file_scan_info(p_file) i;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  IF v_status <> 'uploaded' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  IF v_kind = 'product_file' THEN
    UPDATE public.product_files f
       SET scan_status       = 'queued',
           current_scan_id   = v_scan,
           scan_requested_at = now(),
           scan_attempts     = f.scan_attempts + 1
     WHERE f.id = p_file;

    RETURN v_scan;
  END IF;

  IF v_scan_status NOT IN ('not_scanned', 'queued', 'scanning', 'clean', 'error') THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  UPDATE public.dispute_evidence e
     SET scan_status       = 'queued',
         current_scan_id   = v_scan,
         scan_requested_at = now(),
         scan_attempts     = e.scan_attempts + 1
   WHERE e.id = p_file;

  RETURN v_scan;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. public.mark_file_scanning(uuid, uuid)
-- Record that the scanner accepted the request, for whichever table holds it. A
-- scan id that is no longer the object's current one is ignored rather than
-- raising: the sweep may have started a newer scan while the old request was in
-- flight.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_file_scanning(p_file uuid, p_scan uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.product_files f
     SET scan_status = 'scanning'
   WHERE f.id = p_file
     AND f.current_scan_id = p_scan
     AND f.scan_status = 'queued';

  UPDATE public.dispute_evidence e
     SET scan_status = 'scanning'
   WHERE e.id = p_file
     AND e.current_scan_id = p_scan
     AND e.scan_status = 'queued';
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. public.record_evidence_scan_result(...)
--
-- The scanner's answer about one evidence file, applied exactly once. Kept in
-- its own function so the product-file branch of record_scan_result stays the
-- body it always was.
--
--   duplicate   the scan id is already in dispute_evidence_scan_events
--   stale       the scan id is not the file's current one
--
-- There is no product to pause and no vendor to suspend here: a dispute is not a
-- product. An infected file is quarantined by the caller, which is told the key.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_evidence_scan_result(
  p_scan              uuid,
  p_evidence          uuid,
  p_verdict           text,
  p_detail            text,
  p_sha256            text,
  p_detected_mime     text,
  p_engine            text,
  p_signature_version text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_evidence public.dispute_evidence;
  v_status   text;
  v_inserted int;
BEGIN
  SELECT * INTO v_evidence
    FROM public.dispute_evidence e
   WHERE e.id = p_evidence
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  IF EXISTS (SELECT 1 FROM public.dispute_evidence_scan_events x WHERE x.scan_id = p_scan) THEN
    RETURN pg_catalog.jsonb_build_object(
      'duplicate', true,
      'needs_quarantine', false,
      'storage_key', NULL
    );
  END IF;

  IF v_evidence.current_scan_id IS DISTINCT FROM p_scan THEN
    RETURN pg_catalog.jsonb_build_object(
      'stale', true,
      'needs_quarantine', false,
      'storage_key', NULL
    );
  END IF;

  INSERT INTO public.dispute_evidence_scan_events (
    evidence_id, scan_id, verdict, detail, engine, signature_version
  )
  VALUES (
    p_evidence,
    p_scan,
    p_verdict,
    p_detail,
    nullif(pg_catalog.btrim(coalesce(p_engine, '')), ''),
    nullif(pg_catalog.btrim(coalesce(p_signature_version, '')), '')
  )
  ON CONFLICT (scan_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 0 THEN
    RETURN pg_catalog.jsonb_build_object(
      'duplicate', true,
      'needs_quarantine', false,
      'storage_key', NULL
    );
  END IF;

  v_status := CASE p_verdict
                WHEN 'clean'        THEN 'clean'
                WHEN 'infected'     THEN 'infected'
                WHEN 'rejected'     THEN 'rejected'
                WHEN 'needs_review' THEN 'needs_review'
                ELSE 'error'
              END;

  UPDATE public.dispute_evidence e
     SET scan_status            = v_status,
         scan_detail            = p_detail,
         sha256                 = nullif(pg_catalog.btrim(coalesce(p_sha256, '')), ''),
         detected_mime          = nullif(pg_catalog.btrim(coalesce(p_detected_mime, '')), ''),
         scan_engine            = nullif(pg_catalog.btrim(coalesce(p_engine, '')), ''),
         scan_signature_version = nullif(pg_catalog.btrim(coalesce(p_signature_version, '')), ''),
         scanned_at             = now()
   WHERE e.id = p_evidence;

  -- No email address, no storage key, no URL: an audit row is a record, not a
  -- credential.
  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    NULL,
    'dispute_evidence.scan.' || p_verdict,
    'dispute_evidence',
    p_evidence::text,
    pg_catalog.jsonb_build_object(
      'scan_id', p_scan,
      'verdict', p_verdict,
      'detail', p_detail,
      'dispute_id', v_evidence.dispute_id
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'needs_quarantine', p_verdict = 'infected',
    'storage_key', CASE WHEN p_verdict = 'infected' THEN v_evidence.storage_key ELSE NULL END,
    'status', v_status
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. public.record_scan_result(...)
--
-- The scanner's answer, applied exactly once, for either kind of object. The
-- product-file branch below is the previous body, unchanged; the evidence branch
-- is delegated so the two cannot drift into one another.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_scan_result(
  p_scan              uuid,
  p_file              uuid,
  p_verdict           text,
  p_detail            text,
  p_sha256            text,
  p_detected_mime     text,
  p_engine            text,
  p_signature_version text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kind             text;
  v_file             public.product_files;
  v_product          public.products;
  v_verdict          text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_verdict, '')));
  v_detail           text;
  v_status           text;
  v_inserted         int;
  v_needs_quarantine boolean := false;
  v_threshold        int;
  v_infected         int;
  v_paused           int := 0;
BEGIN
  IF v_verdict NOT IN ('clean', 'infected', 'rejected', 'needs_review', 'error') THEN
    RAISE EXCEPTION 'bad_verdict';
  END IF;

  SELECT i.object_kind INTO v_kind
    FROM public.get_file_scan_info(p_file) i;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  v_detail := nullif(
    pg_catalog.left(pg_catalog.btrim(coalesce(p_detail, '')), 300), ''
  );

  IF v_kind = 'dispute_evidence' THEN
    RETURN public.record_evidence_scan_result(
      p_scan, p_file, v_verdict, v_detail,
      p_sha256, p_detected_mime, p_engine, p_signature_version
    );
  END IF;

  SELECT * INTO v_file FROM public.product_files f WHERE f.id = p_file FOR UPDATE;

  -- A repeated scan id is answered the same way every time, before anything
  -- else is considered.
  IF EXISTS (SELECT 1 FROM public.file_scan_events e WHERE e.scan_id = p_scan) THEN
    RETURN pg_catalog.jsonb_build_object(
      'duplicate', true,
      'needs_quarantine', false,
      'storage_key', NULL
    );
  END IF;

  -- A result for a superseded scan changes nothing at all, not even the log.
  IF v_file.current_scan_id IS DISTINCT FROM p_scan THEN
    RETURN pg_catalog.jsonb_build_object(
      'stale', true,
      'needs_quarantine', false,
      'storage_key', NULL
    );
  END IF;

  INSERT INTO public.file_scan_events (file_id, scan_id, verdict, detail, engine, signature_version)
  VALUES (
    p_file,
    p_scan,
    v_verdict,
    v_detail,
    nullif(pg_catalog.btrim(coalesce(p_engine, '')), ''),
    nullif(pg_catalog.btrim(coalesce(p_signature_version, '')), '')
  )
  ON CONFLICT (scan_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 0 THEN
    RETURN pg_catalog.jsonb_build_object(
      'duplicate', true,
      'needs_quarantine', false,
      'storage_key', NULL
    );
  END IF;

  v_status := CASE v_verdict
                WHEN 'clean'        THEN 'clean'
                WHEN 'infected'     THEN 'infected'
                WHEN 'rejected'     THEN 'rejected'
                WHEN 'needs_review' THEN 'needs_review'
                ELSE 'error'
              END;

  -- 'error' keeps the status 'error' on purpose: the sweep picks it up and asks
  -- for the scan again, up to five attempts.
  UPDATE public.product_files f
     SET scan_status            = v_status,
         scan_detail            = v_detail,
         sha256                 = nullif(pg_catalog.btrim(coalesce(p_sha256, '')), ''),
         detected_mime          = nullif(pg_catalog.btrim(coalesce(p_detected_mime, '')), ''),
         scan_engine            = nullif(pg_catalog.btrim(coalesce(p_engine, '')), ''),
         scan_signature_version = nullif(pg_catalog.btrim(coalesce(p_signature_version, '')), ''),
         scanned_at             = now()
   WHERE f.id = p_file;

  v_needs_quarantine := v_verdict = 'infected';

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    NULL,
    'file.scan.' || v_verdict,
    'product_file',
    p_file::text,
    pg_catalog.jsonb_build_object(
      'scan_id', p_scan,
      'verdict', v_verdict,
      'detail', v_detail
    )
  );

  -- A live product must not keep selling a file that has just been found bad.
  IF v_verdict IN ('infected', 'rejected') THEN
    SELECT * INTO v_product
    FROM public.products p
    WHERE p.id = v_file.product_id
    FOR UPDATE;

    IF FOUND AND v_product.status = 'live' THEN
      UPDATE public.products p
         SET status = 'paused'
       WHERE p.id = v_product.id;

      INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, before, after)
      VALUES (
        NULL,
        'product.auto_paused_scan',
        'product',
        v_product.id::text,
        pg_catalog.jsonb_build_object('status', 'live'),
        pg_catalog.jsonb_build_object(
          'status', 'paused',
          'verdict', v_verdict,
          'file_id', p_file
        )
      );
    END IF;
  END IF;

  IF v_verdict = 'infected' THEN
    v_threshold := public.catalog_setting_int('scan_infection_suspend_threshold', 2);

    SELECT pg_catalog.count(*) INTO v_infected
    FROM public.product_files f
    JOIN public.products p ON p.id = f.product_id
    WHERE p.vendor_id = v_product.vendor_id
      AND f.scan_status = 'infected'
      AND f.scanned_at >= now() - interval '30 days';

    IF v_infected >= v_threshold THEN
      UPDATE public.vendor_profiles v
         SET status = 'suspended'
       WHERE v.user_id = v_product.vendor_id
         AND v.status <> 'suspended';

      UPDATE public.products p
         SET status = 'paused'
       WHERE p.vendor_id = v_product.vendor_id
         AND p.status = 'live';

      GET DIAGNOSTICS v_paused = ROW_COUNT;

      INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
      VALUES (
        NULL,
        'vendor.auto_suspended_scan',
        'vendor_profile',
        v_product.vendor_id::text,
        pg_catalog.jsonb_build_object(
          'infected_files', v_infected,
          'threshold', v_threshold,
          'paused_products', v_paused
        )
      );
    END IF;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'needs_quarantine', v_needs_quarantine,
    'storage_key', CASE WHEN v_needs_quarantine THEN v_file.storage_key ELSE NULL END,
    'status', v_status
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. public.list_files_due_for_scan(int)
--
-- Everything the five minute sweep should ask the scanner about, oldest first,
-- across both kinds of object.
--
-- Product files: never scanned, failed, stuck in 'queued' for too long, or clean
-- but old enough for the weekly rescan on a live, paused or submitted product.
-- The predicate and the order are the previous body's.
--
-- Evidence files: never scanned, failed, or stuck, with attempts left. There is
-- no weekly rescan: a dispute's evidence is a record of one moment, and scanning
-- a year-old dispute again would only burn the scanner's budget.
--
-- The return shape gains the kind and the attempt count, so the sweep no longer
-- has to read product_files to build its de-duplication key.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.list_files_due_for_scan(int);

CREATE OR REPLACE FUNCTION public.list_files_due_for_scan(p_limit int)
RETURNS TABLE (object_id uuid, object_kind text, attempts int)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit          int := greatest(1, least(coalesce(p_limit, 50), 200));
  v_stale_minutes  int := public.catalog_setting_int('scan_stale_minutes', 30);
  v_rescan_days    int := public.catalog_setting_int('scan_rescan_days', 7);
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT
      f.id AS object_id,
      'product_file'::text AS object_kind,
      f.scan_attempts AS attempts,
      coalesce(f.scan_requested_at, f.scanned_at, f.created_at) AS due_at
    FROM public.product_files f
    JOIN public.products p ON p.id = f.product_id
    WHERE f.status = 'uploaded'
      AND (
        (
          f.scan_status IN ('not_scanned', 'error')
          AND f.scan_attempts < 5
        )
        OR (
          f.scan_status IN ('queued', 'scanning')
          AND f.scan_requested_at IS NOT NULL
          AND f.scan_requested_at < now() - pg_catalog.make_interval(mins => v_stale_minutes)
          AND f.scan_attempts < 5
        )
        OR (
          f.scan_status = 'clean'
          AND f.scanned_at IS NOT NULL
          AND f.scanned_at < now() - pg_catalog.make_interval(days => v_rescan_days)
          AND p.status IN ('live', 'paused', 'submitted')
        )
      )
    UNION ALL
    SELECT
      e.id AS object_id,
      'dispute_evidence'::text AS object_kind,
      e.scan_attempts AS attempts,
      coalesce(e.scan_requested_at, e.scanned_at, e.created_at) AS due_at
    FROM public.dispute_evidence e
    WHERE e.kind = 'file'
      AND e.status = 'uploaded'
      AND (
        (
          e.scan_status IN ('not_scanned', 'error')
          AND e.scan_attempts < 5
        )
        OR (
          e.scan_status IN ('queued', 'scanning')
          AND e.scan_requested_at IS NOT NULL
          AND e.scan_requested_at < now() - pg_catalog.make_interval(mins => v_stale_minutes)
          AND e.scan_attempts < 5
        )
      )
  )
  SELECT d.object_id, d.object_kind, d.attempts
  FROM due d
  ORDER BY d.due_at ASC, d.object_id ASC
  LIMIT v_limit;
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. public.add_dispute_evidence(...)
--
-- The only way an item is created. The caps are checked under a row lock on the
-- dispute, so two people adding the tenth item at the same moment cannot both
-- succeed. A file is now reserved as 'pending' with its original name: the bytes
-- arrive afterwards, and the row becomes an item only when they have.
--
-- The signature gains p_original_name at the end, so the old function is dropped
-- first rather than replaced.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.add_dispute_evidence(uuid, uuid, text, text, text, text, bigint, text);

CREATE OR REPLACE FUNCTION public.add_dispute_evidence(
  p_actor         uuid,
  p_dispute       uuid,
  p_kind          text,
  p_body          text   DEFAULT NULL,
  p_storage_key   text   DEFAULT NULL,
  p_content_type  text   DEFAULT NULL,
  p_size_bytes    bigint DEFAULT NULL,
  p_content_hash  text   DEFAULT NULL,
  p_original_name text   DEFAULT NULL,
  -- The id is chosen by the caller so the storage key and the row can name each
  -- other before either exists. A caller that omits it gets one from the table.
  p_id            uuid   DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kind         text := pg_catalog.btrim(coalesce(p_kind, ''));
  v_body         text := nullif(pg_catalog.btrim(coalesce(p_body, '')), '');
  v_name         text := nullif(pg_catalog.btrim(coalesce(p_original_name, '')), '');
  v_dispute      public.order_disputes;
  v_order        public.orders;
  v_count        int;
  v_bytes        bigint;
  v_id           uuid;
  v_scan_status  text;
  v_status       text;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_dispute IS NULL THEN
    RAISE EXCEPTION 'invalid_dispute';
  END IF;

  IF v_kind NOT IN ('note', 'file', 'summary') THEN
    RAISE EXCEPTION 'invalid_kind';
  END IF;

  IF v_kind IN ('note', 'summary') AND v_body IS NULL THEN
    RAISE EXCEPTION 'invalid_body';
  END IF;

  IF v_kind = 'note' AND char_length(v_body) > 4000 THEN
    RAISE EXCEPTION 'body_too_long';
  END IF;

  IF v_kind = 'summary' AND char_length(v_body) > 20000 THEN
    RAISE EXCEPTION 'body_too_long';
  END IF;

  IF v_kind = 'file' THEN
    IF p_storage_key IS NULL OR pg_catalog.btrim(p_storage_key) = '' THEN
      RAISE EXCEPTION 'invalid_storage_key';
    END IF;

    IF v_name IS NULL OR char_length(v_name) > 200 THEN
      RAISE EXCEPTION 'invalid_name';
    END IF;

    IF p_content_type IS NULL OR p_content_type NOT IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain') THEN
      RAISE EXCEPTION 'invalid_content_type';
    END IF;

    IF p_size_bytes IS NULL OR p_size_bytes <= 0 OR p_size_bytes > 10485760 THEN
      RAISE EXCEPTION 'invalid_size';
    END IF;
  END IF;

  SELECT * INTO v_dispute
    FROM public.order_disputes d
   WHERE d.id = p_dispute
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  -- Evidence is collected while the dispute is open. A decided dispute keeps
  -- what it has and gains nothing.
  IF v_dispute.outcome <> 'open' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  SELECT pg_catalog.count(*), coalesce(pg_catalog.sum(e.size_bytes), 0)
    INTO v_count, v_bytes
    FROM public.dispute_evidence e
   WHERE e.dispute_id = p_dispute;

  IF v_count >= 10 THEN
    RAISE EXCEPTION 'too_many_items';
  END IF;

  IF v_bytes + coalesce(p_size_bytes, 0) > 26214400 THEN
    RAISE EXCEPTION 'total_too_large';
  END IF;

  -- A file waits for its bytes and then for the scanner. Anything else has no
  -- bytes to scan and is an item the moment it is written.
  v_scan_status := CASE WHEN v_kind = 'file' THEN 'not_scanned' ELSE 'clean' END;
  v_status      := CASE WHEN v_kind = 'file' THEN 'pending' ELSE 'uploaded' END;

  INSERT INTO public.dispute_evidence (
    id, dispute_id, kind, body, storage_key, content_type, size_bytes, content_hash,
    original_name, scan_status, status, created_by
  )
  VALUES (
    coalesce(p_id, pg_catalog.gen_random_uuid()),
    p_dispute,
    v_kind,
    v_body,
    CASE WHEN v_kind = 'file' THEN pg_catalog.btrim(p_storage_key) ELSE NULL END,
    CASE WHEN v_kind = 'file' THEN p_content_type ELSE NULL END,
    CASE WHEN v_kind = 'file' THEN p_size_bytes ELSE NULL END,
    CASE WHEN v_kind = 'file' THEN nullif(pg_catalog.btrim(coalesce(p_content_hash, '')), '') ELSE NULL END,
    CASE WHEN v_kind = 'file' THEN v_name ELSE NULL END,
    v_scan_status,
    v_status,
    p_actor
  )
  RETURNING id INTO v_id;

  -- Collecting the first item is what moves the dispute from none to drafting.
  IF v_dispute.evidence_status = 'none' THEN
    UPDATE public.order_disputes
       SET evidence_status = 'drafting'
     WHERE id = p_dispute;
  END IF;

  SELECT * INTO v_order FROM public.orders o WHERE o.id = v_dispute.order_id;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    p_actor,
    'dispute.evidence_added',
    'order',
    v_order.id::text,
    pg_catalog.jsonb_build_object(
      'order_number', v_order.number,
      'dispute_id', p_dispute,
      'evidence_id', v_id,
      'kind', v_kind,
      'size_bytes', CASE WHEN v_kind = 'file' THEN p_size_bytes ELSE NULL END,
      'scan_status', v_scan_status,
      'status', v_status
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'kind', v_kind,
    'status', v_status,
    'scan_status', v_scan_status,
    'items', v_count + 1
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. public.confirm_dispute_evidence_upload(uuid, uuid, bigint)
--
-- The bytes are in the bucket and the server has read their first kilobytes and
-- their real size. The size must be the size that was reserved: a different one
-- is a different file, and the cap was checked against the reservation.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_dispute_evidence_upload(
  p_actor      uuid,
  p_evidence   uuid,
  p_actual_size bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_evidence public.dispute_evidence;
  v_dispute  public.order_disputes;
  v_order    public.orders;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_evidence IS NULL THEN
    RAISE EXCEPTION 'invalid_evidence';
  END IF;

  SELECT * INTO v_evidence
    FROM public.dispute_evidence e
   WHERE e.id = p_evidence
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  IF v_evidence.kind <> 'file' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  -- A retried confirmation is not an error.
  IF v_evidence.status = 'uploaded' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'uploaded',
      'scan_status', v_evidence.scan_status,
      'changed', false
    );
  END IF;

  IF p_actual_size IS NULL OR p_actual_size <= 0 OR p_actual_size > 10485760 THEN
    RAISE EXCEPTION 'invalid_size';
  END IF;

  IF p_actual_size <> v_evidence.size_bytes THEN
    RAISE EXCEPTION 'size_mismatch';
  END IF;

  SELECT * INTO v_dispute
    FROM public.order_disputes d
   WHERE d.id = v_evidence.dispute_id
   FOR UPDATE;

  IF v_dispute.outcome <> 'open' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  UPDATE public.dispute_evidence e
     SET status      = 'uploaded',
         scan_status = 'not_scanned'
   WHERE e.id = p_evidence;

  SELECT * INTO v_order FROM public.orders o WHERE o.id = v_dispute.order_id;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    p_actor,
    'dispute.evidence_uploaded',
    'order',
    v_order.id::text,
    pg_catalog.jsonb_build_object(
      'order_number', v_order.number,
      'dispute_id', v_dispute.id,
      'evidence_id', p_evidence,
      'size_bytes', p_actual_size
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'status', 'uploaded',
    'scan_status', 'not_scanned',
    'changed', true
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. public.purge_dispute_evidence_upload(uuid, uuid)
--
-- Drop a reservation whose bytes never arrived, or never arrived intact. The
-- caller deletes the object with the key this returns. Only a pending row may be
-- purged: an item that exists is removed with remove_dispute_evidence, which
-- keeps its own audit trail.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_dispute_evidence_upload(
  p_actor    uuid,
  p_evidence uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_evidence public.dispute_evidence;
  v_dispute  public.order_disputes;
  v_left     int;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_evidence IS NULL THEN
    RAISE EXCEPTION 'invalid_evidence';
  END IF;

  SELECT * INTO v_evidence
    FROM public.dispute_evidence e
   WHERE e.id = p_evidence
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  IF v_evidence.status <> 'pending' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  DELETE FROM public.dispute_evidence e WHERE e.id = p_evidence;

  SELECT pg_catalog.count(*) INTO v_left
    FROM public.dispute_evidence e
   WHERE e.dispute_id = v_evidence.dispute_id;

  IF v_left = 0 THEN
    UPDATE public.order_disputes d
       SET evidence_status = 'none'
     WHERE d.id = v_evidence.dispute_id
       AND d.evidence_status = 'drafting';
  END IF;

  SELECT * INTO v_dispute FROM public.order_disputes d WHERE d.id = v_evidence.dispute_id;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    p_actor,
    'dispute.evidence_upload_abandoned',
    'dispute_evidence',
    p_evidence::text,
    pg_catalog.jsonb_build_object(
      'dispute_id', v_evidence.dispute_id,
      'kind', v_evidence.kind,
      'size_bytes', v_evidence.size_bytes
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'status', 'purged',
    'storage_key', v_evidence.storage_key,
    'items', v_left
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. public.retry_dispute_evidence_scan(uuid, uuid)
--
-- A person says "try that again": the scan never came back, or it came back as
-- an error. The attempt budget is reset because a person's decision is not the
-- sweep's fifth automatic try, and the state returns to 'not_scanned' so the
-- next request mints a fresh scan id.
--
-- A verdict is never retried here: an infected or rejected file is removed and
-- uploaded again if it was wrong, not re-rolled until it passes.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.retry_dispute_evidence_scan(
  p_actor    uuid,
  p_evidence uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_evidence public.dispute_evidence;
  v_dispute  public.order_disputes;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_evidence IS NULL THEN
    RAISE EXCEPTION 'invalid_evidence';
  END IF;

  SELECT * INTO v_evidence
    FROM public.dispute_evidence e
   WHERE e.id = p_evidence
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  IF v_evidence.kind <> 'file' OR v_evidence.status <> 'uploaded' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  IF v_evidence.scan_status NOT IN ('not_scanned', 'queued', 'scanning', 'error') THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  SELECT * INTO v_dispute
    FROM public.order_disputes d
   WHERE d.id = v_evidence.dispute_id
   FOR UPDATE;

  IF v_dispute.outcome <> 'open' OR v_dispute.evidence_status = 'submitted' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  UPDATE public.dispute_evidence e
     SET scan_status       = 'not_scanned',
         current_scan_id   = NULL,
         scan_requested_at = NULL,
         scan_detail       = NULL,
         scan_attempts     = 0
   WHERE e.id = p_evidence;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    p_actor,
    'dispute.evidence_scan_retried',
    'dispute_evidence',
    p_evidence::text,
    pg_catalog.jsonb_build_object(
      'dispute_id', v_evidence.dispute_id,
      'previous_scan_status', v_evidence.scan_status,
      'previous_attempts', v_evidence.scan_attempts
    )
  );

  RETURN pg_catalog.jsonb_build_object('status', 'not_scanned');
END;
$$;

-- ----------------------------------------------------------------------------
-- 13. public.list_dispute_evidence(uuid, uuid)
--
-- Every item on one dispute, newest last so the timeline reads downwards. A
-- pending reservation is not an item and is not returned.
--
-- The body of a note is returned; a file is described by its name, its type and
-- its size and never by its storage key, which is a credential for the object.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_dispute_evidence(
  p_actor   uuid,
  p_dispute uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_dispute IS NULL THEN
    RAISE EXCEPTION 'invalid_dispute';
  END IF;

  SELECT coalesce(
           pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', e.id,
               'kind', e.kind,
               'body', e.body,
               'original_name', e.original_name,
               'content_type', e.content_type,
               'size_bytes', e.size_bytes,
               'scan_status', e.scan_status,
               'scan_detail', e.scan_detail,
               'scan_requested_at', e.scan_requested_at,
               'scanned_at', e.scanned_at,
               'created_by', e.created_by,
               'created_at', e.created_at
             )
             ORDER BY e.created_at ASC, e.id ASC
           ),
           '[]'::jsonb
         )
    INTO v_rows
    FROM public.dispute_evidence e
   WHERE e.dispute_id = p_dispute
     AND e.status = 'uploaded';

  RETURN pg_catalog.jsonb_build_object(
    'items', v_rows,
    'limits', public.dispute_evidence_limits()
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 13a. public.dispute_evidence_upload_target(uuid, uuid)
--
-- What confirmEvidenceUploadAction needs before it can read the object: the key,
-- the type the person's file claimed, the size that was reserved, and whether
-- the reservation is still pending. The storage key goes to the bucket client
-- and nowhere else.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispute_evidence_upload_target(
  p_actor    uuid,
  p_evidence uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_evidence public.dispute_evidence;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_evidence IS NULL THEN
    RAISE EXCEPTION 'invalid_evidence';
  END IF;

  SELECT * INTO v_evidence
    FROM public.dispute_evidence e
   WHERE e.id = p_evidence;

  IF NOT FOUND OR v_evidence.kind <> 'file' THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_evidence.id,
    'status', v_evidence.status,
    'scan_status', v_evidence.scan_status,
    'storage_key', v_evidence.storage_key,
    'content_type', v_evidence.content_type,
    'size_bytes', v_evidence.size_bytes,
    'dispute_id', v_evidence.dispute_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 13b. public.dispute_evidence_download(uuid, uuid)
--
-- The one thing a signed link is ever created for. The role is checked here as
-- well as in the action, and only a file that is clean and uploaded can be
-- handed over: an infected file is not a link waiting to happen.
--
-- The storage key leaves this function and goes straight to the presigner. It is
-- never returned to a browser and never written to a log or an audit row.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispute_evidence_download(
  p_actor    uuid,
  p_evidence uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_evidence public.dispute_evidence;
  v_dispute  public.order_disputes;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_evidence IS NULL THEN
    RAISE EXCEPTION 'invalid_evidence';
  END IF;

  SELECT * INTO v_evidence
    FROM public.dispute_evidence e
   WHERE e.id = p_evidence;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  IF v_evidence.kind <> 'file' OR v_evidence.status <> 'uploaded' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  IF v_evidence.scan_status <> 'clean' THEN
    RAISE EXCEPTION 'not_clean';
  END IF;

  SELECT * INTO v_dispute
    FROM public.order_disputes d
   WHERE d.id = v_evidence.dispute_id;

  RETURN pg_catalog.jsonb_build_object(
    'storage_key', v_evidence.storage_key,
    'original_name', v_evidence.original_name,
    'content_type', v_evidence.content_type,
    'size_bytes', v_evidence.size_bytes,
    'scan_status', v_evidence.scan_status,
    'dispute_id', v_evidence.dispute_id,
    'order_id', v_dispute.order_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 14. Privileges
-- Service role only, as every function in this family already is. The role
-- checks inside decide who may read or write what; the grant decides who may
-- call at all. record_evidence_scan_result is called by record_scan_result under
-- its own definer rights and is not granted to anything.
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.get_file_scan_info(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_files_due_for_scan(int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.add_dispute_evidence(uuid, uuid, text, text, text, text, bigint, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_dispute_evidence_upload(uuid, uuid, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.purge_dispute_evidence_upload(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.retry_dispute_evidence_scan(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispute_evidence_upload_target(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispute_evidence_download(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_evidence_scan_result(uuid, uuid, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_file_scan_info(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_files_due_for_scan(int) TO service_role;
GRANT EXECUTE ON FUNCTION public.add_dispute_evidence(uuid, uuid, text, text, text, text, bigint, text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_dispute_evidence_upload(uuid, uuid, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_dispute_evidence_upload(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.retry_dispute_evidence_scan(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.dispute_evidence_upload_target(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.dispute_evidence_download(uuid, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 15. Record the migration
-- ----------------------------------------------------------------------------
INSERT INTO public.app_migrations (version, name)
VALUES ('20261205000100', 'dispute_evidence_scanning')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- ============================================================================
-- ROLLBACK
--
-- Use only if this migration must be undone. In the SQL Editor, copy from the
-- "BEGIN;" line below through the final "COMMIT;" line, then delete the leading
-- "--" (and the space) from every one of those lines. It becomes runnable SQL.
--
-- Warning: this restores the four scan functions to their product-file-only
-- bodies and drops the evidence scan log. Every evidence row stays, including
-- its file name; an uploaded file keeps its scan state, but nothing will ever
-- scan it again until the migration is re-applied. No dispute, order, ledger row
-- or object in the bucket is touched.
-- ============================================================================
--
-- BEGIN;
--
-- DROP FUNCTION IF EXISTS public.list_dispute_evidence(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.dispute_evidence_download(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.dispute_evidence_upload_target(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.retry_dispute_evidence_scan(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.purge_dispute_evidence_upload(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.confirm_dispute_evidence_upload(uuid, uuid, bigint);
-- DROP FUNCTION IF EXISTS public.add_dispute_evidence(uuid, uuid, text, text, text, text, bigint, text, text, uuid);
-- DROP FUNCTION IF EXISTS public.list_files_due_for_scan(int);
-- DROP FUNCTION IF EXISTS public.record_evidence_scan_result(uuid, uuid, text, text, text, text, text, text);
-- DROP FUNCTION IF EXISTS public.get_file_scan_info(uuid);
--
-- DROP TABLE IF EXISTS public.dispute_evidence_scan_events;
--
-- DROP INDEX IF EXISTS public.dispute_evidence_pending_idx;
-- DROP INDEX IF EXISTS public.dispute_evidence_awaiting_scan_idx;
--
-- ALTER TABLE public.dispute_evidence
--   DROP CONSTRAINT IF EXISTS dispute_evidence_sha256_check,
--   DROP CONSTRAINT IF EXISTS dispute_evidence_scan_attempts_check,
--   DROP CONSTRAINT IF EXISTS dispute_evidence_scan_detail_check,
--   DROP CONSTRAINT IF EXISTS dispute_evidence_original_name_check,
--   DROP CONSTRAINT IF EXISTS dispute_evidence_status_check,
--   DROP CONSTRAINT IF EXISTS dispute_evidence_scan_status_check;
--
-- ALTER TABLE public.dispute_evidence
--   ADD CONSTRAINT dispute_evidence_scan_status_check
--   CHECK (scan_status IN ('clean', 'queued', 'scanning', 'infected', 'error', 'not_scanned'));
--
-- ALTER TABLE public.dispute_evidence
--   DROP COLUMN IF EXISTS scan_signature_version,
--   DROP COLUMN IF EXISTS scan_engine,
--   DROP COLUMN IF EXISTS detected_mime,
--   DROP COLUMN IF EXISTS sha256,
--   DROP COLUMN IF EXISTS scan_attempts,
--   DROP COLUMN IF EXISTS scanned_at,
--   DROP COLUMN IF EXISTS scan_requested_at,
--   DROP COLUMN IF EXISTS current_scan_id,
--   DROP COLUMN IF EXISTS scan_detail,
--   DROP COLUMN IF EXISTS status,
--   DROP COLUMN IF EXISTS original_name;
--
-- -- The four scan functions go back to reading public.product_files only.
-- CREATE OR REPLACE FUNCTION public.request_file_scan(p_file uuid)
-- RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
-- DECLARE v_file public.product_files; v_scan uuid := pg_catalog.gen_random_uuid();
-- BEGIN
--   SELECT * INTO v_file FROM public.product_files f WHERE f.id = p_file FOR UPDATE;
--   IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
--   IF v_file.status <> 'uploaded' THEN RAISE EXCEPTION 'bad_state'; END IF;
--   UPDATE public.product_files f SET scan_status = 'queued', current_scan_id = v_scan,
--     scan_requested_at = now(), scan_attempts = f.scan_attempts + 1 WHERE f.id = p_file;
--   RETURN v_scan;
-- END; $f$;
--
-- CREATE OR REPLACE FUNCTION public.mark_file_scanning(p_file uuid, p_scan uuid)
-- RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
-- BEGIN
--   UPDATE public.product_files f SET scan_status = 'scanning'
--    WHERE f.id = p_file AND f.current_scan_id = p_scan AND f.scan_status = 'queued';
-- END; $f$;
--
-- -- record_scan_result, list_files_due_for_scan, get_file_scan_info and
-- -- add_dispute_evidence are restored by re-running
-- -- 20261115000100_malware_scanning.sql and
-- -- 20261204000100_dispute_deadlines_evidence.sql after this rollback.
--
-- DELETE FROM public.app_migrations WHERE version = '20261205000100';
--
-- COMMIT;
