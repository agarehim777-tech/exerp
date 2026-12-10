-- Payroll taxes and insurance reach the ledger.
--
-- Closing a payroll month stored each employee's calculation (gross, income tax, DSMF, unemployment and medical
-- insurance withheld, and the employer's own DSMF, unemployment and medical contributions), and paying the month
-- (pay_payroll_period) posted only the net salary to 6100. The withheld taxes and the employer contributions never
-- reached the ledger: the P&L showed salaries net of tax and without the employer's cost, and the balance sheet had
-- no tax or insurance owed.
--
-- From now on, closing a payroll line posts, dated the last day of its month (today when that month is locked):
--   Dr 6100 Əmək haqqı xərcləri           withheld from the employee (gross - net)
--   Dr 6110 İşəgötürənin sosial ayırmaları employer DSMF + unemployment + medical
--   Cr 2410 Ödəniləcək gəlir vergisi       income tax
--   Cr 2420 Ödəniləcək DSMF ayırmaları     employee + employer DSMF
--   Cr 2430 Ödəniləcək işsizlik sığortası  employee + employer
--   Cr 2440 Ödəniləcək icbari tibbi sığorta employee + employer
--   Cr 2490 Əməkdaşlardan digər tutulmalar any other deduction in the calculation
-- The net salary still reaches 6100 when it is paid, so 6100 ends at the gross salary.
-- pay_payroll_taxes pays what is owed for one month from a cash account (one cash line per liability, category
-- 'payroll_tax', debiting the liability); payroll_tax_balance shows accrued, paid and outstanding per liability.
--
-- Lines closed before this migration are not posted: whether their taxes were already paid and booked as ordinary
-- expenses is not known here, and posting them could count those taxes twice.
--
-- Closed payroll lines (approved or paid) can no longer be deleted or have their amount, period or calculation
-- changed, a line cannot be marked paid without the payout, and an employee's month cannot be closed twice.

