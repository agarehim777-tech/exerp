-- Cash operations reach the general ledger.
--
-- Only invoices, invoice payments, deliveries, vendor invoice payments, landed-cost receipts, production and
-- manual entries wrote journal entries. Cash expenses, sale and credit payments, credit down payments,
-- transfers, manual cash lines, cash opening balances, opening-balance credits and stock write-offs did not,
-- so the P&L missed every expense paid from Kassa, the balance-sheet cash never matched the Kassa page, and
-- the delivery posting debited 2300 (customer advances) for payments that had never been credited there.
--
-- From now on every such operation posts a balanced entry when it happens, and the history is posted once
-- here, dated as it happened, except in locked accounting periods. Operations whose writer already posts
-- (invoice_payment, vendor_invoice_payment, sales_refund and their reversals) are left alone.
--
-- Accounts (created per tenant when missing):
--   cash line          -> cash_accounts.gl_account_id, else 1010 Bank hesabı (type 'bank') or 1000 Kassa
--   sale / down payment before delivery -> 2300 Müştəri avansları; after delivery -> 1200 Debitor borcları
--   credit instalment  -> 1200 (principal), 4100 Cərimə gəliri (penalty)
--   expense            -> 6100 Əmək haqqı (əmək haqqı, maaş, KPI/bonus), 6200 İcarə və kommunal, else 6000
--   transfer           -> 1090 Yolda olan pul vəsaitləri (each leg; the pair nets to target vs source cash)
--   other in / out     -> 4900 Digər gəlirlər / 6900 Digər xərclər
--   opening balances   -> 3000 Nizamnamə kapitalı (cash accounts, credits without a sale order)
--   stock write-off    -> 6300 Mal itkisi / 2050 Mal ehtiyatları
--   reversal           -> the reversed operation's lines, debit and credit swapped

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
    ('6200','İcarə və kommunal xərclər','expense'), ('6300','Mal itkisi','expense'), ('6900','Digər xərclər','expense')
  ) d(code, name, type) WHERE d.code = _code
  ON CONFLICT (tenant_id, code) DO NOTHING;
  SELECT id INTO result FROM public.chart_of_accounts WHERE tenant_id = _tenant AND code = _code LIMIT 1;
  IF result IS NULL THEN RAISE EXCEPTION 'ledger_account_missing: %', _code; END IF;
  RETURN result;
END;
$$;

-- 2300 while the sale is not yet delivered (the delivery posting closes 2300 against 1200), 1200 afterwards.
CREATE OR REPLACE FUNCTION private.sale_receipt_account(_tenant uuid, _order_id uuid, _at timestamptz)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.ledger_account(_tenant, CASE
    WHEN _order_id IS NULL THEN '1200'
    WHEN EXISTS (SELECT 1 FROM public.order_accounting_events e
                  WHERE e.order_id = _order_id AND e.event_type = 'delivery' AND e.created_at <= _at) THEN '1200'
    ELSE '2300' END)
$$;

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
    RETURN QUERY SELECT l.account_id, l.credit, l.debit, 'Ləğv: ' || coalesce(l.memo, '')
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

-- Writes one posted entry from a set of lines; does nothing when there is nothing to post.
CREATE OR REPLACE FUNCTION private.post_ledger_lines(_tenant uuid, _date date, _reference text, _description text,
  _source_type text, _source_id uuid, _lines jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE entry uuid;
BEGIN
  IF _lines IS NULL OR jsonb_array_length(_lines) = 0
     OR (SELECT coalesce(sum((l->>'debit')::numeric), 0) FROM jsonb_array_elements(_lines) l) = 0 THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.journal_entries(tenant_id, entry_date, reference, description, source_type, source_id, created_by)
    VALUES (_tenant, _date, _reference, _description, _source_type, _source_id, auth.uid()) RETURNING id INTO entry;
  INSERT INTO public.journal_lines(entry_id, account_id, debit, credit, memo, line_no)
    SELECT entry, (l->>'account_id')::uuid, (l->>'debit')::numeric, (l->>'credit')::numeric, l->>'memo', ord::int
      FROM jsonb_array_elements(_lines) WITH ORDINALITY AS t(l, ord);
  UPDATE public.journal_entries SET posted = true WHERE id = entry;
  RETURN entry;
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
    WHEN tx.direction = 'in' THEN 'Digər mədaxil' ELSE 'Digər məxaric' END
$$;

CREATE OR REPLACE FUNCTION private.post_cash_transaction_gl()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE lines jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.journal_entries WHERE source_type = 'cash_transaction' AND source_id = NEW.id) THEN
      RETURN NEW;
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('account_id', l.account_id, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo)), '[]')
      INTO lines FROM private.cash_gl_lines(NEW) l;
    PERFORM private.post_ledger_lines(NEW.tenant_id, (coalesce(NEW.occurred_at, now()) AT TIME ZONE 'Asia/Baku')::date,
      coalesce(NEW.transaction_no, NEW.reference), private.cash_entry_description(NEW), 'cash_transaction', NEW.id, lines);
  ELSE
    -- An edited operation (amount, account, date, kind): reverse what was posted for the old values, post the new.
    SELECT coalesce(jsonb_agg(x), '[]') INTO lines FROM (
      SELECT jsonb_build_object('account_id', l.account_id, 'debit', l.credit, 'credit', l.debit, 'memo', 'Düzəliş: ' || coalesce(l.memo, '')) x
        FROM private.cash_gl_lines(OLD) l
      UNION ALL
      SELECT jsonb_build_object('account_id', l.account_id, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo)
        FROM private.cash_gl_lines(NEW) l) s;
    PERFORM private.post_ledger_lines(NEW.tenant_id, (now() AT TIME ZONE 'Asia/Baku')::date,
      coalesce(NEW.transaction_no, NEW.reference), 'Kassa əməliyyatının düzəlişi', 'cash_transaction_adjustment', NEW.id, lines);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_cash_transaction_gl ON public.cash_transactions;
