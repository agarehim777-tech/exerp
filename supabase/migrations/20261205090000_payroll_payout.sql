-- Paying a closed payroll month from Kassa.
--
-- Closing a month on İnsan resursları → Əmək haqqı stored an approved 'payroll' employee event per employee, and
-- the older "Ödənildi" button only set a status on the employee card: no cash left Kassa and no expense reached
-- the ledger, so salaries never showed in the P&L, and an employee paid once stayed "Ödənildi" every month after.
--
-- pay_payroll_period pays every approved, unpaid payroll line of one month from one cash account, in one
-- transaction: each line becomes a cash expense through create_cash_expense_atomic (category 'əmək haqqı', which
-- the cash ledger posts to 6100 Əmək haqqı), and the event is marked 'paid' with the expense it created. The
-- request key is per event, so a repeated call pays nothing twice. Not enough cash rolls the whole month back.
-- The net amount is paid; withheld taxes and employer contributions are not posted here.

CREATE OR REPLACE FUNCTION public.pay_payroll_period(_tenant_id uuid, _period text, _account_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  line record;
  amount numeric;
  expense jsonb;
  paid_count integer := 0;
  paid_total numeric := 0;
  expense_ids jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL
     OR NOT coalesce(private.has_module_access(_tenant_id, 'hr', 'edit'), false)
     OR NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF _period IS NULL OR _period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_payroll_period'; END IF;
  IF _account_id IS NULL THEN RAISE EXCEPTION 'account_required'; END IF;

  FOR line IN
    SELECT e.id, e.amount, e.payload, emp.full_name
      FROM public.employee_events e
      JOIN public.employees emp ON emp.id = e.employee_id AND emp.tenant_id = e.tenant_id
     WHERE e.tenant_id = _tenant_id AND e.event_type = 'payroll' AND e.status = 'approved'
       AND e.payload->>'period' = _period AND coalesce(e.payload->>'expense_id', '') = ''
     ORDER BY emp.full_name, e.id
     FOR UPDATE OF e
  LOOP
    amount := round(coalesce(nullif(line.payload->>'net', '')::numeric, line.amount, 0), 2);
    IF amount <= 0 THEN CONTINUE; END IF;
    expense := public.create_cash_expense_atomic(_tenant_id, 'payroll:' || line.id::text, jsonb_build_object(
      'account_id', _account_id, 'amount', amount, 'currency', 'AZN',
      'expense_date', (now() AT TIME ZONE 'Asia/Baku')::date,
      'category', 'əmək haqqı',
      'description', 'Əmək haqqı · ' || _period || ' · ' || coalesce(line.full_name, 'Əməkdaş')));
    UPDATE public.employee_events
       SET status = 'paid', updated_at = now(),
           payload = payload || jsonb_build_object('expense_id', expense->>'expense_id',
             'transaction_id', expense->>'transaction_id', 'account_id', _account_id, 'paid_at', now())
     WHERE id = line.id;
    paid_count := paid_count + 1;
    paid_total := paid_total + amount;
    expense_ids := expense_ids || to_jsonb(expense->>'expense_id');
  END LOOP;

  INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'hr', 'payroll_paid',
      'Əmək haqqı ödənildi · ' || _period,
      jsonb_build_object('period', _period, 'account_id', _account_id, 'count', paid_count, 'amount', paid_total));
  RETURN jsonb_build_object('period', _period, 'paid_count', paid_count, 'amount', paid_total, 'expense_ids', expense_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.pay_payroll_period(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_payroll_period(uuid, text, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
