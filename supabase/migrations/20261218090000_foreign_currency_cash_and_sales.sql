-- Cash and sales in a foreign currency reach the ledger at their AZN value.
--
-- The ledger is kept in AZN, but a cash line was posted at its own amount whatever its currency: 100 USD
-- received reached 1000/1010 as 100 ₼. A sale in USD posted its USD total to 1200 and 4000 as manat.
--
-- From now on each cash account, cash line and sale keeps the AZN rate it was recorded with (fx_rate):
--   * the rate is the latest one on the Valyutalar page on or before the date; for USD without one it is 1.7
--     (1 USD = 1.7 AZN); another currency without a rate is refused (exchange_rate_missing);
--   * a receipt for a sale in the same currency takes the sale's rate, and a reversal the reversed line's rate,
--     so the advance, the receivable and the cash entry net out exactly;
--   * the ledger posts amount × rate; the daily cash, receivables and customer-limit figures use the same values.
-- A sale can be in another currency only when the company has an active cash account in it
-- (foreign_currency_not_supported); a cash line must be in its account's currency (currency_mismatch); a sale
-- in another currency cannot go on credit; currency cannot change on an account or a sale that has movements.
-- Rows written before this migration keep rate 1, the value they were posted with.
-- Not done here: month-end revaluation of foreign cash at the current rate.

