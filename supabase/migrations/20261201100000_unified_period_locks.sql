-- One closed-period rule for the whole system.
--
-- The app had two period locks that did not know about each other:
--   * accounting_periods (Mühasibat page, status locked/closed) locked only journal entries and sales invoices,
--     through public.is_period_locked;
--   * accounting_period_locks (Maliyyə panel, lock_accounting_period) locked only cash, expenses, credit
--     payments, stock and sales commands, through private.assert_open_accounting_period.
-- Closing a month on one page left it open on the other. Both checks now ask the same function, so a date is
-- closed when either table closes it, and reopening on one page does not reopen a month the other keeps closed.
-- Who may close or reopen is unchanged (company admins on both).

CREATE OR REPLACE FUNCTION private.accounting_date_locked(_tenant_id uuid, _business_date date)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT _tenant_id IS NOT NULL AND _business_date IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.accounting_period_locks l
      WHERE l.tenant_id = _tenant_id AND l.status = 'locked'
        AND _business_date BETWEEN l.period_start AND l.period_end
    )
    OR EXISTS (
      SELECT 1 FROM public.accounting_periods p
      WHERE p.tenant_id = _tenant_id AND p.status IN ('locked', 'closed')
        AND _business_date BETWEEN p.start_date AND p.end_date
    )
  );
$$;

-- Cash, expenses, credit payments, stock, sales orders, invoices' cash side and every command that calls it.
CREATE OR REPLACE FUNCTION private.assert_open_accounting_period(_tenant_id uuid, _business_date date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
BEGIN
  IF private.accounting_date_locked(_tenant_id, _business_date) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'accounting_period_locked';
  END IF;
END;
$function$;

-- Journal entries and sales invoices (their triggers keep their Azerbaijani messages).
CREATE OR REPLACE FUNCTION public.is_period_locked(_tenant uuid, _date date)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT private.accounting_date_locked(_tenant, _date);
$function$;

REVOKE ALL ON FUNCTION private.accounting_date_locked(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.accounting_date_locked(uuid, date) TO service_role;
