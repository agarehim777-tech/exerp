-- Pay vendor invoices in a foreign currency (follow-up to 20261218090000 and 20261219090000).
--
-- A USD purchase is received into stock at the order's exchange rate (procurement_shipment_lines.exchange_rate,
-- copied from purchase_orders.exchange_rate), so 2200 holds the AZN value at that rate. Until now the payment
-- commands refused any invoice not in AZN.
--
-- pay_vendor_invoice_atomic now pays a foreign-currency invoice from a cash account in the same currency:
--   Dr 2200  invoiced amount × order rate        (what the receipt credited)
--   Cr cash  invoiced amount × payment-day rate  (cash_transactions.fx_rate, as the cash checks count it)
--   the difference: Cr 4950 (gain) or Dr 6950 (loss)
-- vendor_invoice_payments.amount_base keeps the AZN value that closed 2200; the payables register uses it.
-- Foreign-currency invoices carry no Azerbaijani VAT (import VAT is paid at customs and goes into landed cost),
-- so a taxed line on one is refused.
--
-- A USD order left at the form's default rate of 1 put goods into stock at 1 AZN per USD. Purchase orders now
-- take the latest rate on the Valyutalar page (USD without one: 1.7) when the rate is left at 1, shipment lines
-- always take their order's rate, and an order's currency and rate cannot change once it has a shipment line
-- or a live invoice. No existing row is changed.

ALTER TABLE public.vendor_invoice_payments ADD COLUMN IF NOT EXISTS amount_base numeric(18,2);

CREATE OR REPLACE FUNCTION private.purchase_order_fx()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.currency := upper(trim(coalesce(NEW.currency, 'AZN')));
  IF NEW.currency = 'AZN' THEN
    NEW.exchange_rate := 1;
  ELSIF NEW.exchange_rate IS NULL OR NEW.exchange_rate = 1 THEN
    IF TG_OP = 'UPDATE' AND NEW.currency = OLD.currency THEN
      NEW.exchange_rate := OLD.exchange_rate;
    ELSE
      NEW.exchange_rate := private.azn_rate(NEW.tenant_id, NEW.currency,
        coalesce(NEW.order_date, (now() AT TIME ZONE 'Asia/Baku')::date));
    END IF;
  END IF;
  IF TG_OP = 'UPDATE'
     AND (NEW.currency IS DISTINCT FROM OLD.currency OR NEW.exchange_rate IS DISTINCT FROM OLD.exchange_rate)
     AND (EXISTS (SELECT 1 FROM public.procurement_shipment_lines s
                    JOIN public.purchase_order_lines l ON l.id = s.po_line_id WHERE l.po_id = NEW.id)
          OR EXISTS (SELECT 1 FROM public.vendor_invoices v WHERE v.po_id = NEW.id AND v.status::text <> 'cancelled')) THEN
    RAISE EXCEPTION 'purchase_order_currency_locked';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS purchase_order_fx ON public.purchase_orders;
CREATE TRIGGER purchase_order_fx
  BEFORE INSERT OR UPDATE OF currency, exchange_rate ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION private.purchase_order_fx();

CREATE OR REPLACE FUNCTION private.shipment_line_po_rate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  SELECT p.exchange_rate INTO NEW.exchange_rate
    FROM public.purchase_order_lines l JOIN public.purchase_orders p ON p.id = l.po_id
   WHERE l.id = NEW.po_line_id;
  NEW.exchange_rate := coalesce(NEW.exchange_rate, 1);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS shipment_line_po_rate ON public.procurement_shipment_lines;
CREATE TRIGGER shipment_line_po_rate
  BEFORE INSERT OR UPDATE OF po_line_id, exchange_rate ON public.procurement_shipment_lines
  FOR EACH ROW EXECUTE FUNCTION private.shipment_line_po_rate();