CREATE TRIGGER trg_post_cash_transaction_gl
  AFTER INSERT ON public.cash_transactions
  FOR EACH ROW EXECUTE FUNCTION private.post_cash_transaction_gl();

DROP TRIGGER IF EXISTS trg_post_cash_transaction_gl_update ON public.cash_transactions;
CREATE TRIGGER trg_post_cash_transaction_gl_update
  AFTER UPDATE OF amount, account_id, direction, category, reference_id, reversal_of ON public.cash_transactions
  FOR EACH ROW
  WHEN (OLD.amount IS DISTINCT FROM NEW.amount OR OLD.account_id IS DISTINCT FROM NEW.account_id
        OR OLD.direction IS DISTINCT FROM NEW.direction OR OLD.category IS DISTINCT FROM NEW.category
        OR OLD.reference_id IS DISTINCT FROM NEW.reference_id OR OLD.reversal_of IS DISTINCT FROM NEW.reversal_of)
  EXECUTE FUNCTION private.post_cash_transaction_gl();

-- Cash account opening balance: Dr cash / Cr 3000 (a change posts the difference).
CREATE OR REPLACE FUNCTION private.post_cash_opening_gl()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE delta numeric; cash_gl uuid; equity uuid;
BEGIN
  delta := round(coalesce(NEW.opening_balance, 0) - CASE WHEN TG_OP = 'UPDATE' THEN coalesce(OLD.opening_balance, 0) ELSE 0 END, 2);
  IF delta = 0 THEN RETURN NEW; END IF;
  cash_gl := coalesce(NEW.gl_account_id, private.ledger_account(NEW.tenant_id, CASE WHEN NEW.type = 'bank' THEN '1010' ELSE '1000' END));
  equity := private.ledger_account(NEW.tenant_id, '3000');
  PERFORM private.post_ledger_lines(NEW.tenant_id,
    CASE WHEN TG_OP = 'INSERT' THEN (coalesce(NEW.created_at, now()) AT TIME ZONE 'Asia/Baku')::date ELSE (now() AT TIME ZONE 'Asia/Baku')::date END,
    coalesce(NEW.code, NEW.account_no), 'Kassanın açılış qalığı', 'cash_opening_balance', NEW.id,
    jsonb_build_array(
      jsonb_build_object('account_id', CASE WHEN delta > 0 THEN cash_gl ELSE equity END, 'debit', abs(delta), 'credit', 0, 'memo', 'Açılış qalığı'),
      jsonb_build_object('account_id', CASE WHEN delta > 0 THEN equity ELSE cash_gl END, 'debit', 0, 'credit', abs(delta), 'memo', 'Açılış qalığı')));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_cash_opening_gl ON public.cash_accounts;
CREATE TRIGGER trg_post_cash_opening_gl
  AFTER INSERT OR UPDATE OF opening_balance ON public.cash_accounts
  FOR EACH ROW EXECUTE FUNCTION private.post_cash_opening_gl();