-- Names of the payroll liability accounts, for cash line memos and payroll_tax_balance.
CREATE OR REPLACE FUNCTION private.payroll_liability_name(_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE _code
    WHEN '2410' THEN 'Gəlir vergisi'
    WHEN '2420' THEN 'DSMF ayırmaları'
    WHEN '2430' THEN 'İşsizlik sığortası'
    WHEN '2440' THEN 'İcbari tibbi sığorta'
    WHEN '2490' THEN 'Digər tutulmalar'
    ELSE 'Digər məxaric' END
$$;

-- A non-negative amount from a payroll calculation (missing or non-numeric -> 0).
CREATE OR REPLACE FUNCTION private.payroll_amount(_calc jsonb, _key text)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN jsonb_typeof(_calc -> _key) = 'number' THEN greatest(round((_calc ->> _key)::numeric, 2), 0) ELSE 0 END
$$;

CREATE OR REPLACE FUNCTION private.post_payroll_accrual()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  period text := NEW.payload ->> 'period';
  calc jsonb := coalesce(NEW.payload -> 'calculation', NEW.payload);
  gross numeric;
  net numeric;
  income_tax numeric;
  social_employee numeric;
  unemployment_employee numeric;
  medical_employee numeric;
  social_employer numeric;
  unemployment_employer numeric;
  medical_employer numeric;
  other numeric;
  withheld numeric;
  employer numeric;
  posting_date date;
  employee_name text;
  lines jsonb := '[]'::jsonb;
BEGIN
  IF period IS NULL OR period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_payroll_period'; END IF;
  gross := private.payroll_amount(calc, 'gross');
  net := CASE WHEN jsonb_typeof(calc -> 'net') = 'number' THEN private.payroll_amount(calc, 'net') ELSE round(coalesce(NEW.amount, 0), 2) END;
  income_tax := private.payroll_amount(calc, 'incomeTax');
  social_employee := private.payroll_amount(calc, 'socialEmployee');
  unemployment_employee := private.payroll_amount(calc, 'unemploymentEmployee');
  medical_employee := private.payroll_amount(calc, 'medicalEmployee');
  social_employer := private.payroll_amount(calc, 'socialEmployer');
  unemployment_employer := private.payroll_amount(calc, 'unemploymentEmployer');
  medical_employer := private.payroll_amount(calc, 'medicalEmployer');
  other := gross - net - income_tax - social_employee - unemployment_employee - medical_employee;
  IF net > gross OR other < 0 THEN RAISE EXCEPTION 'invalid_payroll_calculation'; END IF;
  withheld := gross - net;
  employer := social_employer + unemployment_employer + medical_employer;
  IF withheld + employer = 0 THEN RETURN NEW; END IF;

  posting_date := (to_date(period || '-01', 'YYYY-MM-DD') + interval '1 month - 1 day')::date;
  IF private.accounting_date_locked(NEW.tenant_id, posting_date) THEN
    posting_date := (now() AT TIME ZONE 'Asia/Baku')::date;
  END IF;
  SELECT e.full_name INTO employee_name FROM public.employees e WHERE e.id = NEW.employee_id;

  IF withheld > 0 THEN
    lines := lines || jsonb_build_object('account_id', private.ledger_account(NEW.tenant_id, '6100'),
      'debit', withheld, 'credit', 0, 'memo', 'Əməkdaşdan tutulan vergi və haqlar');
  END IF;
  IF employer > 0 THEN
    lines := lines || jsonb_build_object('account_id', private.ledger_account(NEW.tenant_id, '6110'),
      'debit', employer, 'credit', 0, 'memo', 'İşəgötürənin ayırmaları');
  END IF;
  SELECT lines || coalesce(jsonb_agg(jsonb_build_object('account_id', private.ledger_account(NEW.tenant_id, x.code),
           'debit', 0, 'credit', x.amount, 'memo', private.payroll_liability_name(x.code)) ORDER BY x.code), '[]'::jsonb)
    INTO lines
    FROM (VALUES ('2410', income_tax), ('2420', social_employee + social_employer),
                 ('2430', unemployment_employee + unemployment_employer), ('2440', medical_employee + medical_employer),
                 ('2490', other)) x(code, amount)
   WHERE x.amount > 0;

  PERFORM private.post_ledger_lines(NEW.tenant_id, posting_date, 'PAYROLL:' || period,
    'Əmək haqqı üzrə vergi və sığorta öhdəlikləri · ' || period || ' · ' || coalesce(employee_name, 'Əməkdaş'),
    'payroll_accrual', NEW.id, lines);
  RETURN NEW;
END;
$$;

-- Closed payroll lines stay as they were posted; a month is closed once per employee; only the payout marks it paid.
CREATE OR REPLACE FUNCTION private.guard_closed_payroll_line()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.event_type = 'payroll' AND NEW.status IN ('approved', 'paid') THEN
      IF NEW.status = 'paid' THEN RAISE EXCEPTION 'payroll_paid_only_by_payout'; END IF;
      IF EXISTS (SELECT 1 FROM public.employee_events e
                  WHERE e.tenant_id = NEW.tenant_id AND e.employee_id = NEW.employee_id AND e.event_type = 'payroll'
                    AND e.status IN ('approved', 'paid') AND e.payload ->> 'period' = NEW.payload ->> 'period') THEN
        RAISE EXCEPTION 'payroll_period_already_closed';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.event_type <> 'payroll' OR OLD.status NOT IN ('approved', 'paid') THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- Deleting the employee (or the company) removes its lines; the posted entries stay in the ledger.
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.id = OLD.employee_id) THEN
      RAISE EXCEPTION 'payroll_line_closed';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.event_type IS DISTINCT FROM OLD.event_type OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.payload -> 'calculation' IS DISTINCT FROM OLD.payload -> 'calculation'
     OR NEW.payload ->> 'period' IS DISTINCT FROM OLD.payload ->> 'period'
     OR NEW.payload ->> 'net' IS DISTINCT FROM OLD.payload ->> 'net'
     OR NEW.payload ->> 'gross' IS DISTINCT FROM OLD.payload ->> 'gross'
     OR NEW.status NOT IN ('approved', 'paid')
     OR (OLD.status = 'paid' AND NEW.status <> 'paid')
     OR (NEW.status = 'paid' AND OLD.status <> 'paid' AND coalesce(NEW.payload ->> 'expense_id', '') = '') THEN
    RAISE EXCEPTION 'payroll_line_closed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_closed_payroll_line ON public.employee_events;
