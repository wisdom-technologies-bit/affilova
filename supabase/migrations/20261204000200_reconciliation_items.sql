-- ============================================================================
-- Migration 20261204000200_reconciliation_items
-- Target: Supabase Postgres. Run in the Supabase SQL Editor as the postgres role.
-- Scope:  transaction-level reconciliation (Feature Standards 5.4). The daily
--         job already compared one number: Paystack's balance against the
--         ledger's paystack_balance account. This adds the list of the
--         individual transactions that do not agree, so a mismatch is a row
--         with a reference on it rather than a difference nobody can explain.
-- Depends on: 20261112000100_foundation (audit_log),
--        20261124000100_admin_finance (reconciliation_runs,
--        staff_has_any_role).
-- This file is idempotent: running it twice must not raise an error.
--
-- The rule this file exists to keep: reconciliation FLAGS. It never posts,
-- edits or deletes a ledger entry, an order or a refund. An item is open until a
-- person writes why it is closed.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. reconciliation_runs gains a day and two counts
--
-- run_date is the Lagos day the run is for. It is what makes a second run on
-- the same day update the same row instead of storing a second one, and it is
-- the first half of the item key.
--
-- The two counts are what the screen shows next to the difference: how many
-- transactions were looked at, and how many did not agree.
-- ----------------------------------------------------------------------------
ALTER TABLE public.reconciliation_runs
  ADD COLUMN IF NOT EXISTS run_date             date,
  ADD COLUMN IF NOT EXISTS transactions_checked int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mismatches_found     int NOT NULL DEFAULT 0;

-- Existing rows predate the column: they are given the Lagos day they ran on.
UPDATE public.reconciliation_runs r
   SET run_date = (r.run_at AT TIME ZONE 'Africa/Lagos')::date
 WHERE r.run_date IS NULL;

