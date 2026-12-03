-- Overdue installments, late penalties and the credit status were recalculated only when someone pressed
-- "Gecikməni hesabla" on the Kreditlər page (refresh_credit_overdue). Screens that read the stored status
-- (Customer 360, the risk panel, contract status, penalties) stayed days behind the screens that compare due
-- dates. The recalculation now runs for every tenant each night at 00:05 Baku time, on the Baku date.
-- It also stops overwriting a collection stage set by hand ('legal', 'restructured').
--
-- The same-tenant guard on credit_contracts looked up the sale order and refused the row when there was none,
-- so every credit without a sale (opening-balance import, manual credit) could be neither inserted nor
-- updated: the import, payments and this refresh failed with cross_tenant_reference_denied. A row without a
-- referenced parent has nothing to check.

CREATE OR REPLACE FUNCTION private.enforce_same_tenant_reference()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE reference_tenant uuid;
BEGIN
  IF TG_TABLE_NAME = 'order_items' THEN
    IF NEW.order_id IS NULL THEN RETURN NEW; END IF;
    SELECT tenant_id INTO reference_tenant FROM public.orders WHERE id = NEW.order_id;
  ELSIF TG_TABLE_NAME = 'credit_contracts' THEN
    IF NEW.order_id IS NULL THEN RETURN NEW; END IF;
    SELECT tenant_id INTO reference_tenant FROM public.orders WHERE id = NEW.order_id;
  ELSIF TG_TABLE_NAME = 'stock_reservations' THEN
    IF NEW.order_id IS NULL THEN RETURN NEW; END IF;
    SELECT tenant_id INTO reference_tenant FROM public.orders WHERE id = NEW.order_id;
  ELSIF TG_TABLE_NAME = 'delivery_items' THEN
    IF NEW.delivery_id IS NULL THEN RETURN NEW; END IF;
    SELECT tenant_id INTO reference_tenant FROM public.deliveries WHERE id = NEW.delivery_id;
  END IF;

  IF reference_tenant IS NULL OR reference_tenant <> NEW.tenant_id THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'cross_tenant_reference_denied';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.refresh_credit_overdue_core(_tenant_id uuid, _as_of date)
RETURNS TABLE(updated_installments integer, overdue_contracts integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE installment_count integer := 0; contract_count integer := 0;
BEGIN
  UPDATE public.credit_installments i
  SET penalty_due = GREATEST(i.penalty_due,
        ROUND(GREATEST(0, _as_of - i.due_date) * GREATEST(0, i.principal_due - i.principal_paid) * c.daily_penalty_rate, 2)),
      status = CASE WHEN i.principal_paid >= i.principal_due AND i.penalty_paid >= i.penalty_due THEN 'paid'
                    WHEN i.due_date < _as_of THEN 'overdue' ELSE i.status END,
      updated_at = now()
  FROM public.credit_contracts c
  WHERE i.credit_id = c.id AND i.tenant_id = _tenant_id AND c.tenant_id = _tenant_id
    AND c.status IN ('active','overdue') AND i.status NOT IN ('paid','waived');
  GET DIAGNOSTICS installment_count = ROW_COUNT;

  WITH risk AS (
    SELECT c.id, COALESCE(MAX(GREATEST(0, _as_of - i.due_date)) FILTER (WHERE i.status = 'overdue'), 0) AS days_late
    FROM public.credit_contracts c LEFT JOIN public.credit_installments i ON i.credit_id = c.id
    WHERE c.tenant_id = _tenant_id AND c.status IN ('active','overdue') GROUP BY c.id
  )
  UPDATE public.credit_contracts c SET
    status = CASE WHEN risk.days_late > 0 THEN 'overdue' ELSE 'active' END,
    risk_score = LEAST(100, risk.days_late * 2),
    collection_stage = CASE WHEN c.collection_stage IN ('legal','restructured') THEN c.collection_stage
      WHEN risk.days_late = 0 THEN 'current' WHEN risk.days_late <= 7 THEN 'reminder'
      WHEN risk.days_late <= 30 THEN 'soft_collection' WHEN risk.days_late <= 90 THEN 'hard_collection' ELSE 'legal' END,
    last_risk_calculated_at = now(), updated_at = now()
  FROM risk WHERE c.id = risk.id;
  GET DIAGNOSTICS contract_count = ROW_COUNT;
  RETURN QUERY SELECT installment_count, contract_count;
END;
$$;

REVOKE ALL ON FUNCTION private.refresh_credit_overdue_core(uuid, date) FROM PUBLIC, anon, authenticated;

-- The button keeps its permission check; the default date is the Baku date, not the database's UTC date.
CREATE OR REPLACE FUNCTION public.refresh_credit_overdue(_tenant_id uuid, _as_of date DEFAULT NULL)
RETURNS TABLE(updated_installments integer, overdue_contracts integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT private.has_module_access(_tenant_id, 'credits', 'edit') THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY SELECT * FROM private.refresh_credit_overdue_core(
    _tenant_id, coalesce(_as_of, (now() AT TIME ZONE 'Asia/Baku')::date));
END;
$$;

CREATE OR REPLACE FUNCTION private.refresh_all_credit_overdue()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE tenant_row record; refreshed integer := 0; today date := (now() AT TIME ZONE 'Asia/Baku')::date;
BEGIN
  FOR tenant_row IN SELECT DISTINCT tenant_id FROM public.credit_contracts WHERE status IN ('active','overdue') LOOP
    PERFORM private.refresh_credit_overdue_core(tenant_row.tenant_id, today);
    refreshed := refreshed + 1;
  END LOOP;
  RETURN refreshed;
END;
$$;

REVOKE ALL ON FUNCTION private.refresh_all_credit_overdue() FROM PUBLIC, anon, authenticated;

-- 20:05 UTC = 00:05 Asia/Baku (UTC+4, no daylight saving).
DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'daily-credit-overdue';
  PERFORM cron.schedule('daily-credit-overdue', '5 20 * * *', 'SELECT private.refresh_all_credit_overdue()');
EXCEPTION WHEN undefined_table OR invalid_schema_name OR undefined_function OR insufficient_privilege THEN
  RAISE NOTICE 'pg_cron is unavailable; daily credit overdue refresh was not scheduled';
END;
$$;

-- Bring every tenant up to date now instead of waiting for the first night.
SELECT private.refresh_all_credit_overdue();