CREATE OR REPLACE FUNCTION public.pay_vendor_invoice_atomic(_tenant_id uuid, _request_key text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE req public.operation_requests%rowtype; inv public.vendor_invoices%rowtype;
  account public.cash_accounts%rowtype; po public.purchase_orders%rowtype;
  total_amount numeric; available numeric; cash_id uuid; journal_id uuid; payment_id uuid;
  business_date date := (_payload->>'payment_date')::date; cash_gl uuid; payable_gl uuid; result_payload jsonb;
  payable_azn numeric; cash_azn numeric; cash_fx numeric; fx_diff numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'finance','edit'),false)
    OR NOT coalesce(private.has_module_access(_tenant_id,'procurement','edit'),false) THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key)>160 OR business_date IS NULL THEN RAISE EXCEPTION 'invalid_payment_request'; END IF;
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,_request_key,'pay_vendor_invoice_atomic',md5(_payload::text)) ON CONFLICT(tenant_id,request_key) DO NOTHING;
  SELECT * INTO req FROM public.operation_requests WHERE tenant_id=_tenant_id AND request_key=_request_key FOR UPDATE;
  IF req.operation<>'pay_vendor_invoice_atomic' OR req.request_hash<>md5(_payload::text) THEN RAISE EXCEPTION 'idempotency_key_payload_mismatch'; END IF;
  IF req.status='completed' THEN RETURN req.result; END IF;
  SELECT * INTO inv FROM public.vendor_invoices WHERE id=(_payload->>'invoice_id')::uuid AND tenant_id=_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invoice_not_found'; END IF;
  IF inv.status NOT IN ('matched','approved') THEN RAISE EXCEPTION 'invoice_not_payable'; END IF;
  SELECT * INTO po FROM public.purchase_orders WHERE id=inv.po_id AND tenant_id=_tenant_id FOR UPDATE;
  IF NOT FOUND OR po.vendor_id<>inv.vendor_id OR po.status::text IN ('draft','cancelled') THEN RAISE EXCEPTION 'invalid_purchase_scope'; END IF;
  IF po.currency<>inv.currency THEN RAISE EXCEPTION 'invoice_fx_posting_required'; END IF;
  -- Azerbaijani VAT is never charged on a foreign-currency invoice: import VAT is paid at customs (landed cost).
  IF inv.currency<>'AZN' AND EXISTS(SELECT 1 FROM public.vendor_invoice_lines WHERE invoice_id=inv.id AND tax_rate<>0) THEN
    RAISE EXCEPTION 'foreign_invoice_tax_not_supported'; END IF;
  PERFORM 1 FROM public.purchase_order_lines WHERE po_id=po.id ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.vendor_invoice_lines WHERE invoice_id=inv.id ORDER BY id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM public.vendor_invoice_lines WHERE invoice_id=inv.id)
    OR EXISTS(SELECT 1 FROM public.vendor_invoice_lines l LEFT JOIN public.purchase_order_lines p ON p.id=l.po_line_id
      WHERE l.invoice_id=inv.id AND (p.id IS NULL OR p.po_id<>po.id OR l.tax_rate<0 OR l.tax_rate>100))
    OR EXISTS(SELECT 1 FROM public.evaluate_invoice_match(inv.id,0,0.02) WHERE status<>'matched') THEN RAISE EXCEPTION 'invoice_match_required'; END IF;
  IF EXISTS(SELECT 1 FROM public.purchase_order_lines p WHERE p.po_id=po.id AND
    (SELECT coalesce(sum(l.qty_invoiced),0) FROM public.vendor_invoice_lines l JOIN public.vendor_invoices v ON v.id=l.invoice_id
      WHERE l.po_line_id=p.id AND v.tenant_id=_tenant_id AND v.status<>'cancelled')>
    (SELECT coalesce(sum(l.qty_received-l.qty_rejected),0) FROM public.goods_receipt_lines l WHERE l.po_line_id=p.id)) THEN
    RAISE EXCEPTION 'invoice_quantity_exceeds_receipts';
  END IF;
  IF EXISTS(SELECT 1 FROM public.purchase_order_lines p WHERE p.po_id=po.id AND
    (SELECT coalesce(sum(l.qty_invoiced),0) FROM public.vendor_invoice_lines l JOIN public.vendor_invoices v ON v.id=l.invoice_id
      WHERE l.po_line_id=p.id AND v.tenant_id=_tenant_id AND v.status<>'cancelled')>
    (SELECT coalesce(sum(l.received_qty),0) FROM public.procurement_receipt_lines l
      JOIN public.procurement_receipts r ON r.id=l.receipt_id AND r.tenant_id=_tenant_id
      WHERE l.po_line_id=p.id AND EXISTS(SELECT 1 FROM public.journal_entries j
        WHERE j.tenant_id=_tenant_id AND j.source_type='procurement_receipt' AND j.source_id=r.id AND j.posted))) THEN
    RAISE EXCEPTION 'posted_inventory_receipt_required';
  END IF;
  SELECT round(sum(qty_invoiced*unit_price*(1+tax_rate/100)),2) INTO total_amount FROM public.vendor_invoice_lines WHERE invoice_id=inv.id;
  IF total_amount IS NULL OR total_amount<=0 OR total_amount::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'invalid_invoice_total'; END IF;
  -- 2200 was credited at the order's rate when the goods were received (shipment lines take the PO rate).
  payable_azn:=CASE WHEN inv.currency='AZN' THEN total_amount
    ELSE round((SELECT sum(qty_invoiced*unit_price) FROM public.vendor_invoice_lines WHERE invoice_id=inv.id)*po.exchange_rate,2) END;
  SELECT * INTO account FROM public.cash_accounts WHERE tenant_id=_tenant_id AND id=(_payload->>'account_id')::uuid AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  IF account.currency<>inv.currency THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id,business_date);
  SELECT account.opening_balance+coalesce(sum(CASE WHEN direction='in' THEN amount ELSE -amount END),0)
    INTO available FROM public.cash_transactions WHERE tenant_id=_tenant_id AND account_id=account.id;
  IF total_amount>available THEN RAISE EXCEPTION 'insufficient_funds'; END IF;
  PERFORM public.ensure_inventory_accounts(_tenant_id);
  cash_gl:=coalesce(account.gl_account_id,public.gl_account_by_code(_tenant_id,CASE WHEN account.type::text='cash' THEN '1000' ELSE '1010' END));
  payable_gl:=public.gl_account_by_code(_tenant_id,'2200');
  IF NOT EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE id=cash_gl AND tenant_id=_tenant_id) THEN RAISE EXCEPTION 'invalid_cash_gl_scope'; END IF;
  INSERT INTO public.cash_transactions(tenant_id,account_id,direction,amount,currency,category,reference_type,reference_id,reference,vendor_id,description,occurred_at,created_by)
    VALUES(_tenant_id,account.id,'out',total_amount,inv.currency,'vendor_invoice_payment','vendor_invoice',inv.id,inv.invoice_number,inv.vendor_id,
      'Təchizatçı fakturasının ödənişi',business_date::timestamp AT TIME ZONE 'Asia/Baku',auth.uid()) RETURNING id INTO cash_id;
  -- The cash line leaves the ledger at the payment day's rate (set by the cash trigger, 20261218090000);
  -- the gap to the order's rate is the realised exchange difference.
  SELECT coalesce(fx_rate,1) INTO cash_fx FROM public.cash_transactions WHERE id=cash_id;
  cash_azn:=round(total_amount*cash_fx,2);
  fx_diff:=payable_azn-cash_azn;
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
    VALUES(_tenant_id,business_date,inv.invoice_number,'Təchizatçı borcunun ödənişi','vendor_invoice_payment',cash_id,auth.uid()) RETURNING id INTO journal_id;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
    VALUES(journal_id,payable_gl,payable_azn,0,'Təchizatçıya borc',1),(journal_id,cash_gl,0,cash_azn,'Kassadan ödəniş',2);
  IF fx_diff>0 THEN
    INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
      VALUES(journal_id,private.ledger_account(_tenant_id,'4950'),0,fx_diff,'Məzənnə fərqindən gəlir',3);
  ELSIF fx_diff<0 THEN
    INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
      VALUES(journal_id,private.ledger_account(_tenant_id,'6950'),-fx_diff,0,'Məzənnə fərqindən zərər',3);
  END IF;
  UPDATE public.journal_entries SET posted=true WHERE id=journal_id;
  INSERT INTO public.vendor_invoice_payments(tenant_id,invoice_id,account_id,cash_transaction_id,journal_entry_id,amount,currency,amount_base,created_by)
    VALUES(_tenant_id,inv.id,account.id,cash_id,journal_id,total_amount,inv.currency,payable_azn,auth.uid()) RETURNING id INTO payment_id;
  UPDATE public.vendor_invoices SET status='paid',updated_at=now() WHERE id=inv.id;
  result_payload:=jsonb_build_object('payment_id',payment_id,'invoice_id',inv.id,'cash_transaction_id',cash_id,'journal_entry_id',journal_id,'amount',total_amount,
    'currency',inv.currency,'amount_azn',payable_azn,'fx_difference',fx_diff);
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'procurement','invoice_paid',inv.invoice_number,result_payload);
  UPDATE public.operation_requests SET status='completed',completed_at=now(),result=result_payload WHERE id=req.id;
  RETURN result_payload;