ALTER TABLE public.cash_accounts ADD COLUMN IF NOT EXISTS fx_rate numeric(18, 6) NOT NULL DEFAULT 1;
ALTER TABLE public.cash_transactions ADD COLUMN IF NOT EXISTS fx_rate numeric(18, 6) NOT NULL DEFAULT 1;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS fx_rate numeric(18, 6) NOT NULL DEFAULT 1;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cash_accounts_fx_rate_positive') THEN
    ALTER TABLE public.cash_accounts ADD CONSTRAINT cash_accounts_fx_rate_positive CHECK (fx_rate > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cash_transactions_fx_rate_positive') THEN
    ALTER TABLE public.cash_transactions ADD CONSTRAINT cash_transactions_fx_rate_positive CHECK (fx_rate > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_fx_rate_positive') THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_fx_rate_positive CHECK (fx_rate > 0);
  END IF;
END;
$$;

-- AZN per one unit of _currency on _date.
CREATE OR REPLACE FUNCTION private.azn_rate(_tenant uuid, _currency text, _date date)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cur text := upper(trim(coalesce(_currency, 'AZN')));
  found_rate numeric;
BEGIN
  IF cur = 'AZN' THEN RETURN 1; END IF;
  SELECT r.rate INTO found_rate FROM public.exchange_rates r
   WHERE r.tenant_id = _tenant AND upper(r.currency_code) = cur AND r.rate > 0
     AND r.rate_date <= coalesce(_date, (now() AT TIME ZONE 'Asia/Baku')::date)
   ORDER BY r.rate_date DESC, r.created_at DESC
   LIMIT 1;
  IF found_rate IS NOT NULL THEN RETURN found_rate; END IF;
  IF cur = 'USD' THEN RETURN 1.7; END IF;
  RAISE EXCEPTION 'exchange_rate_missing' USING DETAIL = cur;
END;
$$;

CREATE OR REPLACE FUNCTION private.cash_account_fx()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.currency := upper(trim(coalesce(NEW.currency, 'AZN')));
  IF TG_OP = 'UPDATE' THEN
    IF NEW.currency = upper(trim(coalesce(OLD.currency, 'AZN'))) THEN
      NEW.fx_rate := OLD.fx_rate;
      RETURN NEW;
    END IF;
    IF EXISTS (SELECT 1 FROM public.cash_transactions t WHERE t.account_id = NEW.id) THEN
      RAISE EXCEPTION 'cash_account_currency_locked';
    END IF;
  END IF;
  NEW.fx_rate := private.azn_rate(NEW.tenant_id, NEW.currency, (now() AT TIME ZONE 'Asia/Baku')::date);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cash_account_fx ON public.cash_accounts;
CREATE TRIGGER trg_cash_account_fx
  BEFORE INSERT OR UPDATE OF currency, fx_rate ON public.cash_accounts
  FOR EACH ROW EXECUTE FUNCTION private.cash_account_fx();

CREATE OR REPLACE FUNCTION private.cash_transaction_fx()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cur text := upper(trim(coalesce(NEW.currency, 'AZN')));
  account_currency text;
  sale public.orders%rowtype;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- The rate stays what the line was recorded and posted with.
    IF cur IS DISTINCT FROM upper(trim(coalesce(OLD.currency, 'AZN'))) THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
    NEW.fx_rate := OLD.fx_rate;
    RETURN NEW;
  END IF;
  SELECT upper(trim(coalesce(a.currency, 'AZN'))) INTO account_currency FROM public.cash_accounts a WHERE a.id = NEW.account_id;
  IF account_currency IS NOT NULL AND account_currency <> cur THEN
    RAISE EXCEPTION 'currency_mismatch' USING DETAIL = cur || ' <> ' || account_currency;
  END IF;
  IF NEW.reversal_of IS NOT NULL THEN
    SELECT coalesce(t.fx_rate, 1) INTO NEW.fx_rate FROM public.cash_transactions t WHERE t.id = NEW.reversal_of;
    NEW.fx_rate := coalesce(NEW.fx_rate, 1);
    RETURN NEW;
  END IF;
  IF NEW.category IN ('sales_payment', 'receivable_payment', 'sales_refund') THEN
    SELECT * INTO sale FROM public.orders o
     WHERE o.tenant_id = NEW.tenant_id
       AND (o.id = NEW.reference_id OR (NEW.reference_id IS NULL AND o.order_no = NEW.reference))
     LIMIT 1;
    IF sale.id IS NOT NULL AND upper(trim(coalesce(sale.currency, 'AZN'))) <> cur THEN
      RAISE EXCEPTION 'currency_mismatch' USING DETAIL = cur || ' <> ' || coalesce(sale.currency, 'AZN');
    END IF;
    IF sale.id IS NOT NULL THEN
      NEW.fx_rate := coalesce(sale.fx_rate, 1);
      RETURN NEW;
    END IF;
  END IF;
  NEW.fx_rate := private.azn_rate(NEW.tenant_id, cur, (coalesce(NEW.occurred_at, now()) AT TIME ZONE 'Asia/Baku')::date);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cash_transaction_fx ON public.cash_transactions;
CREATE TRIGGER trg_cash_transaction_fx
  BEFORE INSERT OR UPDATE OF currency, fx_rate ON public.cash_transactions
  FOR EACH ROW EXECUTE FUNCTION private.cash_transaction_fx();

CREATE OR REPLACE FUNCTION private.order_fx()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cur text := upper(trim(coalesce(NEW.currency, 'AZN')));
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF cur = upper(trim(coalesce(OLD.currency, 'AZN'))) THEN
      NEW.fx_rate := OLD.fx_rate;
      RETURN NEW;
    END IF;
    IF EXISTS (SELECT 1 FROM public.order_accounting_events e WHERE e.order_id = NEW.id)
       OR EXISTS (SELECT 1 FROM public.cash_transactions t
                   WHERE t.tenant_id = NEW.tenant_id
                     AND (t.reference_id = NEW.id OR (t.reference_id IS NULL AND t.reference = NEW.order_no))) THEN
      RAISE EXCEPTION 'order_currency_locked';
    END IF;
  END IF;
  IF cur <> 'AZN' AND NOT EXISTS (
       SELECT 1 FROM public.cash_accounts a
        WHERE a.tenant_id = NEW.tenant_id AND a.is_active AND upper(trim(coalesce(a.currency, 'AZN'))) = cur) THEN
    RAISE EXCEPTION 'foreign_currency_not_supported' USING DETAIL = cur;
  END IF;
  NEW.fx_rate := private.azn_rate(NEW.tenant_id, cur, coalesce(NEW.order_date, (now() AT TIME ZONE 'Asia/Baku')::date));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_fx ON public.orders;
CREATE TRIGGER trg_order_fx
  BEFORE INSERT OR UPDATE OF currency, fx_rate ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.order_fx();

-- Credit is kept in AZN: a sale in another currency cannot go on credit.
CREATE OR REPLACE FUNCTION private.credit_contract_azn_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.order_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.orders o WHERE o.id = NEW.order_id AND upper(trim(coalesce(o.currency, 'AZN'))) <> 'AZN') THEN
    RAISE EXCEPTION 'foreign_currency_credit_not_supported';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_credit_contract_azn_only ON public.credit_contracts;
CREATE TRIGGER trg_credit_contract_azn_only
  BEFORE INSERT OR UPDATE OF order_id ON public.credit_contracts
  FOR EACH ROW EXECUTE FUNCTION private.credit_contract_azn_only();

-- Copied from 20261216090000; the amount is converted to AZN.
CREATE OR REPLACE FUNCTION private.cash_gl_lines(tx public.cash_transactions)
RETURNS TABLE(account_id uuid, debit numeric, credit numeric, memo text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cash_gl uuid;
  -- Posted in AZN: a line in another currency is converted at the rate it was recorded with.
  amount numeric := round(coalesce(tx.amount, 0) * coalesce(tx.fx_rate, 1), 2);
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
  ELSIF tx.category = 'vat_payment' THEN
    -- Paying VAT (pay_vat): settles output VAT.
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, '2100'),
      'amount', amount, 'memo', 'ƏDV ödənişi'));
  ELSIF tx.category = 'shipment_cost_payment' THEN
    -- Paying a landed cost of a shipment (pay_shipment_cost): settles what the receipt credited to 2200.
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, '2200'),
      'amount', amount, 'memo', 'Yükləmə xərci'));
  ELSIF tx.category IN ('fixed_asset_purchase', 'fixed_asset_sale', 'fixed_asset_cancel') THEN
    -- Buying a fixed asset debits 1600; selling it or cancelling its registration credits 1600
    -- (register_fixed_asset, dispose_fixed_asset, cancel_fixed_asset).
    splits := jsonb_build_array(jsonb_build_object('account', private.ledger_account(tx.tenant_id, '1600'),
      'amount', amount, 'memo', 'Əsas vəsait'));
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