-- A credit without a sale order (opening-balance import, manual credit) brings its open principal into
-- 1200 against 3000, one instalment at a time as the schedule is written. A restructured credit is skipped:
-- its balance moved over from a credit already counted.
CREATE OR REPLACE FUNCTION private.post_opening_credit_installment_gl()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE contract public.credit_contracts%rowtype; open_amount numeric;
BEGIN
  SELECT * INTO contract FROM public.credit_contracts WHERE id = NEW.credit_id;
  -- A restructured credit carries over a balance that is already in 1200 (restructure_credit_contract).
  IF NOT FOUND OR contract.order_id IS NOT NULL OR contract.collection_stage = 'restructured' THEN RETURN NEW; END IF;
  open_amount := round(greatest(0, coalesce(NEW.principal_due, 0) - coalesce(NEW.principal_paid, 0)), 2);
  PERFORM private.post_ledger_lines(NEW.tenant_id, coalesce(contract.start_date, (now() AT TIME ZONE 'Asia/Baku')::date),
    contract.contract_no, 'Kreditin başlanğıc qalığı', 'opening_credit_installment', NEW.id,
    jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account(NEW.tenant_id, '1200'), 'debit', open_amount, 'credit', 0, 'memo', 'Debitor borcu'),
      jsonb_build_object('account_id', private.ledger_account(NEW.tenant_id, '3000'), 'debit', 0, 'credit', open_amount, 'memo', 'Başlanğıc qalıq')));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_opening_credit_installment_gl ON public.credit_installments;
CREATE TRIGGER trg_post_opening_credit_installment_gl
  AFTER INSERT ON public.credit_installments
  FOR EACH ROW EXECUTE FUNCTION private.post_opening_credit_installment_gl();

-- Manual stock write-off: Dr 6300 / Cr 2050 at the movement's cost.
CREATE OR REPLACE FUNCTION private.post_stock_write_off_gl()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE value numeric := round(abs(coalesce(NEW.quantity, 0)) * coalesce(NEW.unit_cost, 0), 2);
BEGIN
  PERFORM private.post_ledger_lines(NEW.tenant_id, (coalesce(NEW.created_at, now()) AT TIME ZONE 'Asia/Baku')::date,
    NEW.note, 'Anbar silinməsi', 'stock_write_off', NEW.id,
    jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account(NEW.tenant_id, '6300'), 'debit', value, 'credit', 0, 'memo', 'Mal itkisi'),
      jsonb_build_object('account_id', private.ledger_account(NEW.tenant_id, '2050'), 'debit', 0, 'credit', value, 'memo', 'Mal ehtiyatı')));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_stock_write_off_gl ON public.stock_movements;
CREATE TRIGGER trg_post_stock_write_off_gl
  AFTER INSERT ON public.stock_movements
  FOR EACH ROW WHEN (NEW.reference_type = 'manual_write_off')
  EXECUTE FUNCTION private.post_stock_write_off_gl();

