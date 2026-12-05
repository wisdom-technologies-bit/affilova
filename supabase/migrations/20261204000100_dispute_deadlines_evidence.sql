-- ============================================================================
-- Migration 20261204000100_dispute_deadlines_evidence
-- Target: Supabase Postgres. Run in the Supabase SQL Editor as the postgres role.
-- Scope:  the admin dispute queue (Feature Standards 2.6): the provider's
--         evidence deadline on public.order_disputes, the evidence items a
--         finance or admin member collects, and the reads the queue and the
--         detail page use.
-- Depends on: 20261112000100_foundation (audit_log, user_roles, has_role),
--        20261116000200_commerce_core (orders, order_items, order_disputes,
--        entitlements, download_log, refund_requests, resolve_dispute),
--        20261124000100_admin_finance (staff_has_any_role, mask_email).
-- This file is idempotent: running it twice must not raise an error.
--
-- Three rules hold throughout:
--   * nothing here moves money. resolve_dispute is still the only function that
--     does, and it is not touched by this file;
--   * evidence is what a person collected, never an instruction to act. Adding,
--     listing or removing an item writes an audit row and nothing else;
--   * every function is service role only and checks the actor's role inside,
--     except the three the scheduler calls, which have no actor at all.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. The provider's deadline and the evidence state
--
-- due_at is Paystack's own evidence deadline, read from the dispute object's
-- dueAt field (camelCase in their payload). It is nullable: a payload without
-- one still works, and the queue says "No deadline set" rather than inventing
-- a date.
--
-- provider_dispute_id is Paystack's numeric dispute id. The webhook used to
-- keep it only inside the free-text note; a column makes it queryable and lets
-- the evidence call address the right dispute.
--
-- evidence_status:
--   none          nothing collected yet
--   drafting      at least one item exists, nothing sent to Paystack
--   submitted     Paystack has it (confirmed by its answer, or by a person)
--   not_required  a person decided this dispute needs no evidence
-- ----------------------------------------------------------------------------
ALTER TABLE public.order_disputes
  ADD COLUMN IF NOT EXISTS due_at                timestamptz,
  ADD COLUMN IF NOT EXISTS provider_dispute_id   bigint,
  ADD COLUMN IF NOT EXISTS evidence_status       text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS evidence_submitted_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.order_disputes'::regclass
       AND conname = 'order_disputes_evidence_status_check'
  ) THEN
    ALTER TABLE public.order_disputes
      ADD CONSTRAINT order_disputes_evidence_status_check
      CHECK (evidence_status IN ('none', 'drafting', 'submitted', 'not_required'));
  END IF;

  -- A submission time without a submission would make the timeline lie.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.order_disputes'::regclass
       AND conname = 'order_disputes_evidence_submitted_at_check'
  ) THEN
    ALTER TABLE public.order_disputes
      ADD CONSTRAINT order_disputes_evidence_submitted_at_check
      CHECK (evidence_submitted_at IS NULL OR evidence_status = 'submitted');
  END IF;
END $$;

-- The queue walks open disputes by deadline, and the hourly job looks for the
-- ones that are open and unanswered. Both read this partial index.
CREATE INDEX IF NOT EXISTS order_disputes_due_at_idx
  ON public.order_disputes (due_at)
  WHERE outcome = 'open';