-- Copied from 20261203090000; a sale in another currency is posted at its AZN value.
CREATE OR REPLACE FUNCTION public.process_sales_order_status(_order_id uuid, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE o public.orders%rowtype; it record; b record; l record; need numeric; take numeric; method text; mv uuid; cogs numeric:=0; je uuid; n int:=1;
 ar uuid; rev uuid; vat uuid; ia uuid; ca uuid; aa uuid; paid numeric; oldq numeric; oldc numeric; available numeric;
 fx numeric; ar_amt numeric; rev_amt numeric; vat_amt numeric;
BEGIN
 SELECT * INTO o FROM public.orders WHERE id=_order_id FOR UPDATE;
 IF o.id IS NULL OR auth.uid() IS NULL OR NOT (
   private.has_module_access(o.tenant_id,'sales','edit') OR
   (_status='delivered' AND (private.has_module_access(o.tenant_id,'deliveries','edit') OR private.has_module_access(o.tenant_id,'warehouse','edit')))
 ) THEN RAISE EXCEPTION 'permission_denied'; END IF;
 IF _status NOT IN('draft','pending','confirmed','processing','shipped','delivered','cancelled') THEN RAISE EXCEPTION 'invalid_status'; END IF;
 
  IF _status='cancelled' THEN
    PERFORM public.reverse_sales_order_v3(o.tenant_id,o.id,'Status üzrə ləğv','status-cancel:'||o.id);
    RETURN;
  END IF;
  PERFORM private.assert_open_accounting_period(o.tenant_id,current_date);
  -- canonical_delivery_columns
  IF o.status='cancelled' THEN
    IF _status='cancelled' THEN RETURN; END IF;
    RAISE EXCEPTION 'cancelled_order_is_terminal';
  END IF;
  IF _status='delivered' THEN
  IF EXISTS(SELECT 1 FROM public.order_accounting_events WHERE order_id=o.id AND event_type='delivery') THEN UPDATE public.orders SET status='delivered' WHERE id=o.id; RETURN; END IF;
  PERFORM public.ensure_inventory_accounts(o.tenant_id); SELECT valuation_method INTO method FROM public.inventory_accounting_settings WHERE tenant_id=o.tenant_id;
  FOR it IN SELECT * FROM public.order_items WHERE order_id=o.id ORDER BY line_no FOR UPDATE LOOP
   IF it.product_id IS NULL THEN CONTINUE; END IF; need:=it.qty;
   
   -- protected_delivery_stock: lock balances before cost layers in either valuation mode.
   PERFORM 1 FROM public.stock_balances WHERE tenant_id=o.tenant_id AND product_id=it.product_id
     ORDER BY warehouse_id FOR UPDATE;
   IF method='fifo' THEN
    FOR l IN SELECT * FROM public.inventory_cost_layers cl WHERE tenant_id=o.tenant_id AND product_id=it.product_id AND remaining_qty>0
      AND (NOT EXISTS(SELECT 1 FROM public.deliveries d WHERE d.order_id=o.id AND d.status IN('pending','ready'))
        OR EXISTS(SELECT 1 FROM public.deliveries d WHERE d.order_id=o.id AND d.status IN('pending','ready') AND d.warehouse_id=cl.warehouse_id))
      ORDER BY received_at,id FOR UPDATE LOOP
     
     EXIT WHEN need<=0;
     SELECT sb.on_hand-sb.reserved-COALESCE(sb.problem_qty,0)+COALESCE((
       SELECT sum(sr.quantity) FROM public.stock_reservations sr WHERE sr.tenant_id=o.tenant_id
         AND sr.order_id=o.id AND sr.warehouse_id=l.warehouse_id
         AND sr.product_id=it.product_id AND sr.status='active'
     ),0) INTO available FROM public.stock_balances sb WHERE sb.tenant_id=o.tenant_id
       AND sb.warehouse_id=l.warehouse_id AND sb.product_id=it.product_id;
     take:=LEAST(need,l.remaining_qty,GREATEST(COALESCE(available,0),0));
     IF take<=0 THEN CONTINUE; END IF; UPDATE public.inventory_cost_layers SET remaining_qty=remaining_qty-take WHERE id=l.id;
     UPDATE public.stock_balances SET on_hand=on_hand-take,updated_at=now() WHERE tenant_id=o.tenant_id AND warehouse_id=l.warehouse_id AND product_id=it.product_id AND on_hand>=take;
     IF NOT FOUND THEN RAISE EXCEPTION 'Stok və maya qatı uyğun deyil: %',it.description; END IF;
     INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by) VALUES(o.tenant_id,l.warehouse_id,it.product_id,'delivery',-take,l.unit_cost,'sales_order',o.id,o.order_no||' təhvil',auth.uid()) RETURNING id INTO mv;
     INSERT INTO public.sales_cost_allocations(tenant_id,order_id,order_item_id,warehouse_id,product_id,cost_layer_id,stock_movement_id,quantity,unit_cost,total_cost) VALUES(o.tenant_id,o.id,it.id,l.warehouse_id,it.product_id,l.id,mv,take,l.unit_cost,take*l.unit_cost);
     cogs:=cogs+take*l.unit_cost; need:=need-take;
    END LOOP;
   ELSE
    FOR b IN SELECT * FROM public.stock_balances sb WHERE tenant_id=o.tenant_id AND product_id=it.product_id AND on_hand>0
      AND (NOT EXISTS(SELECT 1 FROM public.deliveries d WHERE d.order_id=o.id AND d.status IN('pending','ready'))
        OR EXISTS(SELECT 1 FROM public.deliveries d WHERE d.order_id=o.id AND d.status IN('pending','ready') AND d.warehouse_id=sb.warehouse_id))
      ORDER BY warehouse_id FOR UPDATE LOOP
     
     EXIT WHEN need<=0;
     SELECT COALESCE(sum(sr.quantity),0) INTO available FROM public.stock_reservations sr
       WHERE sr.tenant_id=o.tenant_id AND sr.order_id=o.id AND sr.warehouse_id=b.warehouse_id
         AND sr.product_id=it.product_id AND sr.status='active';
     take:=LEAST(need,GREATEST(b.on_hand-b.reserved-COALESCE(b.problem_qty,0)+available,0));
     IF take<=0 THEN CONTINUE; END IF; UPDATE public.stock_balances SET on_hand=on_hand-take,updated_at=now() WHERE tenant_id=o.tenant_id AND warehouse_id=b.warehouse_id AND product_id=b.product_id;
     INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by) VALUES(o.tenant_id,b.warehouse_id,it.product_id,'delivery',-take,COALESCE(b.avg_cost,0),'sales_order',o.id,o.order_no||' təhvil',auth.uid()) RETURNING id INTO mv;
     INSERT INTO public.sales_cost_allocations(tenant_id,order_id,order_item_id,warehouse_id,product_id,stock_movement_id,quantity,unit_cost,total_cost) VALUES(o.tenant_id,o.id,it.id,b.warehouse_id,it.product_id,mv,take,COALESCE(b.avg_cost,0),take*COALESCE(b.avg_cost,0));
     cogs:=cogs+take*COALESCE(b.avg_cost,0); need:=need-take;
    END LOOP;
   END IF;
   IF need>0.0005 THEN RAISE EXCEPTION 'Anbarda kifayət qədər məhsul yoxdur: %',COALESCE(it.description,it.product_id::text); END IF;
  END LOOP;
  UPDATE public.stock_balances sb
     SET reserved=GREATEST(0, sb.reserved - agg.q), updated_at=now()
    FROM (SELECT tenant_id,warehouse_id,product_id,SUM(quantity) q
            FROM public.stock_reservations
           WHERE order_id=o.id AND status='active'
           GROUP BY 1,2,3) agg
   WHERE sb.tenant_id=agg.tenant_id AND sb.warehouse_id=agg.warehouse_id AND sb.product_id=agg.product_id;
  UPDATE public.stock_reservations SET status='fulfilled', updated_at=now() WHERE order_id=o.id AND status='active';
  ar:=public.gl_account_by_code(o.tenant_id,'1200'); rev:=public.gl_account_by_code(o.tenant_id,'4000'); vat:=public.gl_account_by_code(o.tenant_id,'2100'); ia:=public.gl_account_by_code(o.tenant_id,'2050'); ca:=public.gl_account_by_code(o.tenant_id,'5000'); aa:=public.gl_account_by_code(o.tenant_id,'2300');
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by) VALUES(o.tenant_id,o.order_date,o.order_no,'Satış və maya uçotu','sales_order_delivery',o.id,auth.uid()) RETURNING id INTO je;
  -- A sale in another currency is posted in AZN at the rate fixed on the sale (orders.fx_rate).
  fx:=coalesce(o.fx_rate,1);
  IF fx=1 THEN ar_amt:=o.total; rev_amt:=o.subtotal; vat_amt:=COALESCE(o.vat_total,0);
  ELSE vat_amt:=round(COALESCE(o.vat_total,0)*fx,2); ar_amt:=round(o.total*fx,2); rev_amt:=ar_amt-vat_amt; END IF;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES(je,ar,ar_amt,0,'Müştəri borcu',1),(je,rev,0,rev_amt,'Satış gəliri',2),(je,vat,0,vat_amt,'ƏDV',3); n:=4;
  IF cogs>0 THEN INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES(je,ca,round(cogs,2),0,'Satışın mayası',n),(je,ia,0,round(cogs,2),'Mal ehtiyatı',n+1); n:=n+2; END IF;
  -- In another currency the receipts sit in 2300 at their AZN value: move exactly that.
  IF fx=1 THEN paid:=LEAST(COALESCE(o.paid_amount,0),o.total);
  ELSE paid:=LEAST(GREATEST(private.order_advance_balance(o.tenant_id,o.id),0),ar_amt); END IF;
  IF paid>0 THEN INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES(je,aa,paid,0,'Avansın bağlanması',n),(je,ar,0,paid,'Ödənilmiş debitor',n+1); END IF;
  UPDATE public.journal_entries SET posted=true WHERE id=je; INSERT INTO public.order_accounting_events(tenant_id,order_id,event_type,journal_entry_id,amount,cogs,created_by) VALUES(o.tenant_id,o.id,'delivery',je,ar_amt,round(cogs,2),auth.uid()); UPDATE public.orders SET status='delivered',updated_at=now() WHERE id=o.id;
 ELSIF _status='cancelled' AND EXISTS(SELECT 1 FROM public.order_accounting_events WHERE order_id=o.id AND event_type='delivery') THEN
  IF EXISTS(SELECT 1 FROM public.order_accounting_events WHERE order_id=o.id AND event_type='cancellation') THEN RETURN; END IF;
  FOR b IN SELECT * FROM public.sales_cost_allocations WHERE order_id=o.id AND reversed_at IS NULL FOR UPDATE LOOP
   SELECT COALESCE(on_hand,0),COALESCE(avg_cost,0) INTO oldq,oldc FROM public.stock_balances WHERE tenant_id=o.tenant_id AND warehouse_id=b.warehouse_id AND product_id=b.product_id FOR UPDATE;
   UPDATE public.stock_balances SET on_hand=COALESCE(oldq,0)+b.quantity,updated_at=now() WHERE tenant_id=o.tenant_id AND warehouse_id=b.warehouse_id AND product_id=b.product_id;
   IF b.cost_layer_id IS NOT NULL THEN UPDATE public.inventory_cost_layers SET remaining_qty=remaining_qty+b.quantity WHERE id=b.cost_layer_id; END IF;
   INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by) VALUES(o.tenant_id,b.warehouse_id,b.product_id,'receipt',b.quantity,b.unit_cost,'sales_return',o.id,o.order_no||' ləğv',auth.uid()); UPDATE public.sales_cost_allocations SET reversed_at=now() WHERE id=b.id;
  END LOOP;
  SELECT e.cogs INTO cogs FROM public.order_accounting_events e WHERE e.order_id=o.id AND e.event_type='delivery';
  ar:=public.gl_account_by_code(o.tenant_id,'1200'); rev:=public.gl_account_by_code(o.tenant_id,'4000'); vat:=public.gl_account_by_code(o.tenant_id,'2100'); ia:=public.gl_account_by_code(o.tenant_id,'2050'); ca:=public.gl_account_by_code(o.tenant_id,'5000'); aa:=public.gl_account_by_code(o.tenant_id,'2300'); paid:=LEAST(COALESCE(o.paid_amount,0),o.total);
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by) VALUES(o.tenant_id,current_date,o.order_no||'-L','Satışın ləğvi','sales_order_cancellation',o.id,auth.uid()) RETURNING id INTO je;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES(je,rev,o.subtotal,0,'Gəlirin ləğvi',1),(je,vat,COALESCE(o.vat_total,0),0,'ƏDV ləğvi',2),(je,ar,0,o.total-paid,'Debitor ləğvi',3),(je,aa,0,paid,'Geri ödəniləcək məbləğ',4);
  IF COALESCE(cogs,0)>0 THEN INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES(je,ia,cogs,0,'Stok qaytarması',5),(je,ca,0,cogs,'Maya ləğvi',6); END IF;
  UPDATE public.journal_entries SET posted=true WHERE id=je; INSERT INTO public.order_accounting_events(tenant_id,order_id,event_type,journal_entry_id,amount,cogs,created_by) VALUES(o.tenant_id,o.id,'cancellation',je,o.total,COALESCE(cogs,0),auth.uid()); UPDATE public.orders SET status='cancelled',updated_at=now() WHERE id=o.id;
 ELSE
  IF o.status='delivered' THEN RAISE EXCEPTION 'Təhvil verilmiş satış yalnız ləğv edilə bilər'; END IF; o.status:=_status; UPDATE public.orders SET status=o.status,updated_at=now() WHERE id=o.id;
 END IF;