CREATE TRIGGER trg_guard_closed_payroll_line
  BEFORE INSERT OR UPDATE OR DELETE ON public.employee_events
  FOR EACH ROW EXECUTE FUNCTION private.guard_closed_payroll_line();

DROP TRIGGER IF EXISTS trg_post_payroll_accrual ON public.employee_events;
CREATE TRIGGER trg_post_payroll_accrual
  AFTER INSERT ON public.employee_events
  FOR EACH ROW WHEN (NEW.event_type = 'payroll' AND NEW.status = 'approved')
  EXECUTE FUNCTION private.post_payroll_accrual();

-- 2410-2490 and 6110 join the accounts created on first use.
CREATE OR REPLACE FUNCTION private.ledger_account(_tenant uuid, _code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE result uuid;
BEGIN
  SELECT id INTO result FROM public.chart_of_accounts WHERE tenant_id = _tenant AND code = _code LIMIT 1;
  IF result IS NOT NULL THEN RETURN result; END IF;
  INSERT INTO public.chart_of_accounts(tenant_id, code, name, type)
  SELECT _tenant, _code, d.name, d.type::public.account_type FROM (VALUES
    ('1000','Kassa','asset'), ('1010','Bank hesabı','asset'), ('1090','Yolda olan pul vəsaitləri','asset'),
    ('1200','Debitor borcları','asset'), ('2050','Mal ehtiyatları','asset'),
    ('2300','Müştəri avansları və geri ödənişlər','liability'), ('3000','Nizamnamə kapitalı','equity'),
    ('4100','Cərimə gəliri','revenue'), ('4900','Digər gəlirlər','revenue'),
    ('6000','Ümumi və inzibati xərclər','expense'), ('6100','Əmək haqqı xərcləri','expense'),
    ('6200','İcarə və kommunal xərclər','expense'), ('6300','Mal itkisi','expense'), ('6900','Digər xərclər','expense'),
    ('2410','Ödəniləcək gəlir vergisi','liability'), ('2420','Ödəniləcək DSMF ayırmaları','liability'),
    ('2430','Ödəniləcək işsizlik sığortası haqları','liability'), ('2440','Ödəniləcək icbari tibbi sığorta haqları','liability'),
    ('2490','Əməkdaşlardan digər tutulmalar','liability'), ('6110','İşəgötürənin sosial ayırmaları','expense')
  ) d(code, name, type) WHERE d.code = _code
  ON CONFLICT (tenant_id, code) DO NOTHING;
  SELECT id INTO result FROM public.chart_of_accounts WHERE tenant_id = _tenant AND code = _code LIMIT 1;
  IF result IS NULL THEN RAISE EXCEPTION 'ledger_account_missing: %', _code; END IF;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION private.cash_entry_description(tx public.cash_transactions)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN tx.reversal_of IS NOT NULL THEN 'Kassa əməliyyatının ləğvi'
    WHEN tx.category = 'expense' THEN 'Kassa xərci'
    WHEN tx.category = 'credit_payment' THEN 'Kredit ödənişi'
    WHEN tx.category = 'credit_initial' THEN 'Kredit üzrə ilkin ödəniş'
    WHEN tx.category IN ('sales_payment', 'receivable_payment') THEN 'Satış ödənişi'
    WHEN tx.category = 'internal_transfer' THEN 'Kassalar arası köçürmə'
    WHEN tx.category = 'payroll_tax' THEN 'Əmək haqqı üzrə vergi və sığorta ödənişi'
    WHEN tx.direction = 'in' THEN 'Digər mədaxil' ELSE 'Digər məxaric' END
$$;

-- Copied from 20261209130000; only the 'payroll_tax' branch is new.
CREATE OR REPLACE FUNCTION private.cash_gl_lines(tx public.cash_transactions)
RETURNS TABLE(account_id uuid, debit numeric, credit numeric, memo text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cash_gl uuid;
  amount numeric := round(coalesce(tx.amount, 0), 2);
  original public.cash_transactions%rowtype;
  order_id uuid;
  payment public.credit_payments%rowtype;
  expense_category text;
  counter_code text;
  splits jsonb := '[]'::jsonb;
  item jsonb;
BEGIN
  IF amount <= 0 OR tx.category IN ('invoice_payment', 'vendor_invoice_payment', 'sales_refund') THEN RETURN; END IF;

  -- A reversal mirrors what the reversed operation posted (nothing when its writer posts on its own).
  IF tx.reversal_of IS NOT NULL THEN
    SELECT * INTO original FROM public.cash_transactions WHERE id = tx.reversal_of;
    IF NOT FOUND THEN RETURN; END IF;
    -- A receipt taken before delivery sits in 1200 once the sale is delivered (the delivery moved it there), so
    -- reversing it afterwards debits 1200, not 2300.
    RETURN QUERY SELECT private.receipt_account_now(original, l.account_id, tx.created_at), l.credit, l.debit,
        'Ləğv: ' || coalesce(l.memo, '')
      FROM private.cash_gl_lines(original) l;
    RETURN;
  END IF;
  IF tx.category = 'transaction_reversal' THEN RETURN; END IF;

  SELECT coalesce(a.gl_account_id, private.ledger_account(tx.tenant_id, CASE WHEN a.type = 'bank' THEN '1010' ELSE '1000' END))
    INTO cash_gl FROM public.cash_accounts a WHERE a.id = tx.account_id;
  IF cash_gl IS NULL THEN RETURN; END IF;

  IF tx.category = 'credit_payment' THEN
    SELECT * INTO payment FROM public.credit_payments WHERE id = tx.reference_id;
    SELECT c.order_id INTO order_id FROM public.credit_contracts c WHERE c.id = payment.credit_id;
    IF coalesce(payment.penalty_amount, 0) > 0 THEN
      splits := splits || jsonb_build_object('account', private.ledger_account(tx.tenant_id, '4100'),
        'amount', least(amount, round(payment.penalty_amount, 2)), 'memo', 'Cərimə');
    END IF;
    splits := splits || jsonb_build_object('account', private.sale_receipt_account(tx.tenant_id, order_id, tx.created_at),
      'amount', amount - least(amount, round(coalesce(payment.penalty_amount, 0), 2)), 'memo', 'Kredit ödənişi');
  ELSIF tx.category IN ('sales_payment', 'receivable_payment', 'credit_initial') THEN
    IF tx.category = 'credit_initial' THEN
      SELECT c.order_id INTO order_id FROM public.credit_contracts c WHERE c.id = tx.reference_id;
    ELSE
      SELECT o.id INTO order_id FROM public.orders o
       WHERE o.tenant_id = tx.tenant_id
         AND (o.id = tx.reference_id OR (tx.reference_id IS NULL AND o.order_no = tx.reference))
       LIMIT 1;
    END IF;
    splits := jsonb_build_array(jsonb_build_object('account', private.sale_receipt_account(tx.tenant_id, order_id, tx.created_at),
      'amount', amount, 'memo', CASE WHEN tx.category = 'credit_initial' THEN 'İlkin ödəniş' ELSE 'Satış ödənişi' END));
  ELSIF tx.category = 'payroll_tax' THEN
    -- Paying a payroll tax or insurance liability (pay_payroll_taxes): the liability account is in the reference.
    counter_code := split_part(coalesce(tx.reference, ''), ':', 3);
    IF counter_code NOT IN ('2410', '2420', '2430', '2440') THEN counter_code := '6900'; END IF;
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, counter_code),
      'amount', amount, 'memo', private.payroll_liability_name(counter_code)));
  ELSIF tx.category IN ('expense', 'expense_reversal') THEN
    SELECT e.category INTO expense_category FROM public.expenses e
     WHERE e.tenant_id = tx.tenant_id
       AND (e.cash_transaction_id = tx.id OR e.id = tx.reference_id
            OR tx.reference IN ('EXPENSE:' || e.id::text, 'EXPENSE:' || e.expense_no,
                                'EXPENSE-REVERSAL:' || e.id::text, 'EXPENSE-REVERSAL:' || e.expense_no))
     LIMIT 1;
    expense_category := lower(coalesce(expense_category, ''));
    counter_code := CASE
      WHEN expense_category ~ '(əmək haqq|maaş|kpi|bonus)' THEN '6100'
      WHEN expense_category ~ '(icarə|kommunal)' THEN '6200'
      ELSE '6000' END;
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, counter_code),
      'amount', amount, 'memo', 'Xərc'));
  ELSIF tx.category = 'internal_transfer' THEN
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, '1090'),
      'amount', amount, 'memo', 'Kassalar arası köçürmə'));
  ELSE
    splits := jsonb_build_array(jsonb_build_object(
      'account', private.ledger_account(tx.tenant_id, CASE WHEN tx.direction = 'in' THEN '4900' ELSE '6900' END),
      'amount', amount, 'memo', CASE WHEN tx.direction = 'in' THEN 'Digər mədaxil' ELSE 'Digər məxaric' END));
  END IF;

  IF tx.direction = 'in' THEN
    RETURN QUERY SELECT cash_gl, amount, 0::numeric, 'Kassa/bank'::text;
    FOR item IN SELECT * FROM jsonb_array_elements(splits) LOOP
      IF (item->>'amount')::numeric > 0 THEN
        RETURN QUERY SELECT (item->>'account')::uuid, 0::numeric, (item->>'amount')::numeric, item->>'memo';
      END IF;
    END LOOP;
  ELSE
    FOR item IN SELECT * FROM jsonb_array_elements(splits) LOOP
      IF (item->>'amount')::numeric > 0 THEN
        RETURN QUERY SELECT (item->>'account')::uuid, (item->>'amount')::numeric, 0::numeric, item->>'memo';
      END IF;
    END LOOP;
    RETURN QUERY SELECT cash_gl, 0::numeric, amount, 'Kassa/bank'::text;
  END IF;