REVOKE ALL ON FUNCTION private.ledger_account(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sale_receipt_account(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_gl_lines(public.cash_transactions) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.post_ledger_lines(uuid, date, text, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- History: post everything above once, in the order it happened, outside locked periods.
DO $$
DECLARE
  account_row public.cash_accounts%rowtype;
  tx public.cash_transactions%rowtype;
  movement public.stock_movements%rowtype;
  contract record;
  lines jsonb;
  posted_count integer := 0;
  skipped_locked integer := 0;
  entry_date date;
BEGIN
  FOR account_row IN SELECT * FROM public.cash_accounts WHERE coalesce(opening_balance, 0) <> 0 ORDER BY created_at, id LOOP
    entry_date := (coalesce(account_row.created_at, now()) AT TIME ZONE 'Asia/Baku')::date;
    IF private.accounting_date_locked(account_row.tenant_id, entry_date)
       OR EXISTS (SELECT 1 FROM public.journal_entries WHERE source_type = 'cash_opening_balance' AND source_id = account_row.id) THEN
      skipped_locked := skipped_locked + 1; CONTINUE;
    END IF;
    PERFORM private.post_ledger_lines(account_row.tenant_id, entry_date, coalesce(account_row.code, account_row.account_no),
      'Kassanın açılış qalığı', 'cash_opening_balance', account_row.id, jsonb_build_array(
        jsonb_build_object('account_id', CASE WHEN account_row.opening_balance > 0 THEN coalesce(account_row.gl_account_id, private.ledger_account(account_row.tenant_id, CASE WHEN account_row.type = 'bank' THEN '1010' ELSE '1000' END)) ELSE private.ledger_account(account_row.tenant_id, '3000') END,
          'debit', abs(round(account_row.opening_balance, 2)), 'credit', 0, 'memo', 'Açılış qalığı'),
        jsonb_build_object('account_id', CASE WHEN account_row.opening_balance > 0 THEN private.ledger_account(account_row.tenant_id, '3000') ELSE coalesce(account_row.gl_account_id, private.ledger_account(account_row.tenant_id, CASE WHEN account_row.type = 'bank' THEN '1010' ELSE '1000' END)) END,
          'debit', 0, 'credit', abs(round(account_row.opening_balance, 2)), 'memo', 'Açılış qalığı')));
    posted_count := posted_count + 1;
  END LOOP;

  -- Opening credits: the principal still open when imported (paid now minus what was collected since).
  FOR contract IN
    SELECT c.id, c.tenant_id, c.contract_no, coalesce(c.start_date, c.created_at::date) start_date,
           round(sum(i.principal_due) - (sum(i.principal_paid) - coalesce((SELECT sum(p.principal_amount) FROM public.credit_payments p
             WHERE p.credit_id = c.id AND p.reversed_at IS NULL), 0)), 2) open_amount
      FROM public.credit_contracts c JOIN public.credit_installments i ON i.credit_id = c.id
     WHERE c.order_id IS NULL AND c.status <> 'cancelled' AND c.collection_stage IS DISTINCT FROM 'restructured'
     GROUP BY c.id, c.tenant_id, c.contract_no, c.start_date, c.created_at
  LOOP
    IF contract.open_amount <= 0 OR private.accounting_date_locked(contract.tenant_id, contract.start_date)
       OR EXISTS (SELECT 1 FROM public.journal_entries WHERE source_type = 'opening_credit' AND source_id = contract.id) THEN
      CONTINUE;
    END IF;
    PERFORM private.post_ledger_lines(contract.tenant_id, contract.start_date, contract.contract_no, 'Kreditin başlanğıc qalığı',
      'opening_credit', contract.id, jsonb_build_array(
        jsonb_build_object('account_id', private.ledger_account(contract.tenant_id, '1200'), 'debit', contract.open_amount, 'credit', 0, 'memo', 'Debitor borcu'),
        jsonb_build_object('account_id', private.ledger_account(contract.tenant_id, '3000'), 'debit', 0, 'credit', contract.open_amount, 'memo', 'Başlanğıc qalıq')));
    posted_count := posted_count + 1;
  END LOOP;

  FOR tx IN SELECT * FROM public.cash_transactions ORDER BY created_at, id LOOP
    entry_date := (coalesce(tx.occurred_at, tx.created_at) AT TIME ZONE 'Asia/Baku')::date;
    IF EXISTS (SELECT 1 FROM public.journal_entries WHERE source_type = 'cash_transaction' AND source_id = tx.id) THEN CONTINUE; END IF;
    IF private.accounting_date_locked(tx.tenant_id, entry_date) THEN skipped_locked := skipped_locked + 1; CONTINUE; END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('account_id', l.account_id, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo)), '[]')
      INTO lines FROM private.cash_gl_lines(tx) l;
    IF private.post_ledger_lines(tx.tenant_id, entry_date, coalesce(tx.transaction_no, tx.reference),
         private.cash_entry_description(tx), 'cash_transaction', tx.id, lines) IS NOT NULL THEN
      posted_count := posted_count + 1;
    END IF;
  END LOOP;

  FOR movement IN SELECT * FROM public.stock_movements WHERE reference_type = 'manual_write_off' ORDER BY created_at, id LOOP
    entry_date := (coalesce(movement.created_at, now()) AT TIME ZONE 'Asia/Baku')::date;
    IF private.accounting_date_locked(movement.tenant_id, entry_date)
       OR EXISTS (SELECT 1 FROM public.journal_entries WHERE source_type = 'stock_write_off' AND source_id = movement.id) THEN
      CONTINUE;
    END IF;
    PERFORM private.post_ledger_lines(movement.tenant_id, entry_date, movement.note, 'Anbar silinməsi', 'stock_write_off', movement.id,
      jsonb_build_array(
        jsonb_build_object('account_id', private.ledger_account(movement.tenant_id, '6300'), 'debit', round(abs(movement.quantity) * coalesce(movement.unit_cost, 0), 2), 'credit', 0, 'memo', 'Mal itkisi'),
        jsonb_build_object('account_id', private.ledger_account(movement.tenant_id, '2050'), 'debit', 0, 'credit', round(abs(movement.quantity) * coalesce(movement.unit_cost, 0), 2), 'memo', 'Mal ehtiyatı')));
  END LOOP;

  RAISE NOTICE 'cash ledger backfill: % entries posted, % skipped in locked periods', posted_count, skipped_locked;
END;
$$;
