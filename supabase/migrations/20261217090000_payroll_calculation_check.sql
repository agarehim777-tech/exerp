-- The server checks a payroll line's calculation before the month is closed.
--
-- Closing a month (HR -> Əmək haqqı -> "Bağla") inserts an approved payroll line whose calculation the browser
-- made, and private.post_payroll_accrual posts its taxes as they came: it checked only that net <= gross and that
-- the parts add up. A wrong or altered calculation (an income tax of 0, a gross above the salary, a net that differs
-- from what is paid) reached the ledger and the tax liabilities unchecked. And a payroll line inserted in another
-- status and then updated to 'approved' was never posted at all, and skipped the once-per-month check.
--
-- From now on an approved payroll line must carry a calculation that matches the 2026 rules of
-- calculatePayrollTax2026 (src/shared/lib/hrDomain.ts; keep the two in step), to the qəpik with 0.01 ₼ of rounding
-- slack:
--   * gross is at most the employee's monthly salary plus the calculation's bonus;
--   * income tax, employee and employer DSMF, unemployment and medical insurance follow from gross;
--   * net = gross - employee taxes - other deductions, and the line's amount and payload net are that net;
-- and a payroll line reaches 'approved' or 'paid' only by being inserted approved (then paid by the payout).
-- Lines closed before this migration are not touched.

-- calculatePayrollTax2026 in SQL.
CREATE OR REPLACE FUNCTION private.payroll_tax_2026(_gross numeric)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'incomeTax', round(CASE WHEN g <= 2500 THEN greatest(0, (g - 200) * 0.03)
                            WHEN g <= 8000 THEN 75 + (g - 2500) * 0.10
                            ELSE 625 + (g - 8000) * 0.14 END, 2),
    'socialEmployee', round(CASE WHEN g <= 200 THEN g * 0.03 ELSE 6 + (g - 200) * 0.10 END, 2),
    'socialEmployer', round(CASE WHEN g <= 200 THEN g * 0.22
                                 WHEN g <= 8000 THEN 44 + (g - 200) * 0.15
                                 ELSE 44 + 7800 * 0.15 + (g - 8000) * 0.11 END, 2),
    'unemploymentEmployee', round(g * 0.005, 2),
    'unemploymentEmployer', round(g * 0.005, 2),
    'medicalEmployee', round(CASE WHEN g <= 8000 THEN g * 0.02 ELSE 160 + (g - 8000) * 0.005 END, 2),
    'medicalEmployer', round(CASE WHEN g <= 8000 THEN g * 0.02 ELSE 160 + (g - 8000) * 0.005 END, 2))
  FROM (SELECT greatest(round(coalesce(_gross, 0), 2), 0) AS g) x
$$;

CREATE OR REPLACE FUNCTION private.check_payroll_calculation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  calc jsonb := NEW.payload -> 'calculation';
  expected jsonb;
  gross numeric;
  net numeric;
  salary numeric;
  bonus numeric;
  other numeric;
  employee_taxes numeric;
  key text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- A payroll line is closed by inserting it approved; an update cannot close it (and skip the posting).
    IF NEW.event_type = 'payroll' AND NEW.status IN ('approved', 'paid')
       AND (OLD.event_type IS DISTINCT FROM 'payroll' OR OLD.status NOT IN ('approved', 'paid')) THEN
      RAISE EXCEPTION 'payroll_closed_only_on_insert';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.event_type <> 'payroll' OR NEW.status <> 'approved' THEN RETURN NEW; END IF;

  IF jsonb_typeof(calc) IS DISTINCT FROM 'object' OR jsonb_typeof(calc -> 'gross') IS DISTINCT FROM 'number'
     OR jsonb_typeof(calc -> 'net') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'payroll_calculation_required';
  END IF;
  gross := round((calc ->> 'gross')::numeric, 2);
  net := round((calc ->> 'net')::numeric, 2);
  bonus := private.payroll_amount(calc, 'bonus');
  other := private.payroll_amount(calc, 'otherDeductions');
  IF gross < 0 OR net < 0 THEN RAISE EXCEPTION 'payroll_calculation_mismatch'; END IF;

  SELECT round(coalesce(e.salary, 0), 2) INTO salary
    FROM public.employees e WHERE e.id = NEW.employee_id AND e.tenant_id = NEW.tenant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'employee_not_found'; END IF;
  IF gross > salary + bonus + 0.01 THEN RAISE EXCEPTION 'payroll_gross_exceeds_salary'; END IF;

  expected := private.payroll_tax_2026(gross);
  FOREACH key IN ARRAY ARRAY['incomeTax', 'socialEmployee', 'unemploymentEmployee', 'medicalEmployee',
                             'socialEmployer', 'unemploymentEmployer', 'medicalEmployer'] LOOP
    IF jsonb_typeof(calc -> key) IS DISTINCT FROM 'number'
       OR abs((calc ->> key)::numeric - (expected ->> key)::numeric) > 0.01 THEN
      RAISE EXCEPTION 'payroll_tax_mismatch' USING DETAIL = key;
    END IF;
  END LOOP;

  employee_taxes := (calc ->> 'incomeTax')::numeric + (calc ->> 'socialEmployee')::numeric
    + (calc ->> 'unemploymentEmployee')::numeric + (calc ->> 'medicalEmployee')::numeric;
  IF abs(net - greatest(gross - employee_taxes - other, 0)) > 0.01
     OR abs(round(coalesce(NEW.amount, -1), 2) - net) > 0.01
     OR (NEW.payload ? 'net' AND (jsonb_typeof(NEW.payload -> 'net') <> 'number'
                                  OR abs((NEW.payload ->> 'net')::numeric - net) > 0.01))
     OR (NEW.payload ? 'gross' AND (jsonb_typeof(NEW.payload -> 'gross') <> 'number'
                                    OR abs((NEW.payload ->> 'gross')::numeric - gross) > 0.01)) THEN
    RAISE EXCEPTION 'payroll_net_mismatch';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.payroll_tax_2026(numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.check_payroll_calculation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_check_payroll_calculation ON public.employee_events;
CREATE TRIGGER trg_check_payroll_calculation
  BEFORE INSERT OR UPDATE OF status, event_type ON public.employee_events
  FOR EACH ROW EXECUTE FUNCTION private.check_payroll_calculation();