END;
$$;

-- Accrued and paid per payroll tax liability for one month: accrued from the closing entries of that month,
-- paid from the unreversed tax payments made for it.
CREATE OR REPLACE FUNCTION private.payroll_tax_rows(_tenant uuid, _period text)
RETURNS TABLE(code text, accrued numeric, paid numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.code,
    coalesce((SELECT sum(l.credit - l.debit)
                FROM public.journal_entries je
                JOIN public.journal_lines l ON l.entry_id = je.id
                JOIN public.chart_of_accounts a ON a.id = l.account_id
               WHERE je.tenant_id = _tenant AND je.posted AND je.source_type = 'payroll_accrual'
                 AND je.reference = 'PAYROLL:' || _period AND a.code = c.code), 0),
    coalesce((SELECT sum(t.amount)
                FROM public.cash_transactions t
               WHERE t.tenant_id = _tenant AND t.category = 'payroll_tax' AND t.reversal_of IS NULL
                 AND t.reference = 'PAYROLL-TAX:' || _period || ':' || c.code
                 AND NOT EXISTS (SELECT 1 FROM public.cash_transactions r WHERE r.reversal_of = t.id)), 0)
    FROM (VALUES ('2410'), ('2420'), ('2430'), ('2440')) c(code)
$$;

CREATE OR REPLACE FUNCTION public.payroll_tax_balance(_tenant_id uuid, _period text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT (coalesce(private.has_module_access(_tenant_id, 'hr', 'view'), false)
             OR coalesce(private.has_module_access(_tenant_id, 'finance', 'view'), false)) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF _period IS NULL OR _period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_payroll_period'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'name', private.payroll_liability_name(r.code),
            'accrued', r.accrued, 'paid', r.paid, 'outstanding', greatest(r.accrued - r.paid, 0)) ORDER BY r.code), '[]'::jsonb)
            FROM private.payroll_tax_rows(_tenant_id, _period) r);