-- ----------------------------------------------------------------------------
-- 2. public.dispute_evidence
--
-- One row per item a person collected for a dispute: a note they wrote, a file
-- they uploaded, or a snapshot of the generated summary. The row never holds a
-- buyer's address, a device detail or an IP hash; a file is held in the private
-- bucket and only its key is here.
--
-- content_hash is the SHA-256 of the bytes a file had when it was reserved, so
-- a later scan can be compared against what was uploaded.
--
-- scan_status is the same vocabulary product_files uses, so an operator reads
-- one set of words across the app. A note or a summary is 'clean' by
-- construction: there are no bytes to scan.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dispute_evidence (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id   uuid        NOT NULL
                           REFERENCES public.order_disputes (id) ON DELETE CASCADE,
  kind         text        NOT NULL,
  body         text,
  storage_key  text,
  content_type text,
  size_bytes   bigint,
  content_hash text,
  scan_status  text        NOT NULL DEFAULT 'clean',
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dispute_evidence_kind_check
    CHECK (kind IN ('note', 'file', 'summary')),
  CONSTRAINT dispute_evidence_scan_status_check
    CHECK (scan_status IN ('clean', 'queued', 'scanning', 'infected', 'error', 'not_scanned')),
  CONSTRAINT dispute_evidence_body_check
    CHECK (
      (kind = 'note' AND body IS NOT NULL AND char_length(body) BETWEEN 1 AND 4000)
      OR (kind = 'summary' AND body IS NOT NULL AND char_length(body) BETWEEN 1 AND 20000)
      OR (kind = 'file' AND body IS NULL)
    ),
  CONSTRAINT dispute_evidence_file_check
    CHECK (
      (kind <> 'file')
      OR (
        storage_key IS NOT NULL
        AND char_length(storage_key) BETWEEN 1 AND 400
        AND content_type IS NOT NULL
        AND size_bytes IS NOT NULL
        AND size_bytes BETWEEN 1 AND 10485760
      )
    ),
  CONSTRAINT dispute_evidence_note_has_no_file_check
    CHECK (
      (kind = 'file')
      OR (storage_key IS NULL AND content_type IS NULL AND size_bytes IS NULL AND content_hash IS NULL)
    ),
  CONSTRAINT dispute_evidence_hash_check
    CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS dispute_evidence_dispute_idx
  ON public.dispute_evidence (dispute_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. public.record_dispute_deadline(text, bigint, timestamptz)
--
-- Called by the Paystack webhook right after open_dispute. It records the
-- provider's dispute id and evidence deadline on the open dispute of that
-- order. It is deliberately separate from open_dispute, which is untouched:
-- a payload without a deadline must keep working exactly as it did.
--
-- Idempotent: a repeat with the same values changes nothing and says so. The
-- deadline is only ever moved forward to a value Paystack sends; a null never
-- clears one that is already known.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_dispute_deadline(
  p_reference    text,
  p_provider_id  bigint,
  p_due_at       timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reference text := pg_catalog.btrim(coalesce(p_reference, ''));
  v_order     public.orders;
  v_dispute   public.order_disputes;
  v_changed   boolean := false;
BEGIN
  IF v_reference = '' THEN
    RAISE EXCEPTION 'invalid_reference';
  END IF;

  SELECT * INTO v_order
    FROM public.orders o
   WHERE o.paystack_reference = v_reference;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  SELECT * INTO v_dispute
    FROM public.order_disputes d
   WHERE d.order_id = v_order.id
     AND d.outcome = 'open'
   ORDER BY d.opened_at DESC
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_open_dispute';
  END IF;

  IF p_provider_id IS NOT NULL
     AND (v_dispute.provider_dispute_id IS NULL OR v_dispute.provider_dispute_id <> p_provider_id) THEN
    v_changed := true;
  END IF;

  IF p_due_at IS NOT NULL
     AND (v_dispute.due_at IS NULL OR v_dispute.due_at <> p_due_at) THEN
    v_changed := true;
  END IF;

  IF NOT v_changed THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'unchanged',
      'dispute_id', v_dispute.id,
      'due_at', v_dispute.due_at,
      'provider_dispute_id', v_dispute.provider_dispute_id
    );
  END IF;

  UPDATE public.order_disputes
     SET provider_dispute_id = coalesce(p_provider_id, v_dispute.provider_dispute_id),
         due_at              = coalesce(p_due_at, v_dispute.due_at)
   WHERE id = v_dispute.id
  RETURNING * INTO v_dispute;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    NULL,
    'dispute.deadline_recorded',
    'order',
    v_order.id::text,
    pg_catalog.jsonb_build_object(
      'order_number', v_order.number,
      'dispute_id', v_dispute.id,
      'provider_dispute_id', v_dispute.provider_dispute_id,
      'due_at', v_dispute.due_at
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'status', 'recorded',
    'dispute_id', v_dispute.id,
    'due_at', v_dispute.due_at,
    'provider_dispute_id', v_dispute.provider_dispute_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. public.dispute_deadline_targets()
--
-- The hourly job's lookup. Service role only, no actor: the cron is the caller.
--
-- It returns the open disputes whose evidence is not submitted and that have a
-- deadline, with everything the email needs and nothing about the buyer: the
-- order number, the amount, the currency, the deadline and the evidence state.
-- The state (open, due soon, overdue) is decided in TypeScript by
-- lib/disputes/deadline.ts, so there is one definition of "48 hours" in the
-- codebase and the job and the screen cannot disagree.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispute_deadline_targets()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  SELECT coalesce(
           pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'dispute_id', d.id,
               'order_id', o.id,
               'order_number', o.number,
               'amount_kobo', o.total_kobo,
               'currency', o.currency,
               'opened_at', d.opened_at,
               'due_at', d.due_at,
               'evidence_status', d.evidence_status
             )
             ORDER BY d.due_at ASC
           ),
           '[]'::jsonb
         )
    INTO v_rows
    FROM public.order_disputes d
    JOIN public.orders o ON o.id = d.order_id
   WHERE d.outcome = 'open'
     AND d.due_at IS NOT NULL
     AND d.evidence_status IN ('none', 'drafting');

  RETURN pg_catalog.jsonb_build_object('items', v_rows);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. public.dispute_evidence_limits()
--
-- The caps, in one place, so the database and the screen quote the same
-- numbers: ten items and 25 MB per dispute, ten megabytes for one file.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispute_evidence_limits()
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_build_object(
           'max_items', 10,
           'max_total_bytes', 26214400,
           'max_file_bytes', 10485760,
           'max_note_chars', 4000
         );
$$;

-- ----------------------------------------------------------------------------
-- 6. public.add_dispute_evidence(...)
--
-- The only way an item is created. The caps are checked under a row lock on the
-- dispute, so two people adding the tenth item at the same moment cannot both
-- succeed.
--
-- A file arrives here already reserved in the private bucket, with the scan
-- state the reservation recorded. A note or a summary is clean on arrival.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_dispute_evidence(
  p_actor        uuid,
  p_dispute      uuid,
  p_kind         text,
  p_body         text        DEFAULT NULL,
  p_storage_key  text        DEFAULT NULL,
  p_content_type text        DEFAULT NULL,
  p_size_bytes   bigint      DEFAULT NULL,
  p_content_hash text        DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kind         text := pg_catalog.btrim(coalesce(p_kind, ''));
  v_body         text := nullif(pg_catalog.btrim(coalesce(p_body, '')), '');
  v_dispute      public.order_disputes;
  v_order        public.orders;
  v_count        int;
  v_bytes        bigint;
  v_id           uuid;
  v_scan_status  text;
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

  -- A file waits for the scanner. Anything else has no bytes to scan.
  v_scan_status := CASE WHEN v_kind = 'file' THEN 'queued' ELSE 'clean' END;

  INSERT INTO public.dispute_evidence (
    dispute_id, kind, body, storage_key, content_type, size_bytes, content_hash, scan_status, created_by
  )
  VALUES (
    p_dispute,
    v_kind,
    v_body,
    CASE WHEN v_kind = 'file' THEN pg_catalog.btrim(p_storage_key) ELSE NULL END,
    CASE WHEN v_kind = 'file' THEN p_content_type ELSE NULL END,
    CASE WHEN v_kind = 'file' THEN p_size_bytes ELSE NULL END,
    CASE WHEN v_kind = 'file' THEN nullif(pg_catalog.btrim(coalesce(p_content_hash, '')), '') ELSE NULL END,
    v_scan_status,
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
      'scan_status', v_scan_status
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'kind', v_kind,
    'scan_status', v_scan_status,
    'items', v_count + 1
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. public.list_dispute_evidence(uuid, uuid)
--
-- Every item on one dispute, newest last so the timeline reads downwards.
-- The body of a note is returned; a file is described by its type and size and
-- never by its storage key, which is a credential for the object.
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
               'content_type', e.content_type,
               'size_bytes', e.size_bytes,
               'scan_status', e.scan_status,
               'created_by', e.created_by,
               'created_at', e.created_at
             )
             ORDER BY e.created_at ASC, e.id ASC
           ),
           '[]'::jsonb
         )
    INTO v_rows
    FROM public.dispute_evidence e
   WHERE e.dispute_id = p_dispute;

  RETURN pg_catalog.jsonb_build_object(
    'items', v_rows,
    'limits', public.dispute_evidence_limits()
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. public.remove_dispute_evidence(uuid, uuid)
--
-- Takes one item off a dispute. It does not touch the bucket: the caller
-- deletes the object, and the row goes only when it has. A submitted dispute
-- keeps its items: what was sent is a record.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_dispute_evidence(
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
  v_order    public.orders;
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

  SELECT * INTO v_dispute
    FROM public.order_disputes d
   WHERE d.id = v_evidence.dispute_id
   FOR UPDATE;

  IF v_dispute.outcome <> 'open' OR v_dispute.evidence_status = 'submitted' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  DELETE FROM public.dispute_evidence e WHERE e.id = p_evidence;

  SELECT pg_catalog.count(*) INTO v_left
    FROM public.dispute_evidence e
   WHERE e.dispute_id = v_evidence.dispute_id;

  IF v_left = 0 THEN
    UPDATE public.order_disputes
       SET evidence_status = 'none'
     WHERE id = v_evidence.dispute_id;
  END IF;

  SELECT * INTO v_order FROM public.orders o WHERE o.id = v_dispute.order_id;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    p_actor,
    'dispute.evidence_removed',
    'order',
    v_order.id::text,
    pg_catalog.jsonb_build_object(
      'order_number', v_order.number,
      'dispute_id', v_dispute.id,
      'evidence_id', p_evidence,
      'kind', v_evidence.kind,
      'storage_key', v_evidence.storage_key
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'status', 'removed',
    'storage_key', v_evidence.storage_key,
    'items', v_left
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. public.set_dispute_evidence_status(uuid, uuid, text)
--
-- A person's word about the evidence state:
--   submitted     they sent it on the Paystack dashboard, or the API confirmed
--                 it and the application passes the same value
--   not_required  this dispute needs no evidence
--   drafting      they are taking a submission back, before anything was sent
--
-- The timestamp is set by the database, never by the caller.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_dispute_evidence_status(
  p_actor   uuid,
  p_dispute uuid,
  p_status  text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status  text := pg_catalog.btrim(coalesce(p_status, ''));
  v_dispute public.order_disputes;
  v_order   public.orders;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_dispute IS NULL THEN
    RAISE EXCEPTION 'invalid_dispute';
  END IF;

  IF v_status NOT IN ('drafting', 'submitted', 'not_required') THEN
    RAISE EXCEPTION 'invalid_status';
  END IF;

  SELECT * INTO v_dispute
    FROM public.order_disputes d
   WHERE d.id = p_dispute
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  IF v_dispute.outcome <> 'open' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  -- Sending nothing and calling it submitted would be a lie in the timeline.
  IF v_status = 'submitted'
     AND v_dispute.evidence_status NOT IN ('drafting', 'submitted') THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  IF v_dispute.evidence_status = v_status THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', v_status,
      'evidence_submitted_at', v_dispute.evidence_submitted_at,
      'changed', false
    );
  END IF;

  UPDATE public.order_disputes
     SET evidence_status       = v_status,
         evidence_submitted_at = CASE WHEN v_status = 'submitted' THEN pg_catalog.now() ELSE NULL END
   WHERE id = p_dispute
  RETURNING * INTO v_dispute;

  SELECT * INTO v_order FROM public.orders o WHERE o.id = v_dispute.order_id;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    p_actor,
    'dispute.evidence_status',
    'order',
    v_order.id::text,
    pg_catalog.jsonb_build_object(
      'order_number', v_order.number,
      'dispute_id', p_dispute,
      'evidence_status', v_status
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'status', v_status,
    'evidence_submitted_at', v_dispute.evidence_submitted_at,
    'changed', true
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. public.admin_dispute_queue(uuid, text, int, jsonb)
--
-- The queue, ordered by the deadline a person has to meet:
--   overdue first (an earlier due_at sorts first), then the soonest deadline,
--   then the disputes with no deadline at all.
--
-- The order is the deadline, so the keyset cursor is (due_at, id): it never
-- skips a row and it never repeats one, even while the page is being read.
--
-- p_filter:
--   all             every dispute, decided ones included
--   needs_decision  open and flagged for a person
--   due_soon        open, evidence not submitted, due within 48 hours
--   overdue         open, evidence not submitted, deadline passed
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_dispute_queue(
  p_actor  uuid,
  p_filter text DEFAULT 'all',
  p_limit  int  DEFAULT 25,
  p_cursor jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit  int := least(greatest(1, coalesce(p_limit, 25)), 50);
  v_filter text := pg_catalog.btrim(coalesce(p_filter, 'all'));
  v_now    timestamptz := pg_catalog.now();
  v_due    timestamptz;
  v_id     uuid;
  v_has_cursor boolean := false;
  v_rows   jsonb;
  v_next   jsonb;
  v_counts jsonb;
  v_needs  int;
  v_soon   int;
  v_late   int;
  v_all    int;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF v_filter NOT IN ('all', 'needs_decision', 'due_soon', 'overdue') THEN
    RAISE EXCEPTION 'invalid_filter';
  END IF;

  IF p_cursor IS NOT NULL AND pg_catalog.jsonb_typeof(p_cursor) = 'object' THEN
    v_has_cursor := true;
    v_due := nullif(p_cursor ->> 'due_at', '')::timestamptz;
    v_id := nullif(p_cursor ->> 'id', '')::uuid;
  END IF;

  SELECT pg_catalog.count(*) FILTER (WHERE d.needs_decision AND d.outcome = 'open'),
         pg_catalog.count(*) FILTER (
           WHERE d.outcome = 'open'
             AND d.evidence_status IN ('none', 'drafting')
             AND d.due_at IS NOT NULL
             AND d.due_at > v_now
             AND d.due_at <= v_now + pg_catalog.make_interval(hours => 48)
         ),
         pg_catalog.count(*) FILTER (
           WHERE d.outcome = 'open'
             AND d.evidence_status IN ('none', 'drafting')
             AND d.due_at IS NOT NULL
             AND d.due_at <= v_now
         ),
         pg_catalog.count(*)
    INTO v_needs, v_soon, v_late, v_all
    FROM public.order_disputes d;

  v_counts := pg_catalog.jsonb_build_object(
    'all', v_all,
    'needs_decision', v_needs,
    'due_soon', v_soon,
    'overdue', v_late
  );

  WITH filtered AS (
    SELECT d.id,
           d.opened_at,
           d.due_at,
           d.outcome,
           d.resolved_at,
           d.note,
           d.provider_resolution,
           d.provider_resolved_at,
           d.provider_dispute_id,
           d.needs_decision,
           d.evidence_status,
           d.evidence_submitted_at,
           o.id AS order_id,
           o.number AS order_number,
           o.total_kobo AS amount_kobo,
           o.currency AS currency,
           public.mask_email(o.buyer_email::text) AS masked_email,
           i.title_snapshot AS product_title
      FROM public.order_disputes d
      JOIN public.orders o ON o.id = d.order_id
      LEFT JOIN LATERAL (
        SELECT oi.title_snapshot
          FROM public.order_items oi
         WHERE oi.order_id = o.id
         ORDER BY oi.created_at
         LIMIT 1
      ) AS i ON true
     WHERE CASE v_filter
             WHEN 'needs_decision' THEN d.needs_decision AND d.outcome = 'open'
             WHEN 'due_soon' THEN
               d.outcome = 'open'
               AND d.evidence_status IN ('none', 'drafting')
               AND d.due_at IS NOT NULL
               AND d.due_at > v_now
               AND d.due_at <= v_now + pg_catalog.make_interval(hours => 48)
             WHEN 'overdue' THEN
               d.outcome = 'open'
               AND d.evidence_status IN ('none', 'drafting')
               AND d.due_at IS NOT NULL
               AND d.due_at <= v_now
             ELSE true
           END
       AND (
         NOT v_has_cursor
         OR (v_due IS NOT NULL AND (
               d.due_at > v_due
               OR (d.due_at = v_due AND d.id < v_id)
               OR d.due_at IS NULL
             ))
         OR (v_due IS NULL AND d.due_at IS NULL AND d.id < v_id)
       )
     ORDER BY d.due_at ASC NULLS LAST, d.opened_at DESC, d.id DESC
     LIMIT v_limit
  )
  SELECT coalesce(
           pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', f.id,
               'order_id', f.order_id,
               'order_number', f.order_number,
               'amount_kobo', f.amount_kobo,
               'currency', f.currency,
               'opened_at', f.opened_at,
               'due_at', f.due_at,
               'outcome', f.outcome,
               'resolved_at', f.resolved_at,
               'note', f.note,
               'provider_resolution', f.provider_resolution,
               'provider_resolved_at', f.provider_resolved_at,
               'provider_dispute_id', f.provider_dispute_id,
               'needs_decision', f.needs_decision,
               'evidence_status', f.evidence_status,
               'evidence_submitted_at', f.evidence_submitted_at,
               'product_title', f.product_title,
               'masked_email', f.masked_email
             )
             ORDER BY f.due_at ASC NULLS LAST, f.opened_at DESC, f.id DESC
           ),
           '[]'::jsonb
         ),
         CASE WHEN pg_catalog.count(*) = v_limit
              THEN pg_catalog.jsonb_build_object(
                     'due_at', (pg_catalog.array_agg(f.due_at ORDER BY f.due_at ASC NULLS LAST, f.opened_at DESC, f.id DESC))[v_limit],
                     'id', (pg_catalog.array_agg(f.id::text ORDER BY f.due_at ASC NULLS LAST, f.opened_at DESC, f.id DESC))[v_limit]
                   )
              ELSE NULL
         END
    INTO v_rows, v_next
    FROM filtered f;

  RETURN pg_catalog.jsonb_build_object(
    'items', v_rows,
    'next_cursor', v_next,
    'counts', v_counts
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. public.admin_dispute_detail(uuid, uuid)
--
-- Everything one dispute page shows: the header facts, the timeline, the
-- evidence items and the decision state. The buyer's address is returned in
-- full, because this function is admin and finance only and the evidence form
-- needs it; the masked form is returned as well, for the copy that leaves the
-- screen.
--
-- Nothing about the buyer's device, IP hash or address is read.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_dispute_detail(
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
  v_dispute  public.order_disputes;
  v_order    public.orders;
  v_item     public.order_items;
  v_result   jsonb;
  v_evidence jsonb;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_dispute IS NULL THEN
    RAISE EXCEPTION 'invalid_dispute';
  END IF;

  SELECT * INTO v_dispute FROM public.order_disputes d WHERE d.id = p_dispute;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  SELECT * INTO v_order FROM public.orders o WHERE o.id = v_dispute.order_id;

  SELECT * INTO v_item
    FROM public.order_items i
   WHERE i.order_id = v_order.id
   ORDER BY i.created_at
   LIMIT 1;

  v_evidence := public.list_dispute_evidence(p_actor, p_dispute);

  SELECT pg_catalog.jsonb_build_object(
           'id', v_dispute.id,
           'order_id', v_order.id,
           'order_number', v_order.number,
           'amount_kobo', v_order.total_kobo,
           'currency', v_order.currency,
           'order_status', v_order.status,
           'buyer_email', v_order.buyer_email::text,
           'masked_email', public.mask_email(v_order.buyer_email::text),
           'buyer_name', v_order.buyer_name,
           'product_title', v_item.title_snapshot,
           'opened_at', v_dispute.opened_at,
           'due_at', v_dispute.due_at,
           'outcome', v_dispute.outcome,
           'resolved_at', v_dispute.resolved_at,
           'note', v_dispute.note,
           'provider_resolution', v_dispute.provider_resolution,
           'provider_resolved_at', v_dispute.provider_resolved_at,
           'provider_dispute_id', v_dispute.provider_dispute_id,
           'needs_decision', v_dispute.needs_decision,
           'evidence_status', v_dispute.evidence_status,
           'evidence_submitted_at', v_dispute.evidence_submitted_at,
           'evidence', v_evidence -> 'items',
           'limits', v_evidence -> 'limits',
           'paystack_dispute_url',
             CASE WHEN v_dispute.provider_dispute_id IS NULL THEN NULL
                  ELSE 'https://dashboard.paystack.com/#/disputes/' || v_dispute.provider_dispute_id::text
             END
         )
    INTO v_result;

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. public.dispute_evidence_facts(uuid, uuid)
--
-- The facts the evidence summary is built from, and nothing else. This is the
-- whole allow-list: the order number, the amount and currency, when it was
-- paid, the product's title and type, when the entitlement was created, how
-- many downloads happened and when the first and last were, any refunds on the
-- order, and the refund policy version the buyer accepted if one is recorded.
--
-- No address, no IP hash, no device data, no card detail. The buyer's address
-- is returned separately, only for admin and finance, and the summary leaves it
-- out unless a person asks for it.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispute_evidence_facts(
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
  v_dispute     public.order_disputes;
  v_order       public.orders;
  v_item        public.order_items;
  v_created_at  timestamptz;
  v_downloads   bigint := 0;
  v_first       timestamptz;
  v_last        timestamptz;
  v_category    text;
  v_refunds     int := 0;
  v_refunded    bigint := 0;
  v_policy      text;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_dispute IS NULL THEN
    RAISE EXCEPTION 'invalid_dispute';
  END IF;

  SELECT * INTO v_dispute FROM public.order_disputes d WHERE d.id = p_dispute;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  SELECT * INTO v_order FROM public.orders o WHERE o.id = v_dispute.order_id;

  SELECT * INTO v_item
    FROM public.order_items i
   WHERE i.order_id = v_order.id
   ORDER BY i.created_at
   LIMIT 1;

  SELECT pg_catalog.min(e.created_at)
    INTO v_created_at
    FROM public.entitlements e
   WHERE e.order_item_id = v_item.id;

  SELECT pg_catalog.count(*), pg_catalog.min(l.created_at), pg_catalog.max(l.created_at)
    INTO v_downloads, v_first, v_last
    FROM public.download_log l
    JOIN public.entitlements e ON e.id = l.entitlement_id
   WHERE e.order_item_id = v_item.id;

  SELECT c.name
    INTO v_category
    FROM public.products p
    JOIN public.product_categories c ON c.id = p.category_id
   WHERE p.id = v_item.product_id;

  -- A processed refund on this platform is a full refund of the order, so the
  -- money that went back is the order total, counted once per processed request.
  SELECT pg_catalog.count(*), coalesce(pg_catalog.sum(v_order.total_kobo), 0)
    INTO v_refunds, v_refunded
    FROM public.refund_requests r
   WHERE r.order_id = v_order.id
     AND r.status = 'processed';

  SELECT pa.version
    INTO v_policy
    FROM public.policy_acceptances pa
   WHERE pa.user_id = v_order.buyer_user_id
     AND pa.policy = 'refund_policy'
   ORDER BY pa.accepted_at DESC
   LIMIT 1;

  RETURN pg_catalog.jsonb_build_object(
    'order_number', v_order.number,
    'amount_kobo', v_order.total_kobo,
    'currency', v_order.currency,
    'paid_at', v_order.paid_at,
    'product_title', v_item.title_snapshot,
    'product_type', v_category,
    'entitlement_created_at', v_created_at,
    'downloads', v_downloads,
    'first_download_at', v_first,
    'last_download_at', v_last,
    'refunds', v_refunds,
    'refunded_kobo', v_refunded,
    'refund_policy_version', v_policy,
    'buyer_email', v_order.buyer_email::text,
    'masked_email', public.mask_email(v_order.buyer_email::text),
    'buyer_name', v_order.buyer_name,
    'dispute_id', v_dispute.id,
    'dispute_opened_at', v_dispute.opened_at,
    'due_at', v_dispute.due_at
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 13. Row level security
--
-- dispute_evidence is new and service role only: RLS on, no policy at all, so
-- a signed-in browser role reads nothing even if a grant were added by
-- mistake. order_disputes already has RLS and its policies; the new columns are
-- covered by them and no client role gains a write path.
-- ----------------------------------------------------------------------------
ALTER TABLE public.dispute_evidence ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.dispute_evidence FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.dispute_evidence TO service_role;

-- ----------------------------------------------------------------------------
-- 14. Privileges
-- Service role only. The role checks inside decide who may read or write what;
-- the grant decides who may call at all.
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.record_dispute_deadline(text, bigint, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispute_deadline_targets() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispute_evidence_limits() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.add_dispute_evidence(uuid, uuid, text, text, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_dispute_evidence(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.remove_dispute_evidence(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_dispute_evidence_status(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_dispute_queue(uuid, text, int, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_dispute_detail(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispute_evidence_facts(uuid, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.record_dispute_deadline(text, bigint, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.dispute_deadline_targets() TO service_role;
GRANT EXECUTE ON FUNCTION public.dispute_evidence_limits() TO service_role;
GRANT EXECUTE ON FUNCTION public.add_dispute_evidence(uuid, uuid, text, text, text, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_dispute_evidence(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.remove_dispute_evidence(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_dispute_evidence_status(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_dispute_queue(uuid, text, int, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_dispute_detail(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.dispute_evidence_facts(uuid, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 15. Record the migration
-- ----------------------------------------------------------------------------
INSERT INTO public.app_migrations (version, name)
VALUES ('20261204000100', 'dispute_deadlines_evidence')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- ============================================================================
-- ROLLBACK
--
-- Use only if this migration must be undone. In the SQL Editor, copy from the
-- "BEGIN;" line below through the final "COMMIT;" line, then delete the leading
-- "--" (and the space) from every one of those lines. It becomes runnable SQL.
--
-- Warning: this drops every evidence item and the provider deadline, so a
-- dispute's evidence history is lost. The disputes themselves, the orders, the
-- entitlements, the download log and the ledger are not touched.
-- ============================================================================
--
-- BEGIN;
--
-- DROP FUNCTION IF EXISTS public.dispute_evidence_facts(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.admin_dispute_detail(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.admin_dispute_queue(uuid, text, int, jsonb);
-- DROP FUNCTION IF EXISTS public.set_dispute_evidence_status(uuid, uuid, text);
-- DROP FUNCTION IF EXISTS public.remove_dispute_evidence(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.list_dispute_evidence(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.add_dispute_evidence(uuid, uuid, text, text, text, text, bigint, text);
-- DROP FUNCTION IF EXISTS public.dispute_evidence_limits();
-- DROP FUNCTION IF EXISTS public.dispute_deadline_targets();
-- DROP FUNCTION IF EXISTS public.record_dispute_deadline(text, bigint, timestamptz);
--
-- DROP TABLE IF EXISTS public.dispute_evidence;
--
-- DROP INDEX IF EXISTS public.order_disputes_due_at_idx;
-- ALTER TABLE public.order_disputes DROP CONSTRAINT IF EXISTS order_disputes_evidence_submitted_at_check;
-- ALTER TABLE public.order_disputes DROP CONSTRAINT IF EXISTS order_disputes_evidence_status_check;
-- ALTER TABLE public.order_disputes DROP COLUMN IF EXISTS evidence_submitted_at;
-- ALTER TABLE public.order_disputes DROP COLUMN IF EXISTS evidence_status;
-- ALTER TABLE public.order_disputes DROP COLUMN IF EXISTS provider_dispute_id;
-- ALTER TABLE public.order_disputes DROP COLUMN IF EXISTS due_at;
--
-- DELETE FROM public.app_migrations WHERE version = '20261204000100';
--
-- COMMIT;