-- A negative count would be a bug in the caller, not a state of the world.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.reconciliation_runs'::regclass
       AND conname = 'reconciliation_runs_counts_check'
  ) THEN
    ALTER TABLE public.reconciliation_runs
      ADD CONSTRAINT reconciliation_runs_counts_check
      CHECK (transactions_checked >= 0 AND mismatches_found >= 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS reconciliation_runs_date_idx
  ON public.reconciliation_runs (run_date DESC);

-- ----------------------------------------------------------------------------
-- 2. public.reconciliation_items
--
-- One row per thing that did not agree on one day. The kinds are the classes
-- lib/admin/reconcile-transactions.ts produces; the list is closed so a typo
-- becomes an error instead of a row nobody can read.
--
--   paid_at_paystack_not_here   Paystack says paid, we have no paid order
--   paid_here_absent_at_paystack we say paid, Paystack does not list it
--   amount_differs              same reference, different amount
--   currency_differs            same reference, different currency
--   duplicate_reference         Paystack lists the reference more than once
--   refund_not_at_paystack      we recorded a refund Paystack does not show
--   settlement_total            the day's settled total against our expectation
--
-- status is open until a person resolves it with a note. Nothing in the
-- application ever resolves one on its own.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reconciliation_items (
  id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id        bigint      NOT NULL
                            REFERENCES public.reconciliation_runs (id) ON DELETE CASCADE,
  run_date      date        NOT NULL,
  kind          text        NOT NULL,
  reference     text        NOT NULL,
  expected_kobo bigint      NOT NULL DEFAULT 0,
  actual_kobo   bigint      NOT NULL DEFAULT 0,
  status        text        NOT NULL DEFAULT 'open',
  note          text,
  resolved_by   uuid,
  resolved_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reconciliation_items_kind_check
    CHECK (kind IN (
      'paid_at_paystack_not_here',
      'paid_here_absent_at_paystack',
      'amount_differs',
      'currency_differs',
      'duplicate_reference',
      'refund_not_at_paystack',
      'settlement_total'
    )),
  CONSTRAINT reconciliation_items_reference_check
    CHECK (char_length(reference) BETWEEN 1 AND 120),
  CONSTRAINT reconciliation_items_status_check
    CHECK (status IN ('open', 'resolved')),
  CONSTRAINT reconciliation_items_note_check
    CHECK (note IS NULL OR char_length(note) BETWEEN 5 AND 1000),
  CONSTRAINT reconciliation_items_resolved_check
    CHECK (
      (status = 'open' AND resolved_at IS NULL AND resolved_by IS NULL)
      OR (status = 'resolved' AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL AND note IS NOT NULL)
    ),
  -- Rerunning a day updates its rows; it never adds a second copy of one.
  CONSTRAINT reconciliation_items_one_per_day
    UNIQUE (run_date, kind, reference)
);

CREATE INDEX IF NOT EXISTS reconciliation_items_open_idx
  ON public.reconciliation_items (run_date DESC, kind)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS reconciliation_items_page_idx
  ON public.reconciliation_items (run_date DESC, kind, reference);

-- ----------------------------------------------------------------------------
-- 3. public.record_daily_reconciliation(...)
--
-- One call stores the whole run: the balance comparison (exactly the numbers
-- record_reconciliation_run stores, which is not changed by this file), the two
-- counts, and every mismatch as an item.
--
-- Idempotent per Lagos day. The advisory lock serialises two runs racing on the
-- same day, the run row is found or created once, and each item is upserted on
-- (run_date, kind, reference). An item a person already resolved keeps its
-- status, its note and who resolved it: a rerun must never quietly reopen a
-- question somebody answered.
--
-- p_items is an array of objects: kind, reference, expected_kobo, actual_kobo.
-- Anything that does not match is refused rather than half stored.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_daily_reconciliation(
  p_provider_balance_kobo bigint,
  p_run_date              date,
  p_transactions_checked  int     DEFAULT 0,
  p_mismatches_found      int     DEFAULT 0,
  p_items                 jsonb   DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ledger   bigint;
  v_entries  bigint;
  v_diff     bigint;
  v_run_id   bigint;
  v_run_at   timestamptz := pg_catalog.now();
  v_item     jsonb;
  v_kind     text;
  v_ref      text;
  v_expected bigint;
  v_actual   bigint;
  v_seen     int := 0;
  v_open     int := 0;
  v_inserted int := 0;
BEGIN
  IF p_provider_balance_kobo IS NULL THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;

  IF p_run_date IS NULL THEN
    RAISE EXCEPTION 'invalid_run_date';
  END IF;

  IF coalesce(p_transactions_checked, 0) < 0 OR coalesce(p_mismatches_found, 0) < 0 THEN
    RAISE EXCEPTION 'invalid_count';
  END IF;

  IF p_items IS NOT NULL AND pg_catalog.jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'invalid_items';
  END IF;

  -- Two runs for the same day take this lock one after the other, so neither
  -- can create a second run row.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('reconciliation_run:' || p_run_date::text)
  );

  SELECT coalesce(pg_catalog.sum(e.debit_kobo) - pg_catalog.sum(e.credit_kobo), 0),
         pg_catalog.count(*)
    INTO v_ledger, v_entries
    FROM public.ledger_entries e
   WHERE e.account_id = 1;

  v_diff := v_ledger - p_provider_balance_kobo;

  SELECT r.id INTO v_run_id
    FROM public.reconciliation_runs r
   WHERE r.run_date = p_run_date
   ORDER BY r.id DESC
   LIMIT 1;

  IF v_run_id IS NULL THEN
    INSERT INTO public.reconciliation_runs (
      run_at, run_date, ledger_paystack_balance_kobo, provider_balance_kobo,
      diff_kobo, details, transactions_checked, mismatches_found
    )
    VALUES (
      v_run_at,
      p_run_date,
      v_ledger,
      p_provider_balance_kobo,
      v_diff,
      pg_catalog.jsonb_build_object('account', 'paystack_balance', 'ledger_entries', v_entries),
      coalesce(p_transactions_checked, 0),
      coalesce(p_mismatches_found, 0)
    )
    RETURNING id INTO v_run_id;
  ELSE
    -- A rerun corrects the same row: same day, same question.
    UPDATE public.reconciliation_runs r
       SET ledger_paystack_balance_kobo = v_ledger,
           provider_balance_kobo        = p_provider_balance_kobo,
           diff_kobo                    = v_diff,
           transactions_checked         = coalesce(p_transactions_checked, 0),
           mismatches_found             = coalesce(p_mismatches_found, 0)
     WHERE r.id = v_run_id;
  END IF;

  FOR v_item IN
    SELECT * FROM pg_catalog.jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  LOOP
    v_kind := pg_catalog.btrim(coalesce(v_item ->> 'kind', ''));
    v_ref  := pg_catalog.btrim(coalesce(v_item ->> 'reference', ''));

    IF v_kind = '' OR v_ref = '' THEN
      RAISE EXCEPTION 'invalid_item';
    END IF;

    IF v_kind NOT IN (
         'paid_at_paystack_not_here',
         'paid_here_absent_at_paystack',
         'amount_differs',
         'currency_differs',
         'duplicate_reference',
         'refund_not_at_paystack',
         'settlement_total'
       ) THEN
      RAISE EXCEPTION 'invalid_item_kind';
    END IF;

    v_expected := coalesce((v_item ->> 'expected_kobo')::bigint, 0);
    v_actual   := coalesce((v_item ->> 'actual_kobo')::bigint, 0);
    v_seen     := v_seen + 1;

    INSERT INTO public.reconciliation_items (
      run_id, run_date, kind, reference, expected_kobo, actual_kobo
    )
    VALUES (v_run_id, p_run_date, v_kind, v_ref, v_expected, v_actual)
    ON CONFLICT ON CONSTRAINT reconciliation_items_one_per_day
    DO UPDATE SET
      run_id        = EXCLUDED.run_id,
      expected_kobo = EXCLUDED.expected_kobo,
      actual_kobo   = EXCLUDED.actual_kobo;

    IF v_item ->> 'inserted' = 'true' THEN
      v_inserted := v_inserted + 1;
    END IF;
  END LOOP;

  SELECT pg_catalog.count(*) INTO v_open
    FROM public.reconciliation_items i
   WHERE i.run_date = p_run_date
     AND i.status = 'open';

  RETURN pg_catalog.jsonb_build_object(
    'id', v_run_id,
    'run_date', p_run_date,
    'run_at', v_run_at,
    'ledger_paystack_balance_kobo', v_ledger,
    'provider_balance_kobo', p_provider_balance_kobo,
    'diff_kobo', v_diff,
    'transactions_checked', coalesce(p_transactions_checked, 0),
    'mismatches_found', coalesce(p_mismatches_found, 0),
    'items_seen', v_seen,
    'items_open', v_open
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. public.admin_reconciliation_items(uuid, text, text, int, jsonb)
--
-- The items table. Newest day first, then the kind, then the reference, so the
-- page reads in groups and the keyset cursor is (run_date, kind, reference).
--
-- p_status: open, resolved, or null for both.
-- p_kind:   one of the kinds, or null for every kind.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_reconciliation_items(
  p_actor  uuid,
  p_status text DEFAULT NULL,
  p_kind   text DEFAULT NULL,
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
  v_status text := nullif(pg_catalog.btrim(coalesce(p_status, '')), '');
  v_kind   text := nullif(pg_catalog.btrim(coalesce(p_kind, '')), '');
  v_day    date;
  v_cur_kind text;
  v_ref    text;
  v_has    boolean := false;
  v_rows   jsonb;
  v_next   jsonb;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF v_status IS NOT NULL AND v_status NOT IN ('open', 'resolved') THEN
    RAISE EXCEPTION 'invalid_status';
  END IF;

  IF v_kind IS NOT NULL AND v_kind NOT IN (
       'paid_at_paystack_not_here',
       'paid_here_absent_at_paystack',
       'amount_differs',
       'currency_differs',
       'duplicate_reference',
       'refund_not_at_paystack',
       'settlement_total'
     ) THEN
    RAISE EXCEPTION 'invalid_kind';
  END IF;

  IF p_cursor IS NOT NULL AND pg_catalog.jsonb_typeof(p_cursor) = 'object' THEN
    v_has := true;
    v_day := nullif(p_cursor ->> 'run_date', '')::date;
    v_cur_kind := nullif(p_cursor ->> 'kind', '');
    v_ref := nullif(p_cursor ->> 'reference', '');
  END IF;

  WITH filtered AS (
    SELECT i.id,
           i.run_id,
           i.run_date,
           i.kind,
           i.reference,
           i.expected_kobo,
           i.actual_kobo,
           i.status,
           i.note,
           i.resolved_by,
           i.resolved_at,
           i.created_at,
           o.id AS order_id,
           o.number AS order_number
      FROM public.reconciliation_items i
      LEFT JOIN public.orders o ON o.paystack_reference = i.reference
     WHERE (v_status IS NULL OR i.status = v_status)
       AND (v_kind IS NULL OR i.kind = v_kind)
       AND (
         NOT v_has
         OR (i.run_date < v_day)
         OR (i.run_date = v_day AND i.kind > v_cur_kind)
         OR (i.run_date = v_day AND i.kind = v_cur_kind AND i.reference > v_ref)
       )
     ORDER BY i.run_date DESC, i.kind ASC, i.reference ASC
     LIMIT v_limit
  )
  SELECT coalesce(
           pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', f.id,
               'run_id', f.run_id,
               'run_date', f.run_date,
               'kind', f.kind,
               'reference', f.reference,
               'expected_kobo', f.expected_kobo,
               'actual_kobo', f.actual_kobo,
               'status', f.status,
               'note', f.note,
               'resolved_at', f.resolved_at,
               'created_at', f.created_at,
               'order_id', f.order_id,
               'order_number', f.order_number
             )
             ORDER BY f.run_date DESC, f.kind ASC, f.reference ASC
           ),
           '[]'::jsonb
         ),
         CASE WHEN pg_catalog.count(*) = v_limit
              THEN pg_catalog.jsonb_build_object(
                     'run_date', (pg_catalog.array_agg(f.run_date ORDER BY f.run_date DESC, f.kind ASC, f.reference ASC))[v_limit],
                     'kind', (pg_catalog.array_agg(f.kind ORDER BY f.run_date DESC, f.kind ASC, f.reference ASC))[v_limit],
                     'reference', (pg_catalog.array_agg(f.reference ORDER BY f.run_date DESC, f.kind ASC, f.reference ASC))[v_limit]
                   )
              ELSE NULL
         END
    INTO v_rows, v_next
    FROM filtered f;

  RETURN pg_catalog.jsonb_build_object('items', v_rows, 'next_cursor', v_next);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. public.resolve_reconciliation_item(uuid, uuid, text)
--
-- A person closes one item, with a note that says why. The note is required:
-- "resolved" without a reason is what makes the next person redo the work.
--
-- It writes nothing else. No order, no refund and no ledger row is touched,
-- because a mismatch is a question about the records, not a licence to edit
-- them.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_reconciliation_item(
  p_actor uuid,
  p_item  bigint,
  p_note  text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_item public.reconciliation_items;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_item IS NULL THEN
    RAISE EXCEPTION 'invalid_item';
  END IF;

  IF v_note IS NULL OR char_length(v_note) < 5 THEN
    RAISE EXCEPTION 'note_required';
  END IF;

  IF char_length(v_note) > 1000 THEN
    RAISE EXCEPTION 'note_too_long';
  END IF;

  SELECT * INTO v_item
    FROM public.reconciliation_items i
   WHERE i.id = p_item
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  IF v_item.status = 'resolved' THEN
    RAISE EXCEPTION 'bad_state';
  END IF;

  UPDATE public.reconciliation_items i
     SET status      = 'resolved',
         note        = v_note,
         resolved_by = p_actor,
         resolved_at = pg_catalog.now()
   WHERE i.id = p_item
  RETURNING * INTO v_item;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after)
  VALUES (
    p_actor,
    'reconciliation.item_resolved',
    'reconciliation_item',
    p_item::text,
    pg_catalog.jsonb_build_object(
      'run_date', v_item.run_date,
      'kind', v_item.kind,
      'reference', v_item.reference,
      'expected_kobo', v_item.expected_kobo,
      'actual_kobo', v_item.actual_kobo,
      'note', v_note
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', p_item,
    'status', 'resolved',
    'resolved_at', v_item.resolved_at
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. public.admin_reconciliation_overview(uuid, int)
--
-- The latest run, the history the chart draws, and the item counts, in one
-- call. The history is 30 runs: enough for a month of days on a chart.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_reconciliation_overview(
  p_actor uuid,
  p_limit int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit  int := least(greatest(1, coalesce(p_limit, 30)), 60);
  v_latest jsonb;
  v_runs   jsonb;
  v_open   int;
  v_done   int;
BEGIN
  IF NOT public.staff_has_any_role(p_actor, ARRAY['admin', 'finance']::public.app_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT pg_catalog.jsonb_build_object(
           'id', r.id,
           'run_at', r.run_at,
           'run_date', r.run_date,
           'ledger_paystack_balance_kobo', r.ledger_paystack_balance_kobo,
           'provider_balance_kobo', r.provider_balance_kobo,
           'diff_kobo', r.diff_kobo,
           'transactions_checked', r.transactions_checked,
           'mismatches_found', r.mismatches_found
         )
    INTO v_latest
    FROM public.reconciliation_runs r
   ORDER BY r.run_at DESC, r.id DESC
   LIMIT 1;

  SELECT coalesce(
           pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', h.id,
               'run_at', h.run_at,
               'run_date', h.run_date,
               'diff_kobo', h.diff_kobo,
               'transactions_checked', h.transactions_checked,
               'mismatches_found', h.mismatches_found
             )
             ORDER BY h.run_at DESC, h.id DESC
           ),
           '[]'::jsonb
         )
    INTO v_runs
    FROM (
      SELECT * FROM public.reconciliation_runs r
       ORDER BY r.run_at DESC, r.id DESC
       LIMIT v_limit
    ) AS h;

  SELECT pg_catalog.count(*) FILTER (WHERE i.status = 'open'),
         pg_catalog.count(*) FILTER (WHERE i.status = 'resolved')
    INTO v_open, v_done
    FROM public.reconciliation_items i;

  RETURN pg_catalog.jsonb_build_object(
    'latest', v_latest,
    'runs', v_runs,
    'counts', pg_catalog.jsonb_build_object('open', v_open, 'resolved', v_done)
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Row level security
-- ----------------------------------------------------------------------------
ALTER TABLE public.reconciliation_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.reconciliation_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.reconciliation_items TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.reconciliation_items_id_seq TO service_role;

-- ----------------------------------------------------------------------------
-- 8. Privileges
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.record_daily_reconciliation(bigint, date, int, int, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_reconciliation_items(uuid, text, text, int, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_reconciliation_item(uuid, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_reconciliation_overview(uuid, int) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.record_daily_reconciliation(bigint, date, int, int, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_reconciliation_items(uuid, text, text, int, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_reconciliation_item(uuid, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_reconciliation_overview(uuid, int) TO service_role;

-- ----------------------------------------------------------------------------
-- 9. Record the migration
-- ----------------------------------------------------------------------------
INSERT INTO public.app_migrations (version, name)
VALUES ('20261204000200', 'reconciliation_items')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- ============================================================================
-- ROLLBACK
--
-- Use only if this migration must be undone. In the SQL Editor, copy from the
-- "BEGIN;" line below through the final "COMMIT;" line, then delete the leading
-- "--" (and the space) from every one of those lines. It becomes runnable SQL.
--
-- Warning: this drops every reconciliation item, including the ones a person
-- resolved and the notes they wrote. The runs themselves stay, minus the two
-- counts and the day.
-- ============================================================================
--
-- BEGIN;
--
-- DROP FUNCTION IF EXISTS public.admin_reconciliation_overview(uuid, int);
-- DROP FUNCTION IF EXISTS public.resolve_reconciliation_item(uuid, bigint, text);
-- DROP FUNCTION IF EXISTS public.admin_reconciliation_items(uuid, text, text, int, jsonb);
-- DROP FUNCTION IF EXISTS public.record_daily_reconciliation(bigint, date, int, int, jsonb);
--
-- DROP TABLE IF EXISTS public.reconciliation_items;
--
-- DROP INDEX IF EXISTS public.reconciliation_runs_date_idx;
-- ALTER TABLE public.reconciliation_runs DROP CONSTRAINT IF EXISTS reconciliation_runs_counts_check;
-- ALTER TABLE public.reconciliation_runs DROP COLUMN IF EXISTS mismatches_found;
-- ALTER TABLE public.reconciliation_runs DROP COLUMN IF EXISTS transactions_checked;
-- ALTER TABLE public.reconciliation_runs DROP COLUMN IF EXISTS run_date;
--
-- DELETE FROM public.app_migrations WHERE version = '20261204000200';
--
-- COMMIT;