END $function$;

CREATE OR REPLACE FUNCTION public.pay_vendor_invoice_with_tax_atomic(_tenant_id uuid, _request_key text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE req public.operation_requests%rowtype; inv public.vendor_invoices%rowtype;
  posting public.vendor_invoice_tax_postings%rowtype;
  business_date date := (_payload->>'payment_date')::date;
  net_amount numeric; gross_amount numeric; tax_amount numeric;
  tax_gl uuid; payable_gl uuid; journal_id uuid; result_payload jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'finance','edit'),false)
    OR NOT coalesce(private.has_module_access(_tenant_id,'procurement','edit'),false) THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key)>160 OR business_date IS NULL THEN RAISE EXCEPTION 'invalid_payment_request'; END IF;
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,_request_key,'pay_vendor_invoice_atomic',md5(_payload::text)) ON CONFLICT(tenant_id,request_key) DO NOTHING;
  SELECT * INTO req FROM public.operation_requests WHERE tenant_id=_tenant_id AND request_key=_request_key FOR UPDATE;
  IF req.operation<>'pay_vendor_invoice_atomic' OR req.request_hash<>md5(_payload::text) THEN RAISE EXCEPTION 'idempotency_key_payload_mismatch'; END IF;
  IF req.status='completed' THEN RETURN req.result; END IF;
  SELECT * INTO inv FROM public.vendor_invoices WHERE id=(_payload->>'invoice_id')::uuid AND tenant_id=_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invoice_not_found'; END IF;
  IF inv.status NOT IN ('matched','approved') THEN RAISE EXCEPTION 'invoice_not_payable'; END IF;
  IF inv.currency<>'AZN' AND EXISTS(SELECT 1 FROM public.vendor_invoice_lines WHERE invoice_id=inv.id AND tax_rate<>0) THEN
    RAISE EXCEPTION 'foreign_invoice_tax_not_supported'; END IF;
  PERFORM 1 FROM public.purchase_orders WHERE id=inv.po_id AND tenant_id=_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_purchase_scope'; END IF;
  PERFORM 1 FROM public.purchase_order_lines WHERE po_id=inv.po_id ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.vendor_invoice_lines WHERE invoice_id=inv.id ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.cash_accounts WHERE tenant_id=_tenant_id AND id=(_payload->>'account_id')::uuid AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  SELECT round(sum(qty_invoiced*unit_price),2),round(sum(qty_invoiced*unit_price*(1+tax_rate/100)),2)
    INTO net_amount,gross_amount FROM public.vendor_invoice_lines WHERE invoice_id=inv.id;
  tax_amount:=gross_amount-net_amount;
  IF net_amount IS NULL OR net_amount<=0 OR net_amount::text IN ('NaN','Infinity','-Infinity')
    OR gross_amount IS NULL OR gross_amount<=0 OR gross_amount::text IN ('NaN','Infinity','-Infinity')
    OR tax_amount<0 THEN RAISE EXCEPTION 'invalid_invoice_total'; END IF;
  IF tax_amount>0 THEN
    IF _payload->>'tax_treatment' IS DISTINCT FROM 'recoverable' THEN RAISE EXCEPTION 'invoice_tax_policy_required'; END IF;
    tax_gl:=(_payload->>'tax_account_id')::uuid;
    IF NOT EXISTS(SELECT 1 FROM public.chart_of_accounts a WHERE a.id=tax_gl AND a.tenant_id=_tenant_id
      AND a.is_active AND a.type::text='asset' AND a.currency=inv.currency
      AND a.code NOT IN ('1000','1010','1200','2050')
      AND NOT EXISTS(SELECT 1 FROM public.cash_accounts c WHERE c.tenant_id=_tenant_id AND c.gl_account_id=a.id)) THEN
      RAISE EXCEPTION 'invalid_invoice_tax_account';
    END IF;
    PERFORM private.assert_open_accounting_period(_tenant_id,business_date);
    PERFORM public.ensure_inventory_accounts(_tenant_id);
    payable_gl:=public.gl_account_by_code(_tenant_id,'2200');
    SELECT * INTO posting FROM public.vendor_invoice_tax_postings WHERE tenant_id=_tenant_id AND invoice_id=inv.id;
    IF FOUND THEN
      IF posting.net_amount<>net_amount OR posting.tax_amount<>tax_amount OR posting.gross_amount<>gross_amount
        OR posting.tax_account_id<>tax_gl THEN RAISE EXCEPTION 'invoice_tax_posting_mismatch'; END IF;
    ELSE
      INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
        VALUES(_tenant_id,business_date,inv.invoice_number,'Təchizatçı fakturası üzrə əvəzləşdirilən ƏDV','vendor_invoice_tax',inv.id,auth.uid()) RETURNING id INTO journal_id;
      INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
        VALUES(journal_id,tax_gl,tax_amount,0,'Əvəzləşdirilən ƏDV',1),(journal_id,payable_gl,0,tax_amount,'Təchizatçıya ƏDV borcu',2);
      UPDATE public.journal_entries SET posted=true WHERE id=journal_id;
      INSERT INTO public.vendor_invoice_tax_postings(tenant_id,invoice_id,tax_account_id,journal_entry_id,net_amount,tax_amount,gross_amount,currency,tax_treatment,created_by)
        VALUES(_tenant_id,inv.id,tax_gl,journal_id,net_amount,tax_amount,gross_amount,inv.currency,'recoverable',auth.uid());
    END IF;
  END IF;
  -- Any receipt, match, cash or period failure also rolls back the tax posting.
  result_payload:=public.pay_vendor_invoice_atomic(_tenant_id,_request_key,_payload);
  RETURN result_payload;