END;
$$;

-- Pays what is still owed for one month's payroll taxes and insurance from one cash account: one cash line per
-- liability. A repeated call pays nothing twice; not enough cash pays nothing.
CREATE OR REPLACE FUNCTION public.pay_payroll_taxes(_tenant_id uuid, _period text, _account_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  account public.cash_accounts%rowtype;
  item record;
  available numeric;
  total numeric;
  cash_id uuid;
  paid_count integer := 0;
  pay_date date := (now() AT TIME ZONE 'Asia/Baku')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF _period IS NULL OR _period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_payroll_period'; END IF;
  IF _account_id IS NULL THEN RAISE EXCEPTION 'account_required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payroll_tax:' || _tenant_id::text || ':' || _period));
  SELECT * INTO account FROM public.cash_accounts WHERE id = _account_id AND tenant_id = _tenant_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id, pay_date);

  SELECT coalesce(sum(greatest(r.accrued - r.paid, 0)), 0) INTO total FROM private.payroll_tax_rows(_tenant_id, _period) r;
  IF total = 0 THEN
    RETURN jsonb_build_object('period', _period, 'paid_count', 0, 'amount', 0);
  END IF;
  SELECT coalesce(account.opening_balance, 0) + coalesce(sum(CASE WHEN t.direction::text = 'in' THEN t.amount ELSE -t.amount END), 0)
    INTO available FROM public.cash_transactions t WHERE t.tenant_id = _tenant_id AND t.account_id = account.id;
  IF total > available THEN RAISE EXCEPTION 'insufficient_funds'; END IF;

  FOR item IN SELECT r.code, r.accrued - r.paid AS amount FROM private.payroll_tax_rows(_tenant_id, _period) r
               WHERE r.accrued - r.paid > 0 ORDER BY r.code LOOP
    cash_id := gen_random_uuid();
    INSERT INTO public.cash_transactions(id, tenant_id, transaction_no, account_id, direction, amount, currency, category,
        reference, description, occurred_at, created_by)
      VALUES (cash_id, _tenant_id, 'VRG-' || cash_id::text, account.id, 'out', round(item.amount, 2), account.currency,
        'payroll_tax', 'PAYROLL-TAX:' || _period || ':' || item.code,
        private.payroll_liability_name(item.code) || ' · ' || _period, now(), auth.uid());
    paid_count := paid_count + 1;
  END LOOP;

  INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'finance', 'payroll_taxes_paid',
      'Əmək haqqı üzrə vergi və sığortalar ödənildi · ' || _period,
      jsonb_build_object('period', _period, 'account_id', _account_id, 'count', paid_count, 'amount', total));
  RETURN jsonb_build_object('period', _period, 'paid_count', paid_count, 'amount', total);
END;
$$;

REVOKE ALL ON FUNCTION private.payroll_liability_name(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.payroll_amount(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.post_payroll_accrual() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_closed_payroll_line() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.payroll_tax_rows(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_account(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_gl_lines(public.cash_transactions) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.payroll_tax_balance(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payroll_tax_balance(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.pay_payroll_taxes(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_payroll_taxes(uuid, text, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