END
$function$;

-- Copied from 20261209120000; receipts at their AZN value.
CREATE OR REPLACE FUNCTION private.receivables_register(_tenant uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH delivered AS (
    SELECT ev.order_id, o.order_no, round(coalesce(ev.amount, o.total, 0), 2) AS amount
      FROM public.order_accounting_events ev
      JOIN public.orders o ON o.id = ev.order_id
     WHERE ev.tenant_id = _tenant AND ev.event_type = 'delivery'
       AND NOT EXISTS (SELECT 1 FROM public.order_accounting_events c
                        WHERE c.order_id = ev.order_id AND c.event_type = 'cancellation')
  ), contracts AS (
    SELECT c.id, c.order_id FROM public.credit_contracts c JOIN delivered d ON d.order_id = c.order_id
     WHERE c.tenant_id = _tenant
  ), receipts AS (
    SELECT t.id, round(t.amount * coalesce(t.fx_rate, 1), 2) AS amount FROM public.cash_transactions t JOIN delivered d
        ON t.reference_id = d.order_id OR (t.reference_id IS NULL AND t.reference = d.order_no)
     WHERE t.tenant_id = _tenant AND t.reversal_of IS NULL AND t.direction::text = 'in'
       AND t.category IN ('sales_payment', 'receivable_payment')
    UNION ALL
    SELECT t.id, round(t.amount * coalesce(t.fx_rate, 1), 2) FROM public.cash_transactions t JOIN contracts c ON t.reference_id = c.id
     WHERE t.tenant_id = _tenant AND t.reversal_of IS NULL AND t.category = 'credit_initial'
    UNION ALL
    SELECT t.id, round(t.amount, 2) - least(round(t.amount, 2), round(coalesce(p.penalty_amount, 0), 2))
      FROM public.cash_transactions t
      JOIN public.credit_payments p ON p.id = t.reference_id
      JOIN contracts c ON c.id = p.credit_id
     WHERE t.tenant_id = _tenant AND t.reversal_of IS NULL AND t.category = 'credit_payment'
  )
  SELECT round(
      coalesce((SELECT sum(amount) FROM delivered), 0)
    - coalesce((SELECT sum(r.amount) FROM receipts r
                 WHERE NOT EXISTS (SELECT 1 FROM public.cash_transactions x
                                    WHERE x.tenant_id = _tenant AND x.reversal_of = r.id)), 0)
    + coalesce((SELECT sum(greatest(0, coalesce(i.principal_due, 0) - coalesce(i.principal_paid, 0)))
                  FROM public.credit_installments i JOIN public.credit_contracts c ON c.id = i.credit_id
                 WHERE c.tenant_id = _tenant AND c.order_id IS NULL
                   AND c.status NOT IN ('closed', 'cancelled') AND i.status <> 'waived'), 0)
    + coalesce((SELECT sum(s.total - coalesce(s.paid_amount, 0)) FROM public.sales_invoices s
                 WHERE s.tenant_id = _tenant AND s.order_id IS NULL AND s.posted
                   AND s.status::text <> 'cancelled'), 0), 2)
$$;

-- Copied from 20261216090000; the cash register at AZN value.
CREATE OR REPLACE FUNCTION private.ledger_reconciliation(_tenant uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cash_register numeric;
  cash_accounts uuid[];
  stock_value numeric;
  stock_accounts uuid[];
  total_debit numeric;
  total_credit numeric;
  unbalanced integer;
  delivered_advances numeric;
  receivables numeric;
  receivable_accounts uuid[];
  payables numeric;
  payable_accounts uuid[];
  asset_book numeric;
  asset_accounts uuid[];
  checks jsonb := '[]'::jsonb;
BEGIN
  -- In AZN: each opening balance and cash line at the rate it was recorded with.
  SELECT round(coalesce(sum(round(coalesce(a.opening_balance, 0) * coalesce(a.fx_rate, 1), 2)), 0)
           + coalesce((SELECT sum(CASE WHEN t.direction::text = 'in' THEN 1 ELSE -1 END
                                  * round(t.amount * coalesce(t.fx_rate, 1), 2))
                         FROM public.cash_transactions t WHERE t.tenant_id = _tenant), 0), 2)
    INTO cash_register
    FROM public.cash_accounts a WHERE a.tenant_id = _tenant;
  SELECT coalesce(array_agg(DISTINCT c.id), '{}') INTO cash_accounts
    FROM public.chart_of_accounts c
   WHERE c.tenant_id = _tenant
     AND (c.code IN ('1000', '1010', '1090')
          OR c.id IN (SELECT a.gl_account_id FROM public.cash_accounts a WHERE a.tenant_id = _tenant AND a.gl_account_id IS NOT NULL));

  SELECT round(coalesce(sum(coalesce(on_hand, 0) * coalesce(avg_cost, 0)), 0), 2) INTO stock_value
    FROM public.stock_balances WHERE tenant_id = _tenant;
  SELECT coalesce(array_agg(c.id), '{}') INTO stock_accounts
    FROM public.chart_of_accounts c WHERE c.tenant_id = _tenant AND c.code = '2050';

  SELECT round(coalesce(sum(l.debit), 0), 2), round(coalesce(sum(l.credit), 0), 2) INTO total_debit, total_credit
    FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id
   WHERE e.tenant_id = _tenant AND e.posted;
  SELECT count(*) INTO unbalanced FROM (
    SELECT e.id FROM public.journal_entries e JOIN public.journal_lines l ON l.entry_id = e.id
     WHERE e.tenant_id = _tenant AND e.posted
     GROUP BY e.id HAVING abs(sum(l.debit) - sum(l.credit)) > 0.005) x;

  SELECT round(coalesce(sum(abs(private.order_advance_balance(_tenant, d.order_id))), 0), 2) INTO delivered_advances
    FROM (SELECT DISTINCT ev.order_id FROM public.order_accounting_events ev
           WHERE ev.tenant_id = _tenant AND ev.event_type = 'delivery'
             AND NOT EXISTS (SELECT 1 FROM public.order_accounting_events c
                              WHERE c.order_id = ev.order_id AND c.event_type = 'cancellation')) d;

  receivables := private.receivables_register(_tenant);
  SELECT coalesce(array_agg(c.id), '{}') INTO receivable_accounts
    FROM public.chart_of_accounts c WHERE c.tenant_id = _tenant AND c.code = '1200';

  payables := private.payables_register(_tenant);
  SELECT coalesce(array_agg(c.id), '{}') INTO payable_accounts
    FROM public.chart_of_accounts c WHERE c.tenant_id = _tenant AND c.code = '2200';

  asset_book := private.fixed_assets_book_value(_tenant);
  SELECT coalesce(array_agg(c.id), '{}') INTO asset_accounts
    FROM public.chart_of_accounts c WHERE c.tenant_id = _tenant AND c.code IN ('1600', '1690');

  checks := checks || private.reconciliation_check('cash', 'Kassa ↔ pul vəsaitləri hesabları (1000/1010/1090)',
    cash_register, private.ledger_balance(_tenant, cash_accounts));
  checks := checks || private.reconciliation_check('inventory', 'Anbar dəyəri ↔ 2050 Mal ehtiyatları',
    stock_value, private.ledger_balance(_tenant, stock_accounts));
  checks := checks || private.reconciliation_check('balance', 'Jurnal: debet cəmi ↔ kredit cəmi',
    total_debit, total_credit);
  checks := checks || private.reconciliation_check('entries', 'Balanssız jurnal yazılışları (say)',
    0, unbalanced);
  checks := checks || private.reconciliation_check('advances', 'Təhvil verilmiş satışlarda 2300 avans qalığı (0 olmalıdır)',
    0, delivered_advances);
  checks := checks || private.reconciliation_check('receivables', 'Debitorlar (satış, kredit, faktura) ↔ 1200 Debitor borcları',
    receivables, private.ledger_balance(_tenant, receivable_accounts));
  -- 2200 is a liability: its credit balance is what is owed.
  checks := checks || private.reconciliation_check('payables', 'Təchizatçılar (qəbul, faktura, yükləmə xərcləri) ↔ 2200 Təchizatçı borcları',
    payables, -private.ledger_balance(_tenant, payable_accounts));
  -- 1690 holds a credit balance, so the ledger balance of both is the book value.
  checks := checks || private.reconciliation_check('fixed_assets', 'Əsas vəsaitlərin qalıq dəyəri ↔ 1600 − 1690',
    asset_book, private.ledger_balance(_tenant, asset_accounts));
  RETURN checks;
END;
$$;

-- Copied from 20261203140000; the opening balance at the account's AZN rate.
CREATE OR REPLACE FUNCTION private.post_cash_opening_gl()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE delta numeric; cash_gl uuid; equity uuid;
BEGIN
  delta := round((coalesce(NEW.opening_balance, 0) - CASE WHEN TG_OP = 'UPDATE' THEN coalesce(OLD.opening_balance, 0) ELSE 0 END)
                 * coalesce(NEW.fx_rate, 1), 2);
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

-- Copied from 20261215110000; sales in another currency count at their AZN value.
CREATE OR REPLACE FUNCTION public.customer_credit_exposure(_tenant_id uuid, _customer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_limit numeric;
  v_orders numeric;
  v_credits numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT (coalesce(private.has_module_access(_tenant_id, 'sales', 'view'), false)
                                OR coalesce(private.has_module_access(_tenant_id, 'crm', 'view'), false)) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  SELECT c.credit_limit INTO v_limit FROM public.customers c WHERE c.id = _customer_id AND c.tenant_id = _tenant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_found'; END IF;

  SELECT coalesce(sum(greatest(0, coalesce(o.total, 0) - coalesce(o.paid_amount, 0)) * coalesce(o.fx_rate, 1)), 0) INTO v_orders
    FROM public.orders o
   WHERE o.tenant_id = _tenant_id AND o.customer_id = _customer_id
     AND o.status::text <> 'cancelled'
     AND NOT EXISTS (SELECT 1 FROM public.credit_contracts cc WHERE cc.order_id = o.id);

  SELECT coalesce(sum(greatest(0, coalesce(i.principal_due, 0) - coalesce(i.principal_paid, 0))), 0) INTO v_credits
    FROM public.credit_installments i
    JOIN public.credit_contracts cc ON cc.id = i.credit_id
   WHERE cc.tenant_id = _tenant_id AND cc.customer_id = _customer_id
     AND cc.status NOT IN ('closed', 'cancelled', 'draft') AND i.status <> 'waived';

  RETURN jsonb_build_object(
    'credit_limit', round(coalesce(v_limit, 0), 2),
    'exposure', round(v_orders + v_credits, 2),
    'available', CASE WHEN coalesce(v_limit, 0) > 0 THEN round(v_limit - v_orders - v_credits, 2) END);
END;
$$;

REVOKE ALL ON FUNCTION private.azn_rate(uuid, text, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_account_fx() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_transaction_fx() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.order_fx() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.credit_contract_azn_only() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.cash_gl_lines(public.cash_transactions) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.receivables_register(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ledger_reconciliation(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.post_cash_opening_gl() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_credit_exposure(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_credit_exposure(uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