END $function$;

-- Payables register: payments count at the AZN value they closed in 2200.
CREATE OR REPLACE FUNCTION private.payables_register(_tenant uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT round(
      coalesce((SELECT sum(x.amount) FROM (
                  SELECT round(sum(l.landed_total), 2) AS amount
                    FROM public.procurement_receipts r JOIN public.procurement_receipt_lines l ON l.receipt_id = r.id
                   WHERE r.tenant_id = _tenant
                     AND EXISTS (SELECT 1 FROM public.journal_entries j
                                  WHERE j.tenant_id = _tenant AND j.source_type = 'procurement_receipt'
                                    AND j.source_id = r.id AND j.posted)
                   GROUP BY r.id) x), 0)
    + coalesce((SELECT sum(round(p.tax_amount, 2)) FROM public.vendor_invoice_tax_postings p
                 WHERE p.tenant_id = _tenant), 0)
    - coalesce((SELECT sum(round(coalesce(p.amount_base, p.amount), 2)) FROM public.vendor_invoice_payments p
                 WHERE p.tenant_id = _tenant), 0)
    - coalesce((SELECT sum(round(t.amount, 2)) FROM public.cash_transactions t
                 WHERE t.tenant_id = _tenant AND t.category = 'shipment_cost_payment' AND t.reversal_of IS NULL), 0)
    + coalesce((SELECT sum(round(r.amount, 2)) FROM public.cash_transactions r
                  JOIN public.cash_transactions o ON o.id = r.reversal_of
                 WHERE r.tenant_id = _tenant AND o.category = 'shipment_cost_payment'), 0), 2)
$$;

REVOKE ALL ON FUNCTION private.purchase_order_fx() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.shipment_line_po_rate() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.payables_register(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pay_vendor_invoice_atomic(uuid, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pay_vendor_invoice_with_tax_atomic(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_vendor_invoice_atomic(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pay_vendor_invoice_with_tax_atomic(uuid, text, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
