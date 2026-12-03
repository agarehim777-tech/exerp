-- Posting functions write their journal, cash, stock and audit texts in Azerbaijani instead of English
-- ("Material conversion to finished goods" -> "Materialların hazır məhsula çevrilməsi"). Each function is
-- re-created unchanged apart from those text literals; already-posted entries keep their original wording.

-- private.reverse_invoice_receipt_from_cash: Invoice receipt reversal
CREATE OR REPLACE FUNCTION private.reverse_invoice_receipt_from_cash()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE pay public.invoice_payments%rowtype; reversal_entry_id uuid;
BEGIN
  IF NEW.reversal_of IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO pay FROM public.invoice_payments WHERE tenant_id=NEW.tenant_id AND cash_transaction_id=NEW.reversal_of;
  IF NOT FOUND THEN RETURN NEW; END IF;
  PERFORM 1 FROM public.sales_invoices WHERE id=pay.invoice_id FOR UPDATE;
  SELECT * INTO pay FROM public.invoice_payments WHERE id=pay.id FOR UPDATE;
  IF pay.reversed_at IS NOT NULL THEN RAISE EXCEPTION 'invoice_payment_already_reversed'; END IF;
  PERFORM private.assert_open_accounting_period(pay.tenant_id,(NEW.occurred_at AT TIME ZONE 'Asia/Baku')::date);
  IF pay.journal_entry_id IS NULL THEN RAISE EXCEPTION 'invoice_payment_requires_reconciliation'; END IF;
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
    VALUES(pay.tenant_id,(NEW.occurred_at AT TIME ZONE 'Asia/Baku')::date,pay.reference,'Faktura ödənişinin ləğvi',
      'invoice_payment_reversal',pay.id,auth.uid()) RETURNING id INTO reversal_entry_id;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
    SELECT reversal_entry_id,l.account_id,l.credit,l.debit,'Faktura ödənişinin ləğvi',l.line_no
    FROM public.journal_lines l WHERE l.entry_id=pay.journal_entry_id ORDER BY l.line_no;
  UPDATE public.journal_entries SET posted=true WHERE id=reversal_entry_id;
  UPDATE public.invoice_payments SET reversed_at=now(),reversal_journal_entry_id=reversal_entry_id WHERE id=pay.id;
  RETURN NEW;
END $function$;

-- private.reverse_sales_order_v3_impl: Delivery reversal
CREATE OR REPLACE FUNCTION private.reverse_sales_order_v3_impl(_tenant_id uuid, _order_id uuid, _reason text, _request_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  request_payload jsonb;
  request_hash text;
  request_row public.operation_requests%rowtype;
  result_payload jsonb;
  target public.orders%rowtype;
  invoice_row record;
  journal_id uuid;
  ar_id uuid; revenue_id uuid; vat_id uuid; inventory_id uuid; cogs_id uuid; advance_id uuid;
  delivery_cogs numeric := 0;
  paid_before numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_module_access(_tenant_id, 'sales', 'edit') THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  SELECT * INTO target FROM public.orders WHERE id = _order_id AND tenant_id = _tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sifariş tapılmadı';
  END IF;
  paid_before := least(coalesce(target.paid_amount, 0), target.total);
  IF length(trim(coalesce(_request_key, ''))) < 8 THEN
    RAISE EXCEPTION 'Idempotency açarı tələb olunur';
  END IF;

  request_payload := jsonb_build_object('order_id', _order_id, 'reason', trim(_reason));
  request_hash := md5(request_payload::text);
  INSERT INTO public.operation_requests(tenant_id, request_key, operation, request_hash)
  VALUES (_tenant_id, trim(_request_key), 'reverse_sales_order_v3', request_hash)
  ON CONFLICT (tenant_id, request_key) DO NOTHING;

  SELECT * INTO request_row FROM public.operation_requests
   WHERE tenant_id = _tenant_id AND request_key = trim(_request_key) FOR UPDATE;
  IF request_row.operation <> 'reverse_sales_order_v3' OR request_row.request_hash <> request_hash THEN
    RAISE EXCEPTION 'Idempotency açarı başqa sorğu üçün istifadə olunub';
  END IF;
  IF request_row.status = 'completed' THEN RETURN request_row.result; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id,current_date);

  FOR invoice_row IN
    SELECT id FROM public.sales_invoices
     WHERE tenant_id = _tenant_id AND order_id = _order_id AND status::text <> 'cancelled'
     FOR UPDATE
  LOOP
    IF EXISTS(SELECT 1 FROM public.order_accounting_events WHERE tenant_id=_tenant_id AND order_id=_order_id AND event_type='delivery') THEN
      UPDATE public.sales_invoices SET status='cancelled',updated_at=now() WHERE id=invoice_row.id;
    ELSE
      PERFORM public.cancel_sales_invoice(invoice_row.id);
    END IF;
  END LOOP;

  result_payload := public.reverse_sales_order(_order_id, _reason)
    || jsonb_build_object('request_key', trim(_request_key), 'schema_version', 3);

  IF EXISTS (SELECT 1 FROM public.order_accounting_events WHERE order_id = _order_id AND event_type = 'delivery')
     AND NOT EXISTS (SELECT 1 FROM public.order_accounting_events WHERE order_id = _order_id AND event_type = 'cancellation') THEN
    SELECT coalesce(cogs, 0) INTO delivery_cogs FROM public.order_accounting_events
     WHERE order_id = _order_id AND event_type = 'delivery';
    ar_id := public.gl_account_by_code(_tenant_id, '1200');
    revenue_id := public.gl_account_by_code(_tenant_id, '4000');
    vat_id := public.gl_account_by_code(_tenant_id, '2100');
    inventory_id := public.gl_account_by_code(_tenant_id, '2050');
    cogs_id := public.gl_account_by_code(_tenant_id, '5000');
    advance_id := public.gl_account_by_code(_tenant_id, '2300');
    INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
    VALUES(_tenant_id,current_date,target.order_no||'-L','Satışın ləğvi','sales_order_cancellation',_order_id,auth.uid())
    RETURNING id INTO journal_id;
    FOR invoice_row IN SELECT l.* FROM public.journal_lines l JOIN public.order_accounting_events e
      ON e.journal_entry_id=l.entry_id WHERE e.order_id=_order_id AND e.event_type='delivery' ORDER BY l.line_no LOOP
      INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
        VALUES(journal_id,invoice_row.account_id,invoice_row.credit,invoice_row.debit,'Təhvilin ləğvi',invoice_row.line_no);
    END LOOP;
    UPDATE public.journal_entries SET posted = true WHERE id = journal_id;
    INSERT INTO public.order_accounting_events(tenant_id,order_id,event_type,journal_entry_id,amount,cogs,created_by)
    VALUES(_tenant_id,_order_id,'cancellation',journal_id,target.total,delivery_cogs,auth.uid());
    result_payload := result_payload || jsonb_build_object('accounting_reversal', journal_id);
  END IF;
  UPDATE public.operation_requests SET status = 'completed', result = result_payload, completed_at = now()
   WHERE id = request_row.id;
  RETURN result_payload;
END;
$function$;

-- public.accept_expense: Server ledger expense acceptance
CREATE OR REPLACE FUNCTION public.accept_expense(_tenant_id uuid, _expense_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  expense public.expenses%rowtype;
  account public.cash_accounts%rowtype;
  posting public.cash_transactions%rowtype;
  posting_count integer;
  available numeric;
  posted boolean := false;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'finance','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO expense FROM public.expenses
    WHERE tenant_id = _tenant_id AND id = _expense_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'expense_not_found'; END IF;
  IF expense.status NOT IN ('approved','pending','draft','paid') THEN RAISE EXCEPTION 'expense_not_acceptable'; END IF;
  SELECT count(*) INTO posting_count FROM public.cash_transactions
    WHERE tenant_id = _tenant_id AND direction::text = 'out' AND reversal_of IS NULL
      AND (reference = 'EXPENSE:' || _expense_id::text OR (reference_type = 'expense' AND reference_id = _expense_id));
  IF posting_count > 1 THEN RAISE EXCEPTION 'expense_duplicate_postings_require_reconciliation'; END IF;
  SELECT * INTO posting FROM public.cash_transactions
    WHERE tenant_id = _tenant_id AND direction::text = 'out' AND reversal_of IS NULL
      AND (reference = 'EXPENSE:' || _expense_id::text OR (reference_type = 'expense' AND reference_id = _expense_id)) FOR UPDATE;
  IF FOUND THEN
    IF posting.amount <> expense.amount OR posting.currency <> expense.currency THEN RAISE EXCEPTION 'expense_posting_mismatch'; END IF;
    IF EXISTS (SELECT 1 FROM public.cash_transactions WHERE tenant_id = _tenant_id AND reversal_of = posting.id) THEN
      RAISE EXCEPTION 'expense_posting_already_reversed';
    END IF;
  ELSE
    IF expense.status = 'paid' THEN RAISE EXCEPTION 'paid_expense_missing_posting'; END IF;
    IF expense.amount IS NULL OR expense.amount <= 0 OR expense.amount::text IN ('NaN','Infinity','-Infinity')
      OR expense.amount <> round(expense.amount,2) THEN RAISE EXCEPTION 'invalid_amount'; END IF;
    SELECT * INTO account FROM public.cash_accounts
      WHERE tenant_id = _tenant_id AND id = coalesce(expense.account_id,expense.cash_account_id) AND is_active FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
    IF account.currency <> expense.currency THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
    PERFORM private.assert_open_accounting_period(_tenant_id,coalesce(expense.expense_date,current_date));
    SELECT coalesce(account.opening_balance,0) + coalesce(sum(CASE WHEN direction::text = 'in' THEN amount ELSE -amount END),0)
      INTO available FROM public.cash_transactions WHERE tenant_id = _tenant_id AND account_id = account.id;
    IF expense.amount > available THEN RAISE EXCEPTION 'insufficient_funds'; END IF;
    INSERT INTO public.cash_transactions(tenant_id,account_id,transaction_no,direction,amount,currency,category,
      reference,reference_type,reference_id,description,occurred_at,created_by)
    VALUES(_tenant_id,account.id,'XRC-' || gen_random_uuid()::text,'out',expense.amount,expense.currency,'expense',
      'EXPENSE:' || _expense_id::text,'expense',_expense_id,expense.description,
      coalesce(expense.expense_date,current_date)::timestamp AT TIME ZONE 'Asia/Baku',auth.uid()) RETURNING * INTO posting;
    posted := true;
  END IF;
  IF expense.status <> 'paid' THEN
    UPDATE public.expenses SET status = 'paid',account_id = posting.account_id,
      cash_account_id = posting.account_id,cash_transaction_id = posting.id,updated_at = now()
      WHERE tenant_id = _tenant_id AND id = _expense_id;
    INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'finance','expense_accepted','Xərc təsdiqləndi',
      jsonb_build_object('expense_id',_expense_id,'transaction_id',posting.id,'posted',posted));
  END IF;
  RETURN jsonb_build_object('posted',posted,'expense_id',_expense_id,'transaction_id',posting.id,'status','paid');
END;
$function$;

-- public.cancel_expense: Server ledger expense cancellation
CREATE OR REPLACE FUNCTION public.cancel_expense(_tenant_id uuid, _expense_id uuid, _reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  expense public.expenses%rowtype;
  posting public.cash_transactions%rowtype;
  reversal_id uuid;
  posting_count integer;
  reversed boolean := false;
  balance numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'finance','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO expense FROM public.expenses WHERE tenant_id = _tenant_id AND id = _expense_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'expense_not_found'; END IF;
  SELECT count(*) INTO posting_count FROM public.cash_transactions
    WHERE tenant_id = _tenant_id AND direction::text = 'out' AND reversal_of IS NULL
      AND (reference = 'EXPENSE:' || _expense_id::text OR (reference_type = 'expense' AND reference_id = _expense_id));
  IF posting_count > 1 THEN RAISE EXCEPTION 'expense_duplicate_postings_require_reconciliation'; END IF;
  SELECT * INTO posting FROM public.cash_transactions
    WHERE tenant_id = _tenant_id AND direction::text = 'out' AND reversal_of IS NULL
      AND (reference = 'EXPENSE:' || _expense_id::text OR (reference_type = 'expense' AND reference_id = _expense_id)) FOR UPDATE;
  IF FOUND THEN
    PERFORM id FROM public.cash_accounts WHERE tenant_id = _tenant_id AND id = posting.account_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
    SELECT id INTO reversal_id FROM public.cash_transactions WHERE tenant_id = _tenant_id AND reversal_of = posting.id;
    IF reversal_id IS NULL THEN
      PERFORM private.assert_open_accounting_period(_tenant_id,current_date);
      INSERT INTO public.cash_transactions(tenant_id,account_id,transaction_no,direction,amount,currency,category,
        reference,reference_type,reference_id,reversal_of,description,occurred_at,created_by)
      VALUES(_tenant_id,posting.account_id,'REFUND-' || gen_random_uuid()::text,'in',posting.amount,posting.currency,'expense_reversal',
        'EXPENSE-REVERSAL:' || _expense_id::text,'expense',_expense_id,posting.id,_reason,now(),auth.uid()) RETURNING id INTO reversal_id;
      reversed := true;
    END IF;
  END IF;
  IF expense.status <> 'cancelled' OR reversed THEN
    UPDATE public.expenses SET status = 'cancelled',updated_at = now()
      WHERE tenant_id = _tenant_id AND id = _expense_id;
    INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'finance','expense_cancelled','Xərc ləğv edildi',
      jsonb_build_object('expense_id',_expense_id,'reversal_id',reversal_id));
  END IF;
  SELECT coalesce(a.opening_balance,0) + coalesce(sum(CASE WHEN t.direction::text = 'in' THEN t.amount ELSE -t.amount END),0)
    INTO balance FROM public.cash_accounts a LEFT JOIN public.cash_transactions t ON t.tenant_id = a.tenant_id AND t.account_id = a.id
    WHERE a.tenant_id = _tenant_id AND a.id = coalesce(posting.account_id,expense.account_id,expense.cash_account_id)
    GROUP BY a.id,a.opening_balance;
  RETURN jsonb_build_object('reversed',reversed,'balance',balance,'expense_id',_expense_id,'reversal_id',reversal_id,'status','cancelled');
END;
$function$;

-- public.cancel_sales_invoice: Invoice cancelled, Invoice reversal
CREATE OR REPLACE FUNCTION public.cancel_sales_invoice(_invoice_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE inv public.sales_invoices%rowtype; line record; pay record; journal_id uuid; linked_status text;
BEGIN
  SELECT o.status::text INTO linked_status FROM public.orders o JOIN public.sales_invoices i ON i.order_id=o.id
    WHERE i.id=_invoice_id FOR UPDATE OF o;
  SELECT * INTO inv FROM public.sales_invoices WHERE id=_invoice_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT (
    private.has_module_access(inv.tenant_id,'invoices','edit') OR
    (linked_status IS NOT NULL AND private.has_module_access(inv.tenant_id,'sales','edit'))
  ) THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF inv.status::text='cancelled' THEN RETURN; END IF;
  PERFORM private.assert_open_accounting_period(inv.tenant_id,(now() AT TIME ZONE 'Asia/Baku')::date);
  FOR pay IN SELECT * FROM public.invoice_payments WHERE tenant_id=inv.tenant_id AND invoice_id=inv.id AND reversed_at IS NULL ORDER BY id LOOP
    IF pay.cash_transaction_id IS NULL OR pay.journal_entry_id IS NULL THEN
      RAISE EXCEPTION 'invoice_payment_requires_reconciliation';
    END IF;
    -- The reversal trigger closes the receipt's GL and paid_amount in this transaction.
    INSERT INTO public.cash_transactions(tenant_id,account_id,direction,amount,currency,category,reference,
      customer_id,description,occurred_at,created_by,reversal_of)
      VALUES(inv.tenant_id,pay.account_id,'out',pay.amount,pay.currency,'transaction_reversal',inv.invoice_no,
        inv.customer_id,'Faktura ləğv edildi',now(),auth.uid(),pay.cash_transaction_id);
  END LOOP;
  IF inv.order_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.order_accounting_events
    WHERE tenant_id=inv.tenant_id AND order_id=inv.order_id AND event_type='delivery') THEN
    IF linked_status<>'cancelled' THEN RAISE EXCEPTION 'cancel_linked_order_first'; END IF;
  ELSIF inv.posted AND inv.journal_entry_id IS NOT NULL THEN
    INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
      VALUES(inv.tenant_id,(now() AT TIME ZONE 'Asia/Baku')::date,inv.invoice_no||'-L','Faktura ləğvi',
        'sales_invoice_cancellation',inv.id,auth.uid()) RETURNING id INTO journal_id;
    FOR line IN SELECT * FROM public.journal_lines WHERE entry_id=inv.journal_entry_id ORDER BY line_no LOOP
      INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
        VALUES(journal_id,line.account_id,line.credit,line.debit,'Faktura ləğvi',line.line_no);
    END LOOP;
    UPDATE public.journal_entries SET posted=true WHERE id=journal_id;
  END IF;
  UPDATE public.sales_invoices SET status='cancelled',updated_at=now() WHERE id=inv.id;
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,inv.tenant_id,auth.uid(),'invoices','invoice_cancelled',inv.invoice_no,jsonb_build_object('invoice_id',inv.id));
END $function$;

-- public.create_cash_expense_atomic: Atomic cash expense
CREATE OR REPLACE FUNCTION public.create_cash_expense_atomic(_tenant_id uuid, _request_key text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  request public.operation_requests%rowtype;
  account public.cash_accounts%rowtype;
  expense_id uuid := gen_random_uuid();
  cash_id uuid := gen_random_uuid();
  amount numeric := (_payload->>'amount')::numeric;
  vat numeric := coalesce(nullif(_payload->>'vat_amount', '')::numeric, 0);
  expense_date date := coalesce(nullif(_payload->>'expense_date', '')::date, current_date);
  available numeric;
  digest text := md5(_payload::text);
  result_payload jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_module_access(_tenant_id, 'finance', 'edit') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF nullif(trim(_request_key), '') IS NULL OR length(_request_key) > 160 THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  IF amount IS NULL OR amount <= 0 OR amount::text IN ('NaN','Infinity','-Infinity') OR amount <> round(amount, 2)
    OR vat < 0 OR vat::text IN ('NaN','Infinity','-Infinity') OR vat <> round(vat, 2) THEN RAISE EXCEPTION 'invalid_amount'; END IF;
  INSERT INTO public.operation_requests(tenant_id, request_key, operation, request_hash)
    VALUES (_tenant_id, _request_key, 'create_cash_expense_atomic', digest)
    ON CONFLICT (tenant_id, request_key) DO NOTHING;
  SELECT * INTO request FROM public.operation_requests WHERE tenant_id = _tenant_id AND request_key = _request_key FOR UPDATE;
  IF request.operation <> 'create_cash_expense_atomic' OR request.request_hash <> digest THEN RAISE EXCEPTION 'idempotency_key_payload_mismatch'; END IF;
  IF request.status = 'completed' THEN RETURN request.result; END IF;
  SELECT * INTO account FROM public.cash_accounts
    WHERE id = (_payload->>'account_id')::uuid AND tenant_id = _tenant_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  IF coalesce(nullif(_payload->>'currency', ''), account.currency) <> account.currency THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id, expense_date);
  SELECT coalesce(account.opening_balance, 0) + coalesce(sum(CASE WHEN direction::text = 'in' THEN t.amount ELSE -t.amount END), 0)
    INTO available FROM public.cash_transactions t WHERE t.tenant_id = _tenant_id AND t.account_id = account.id;
  IF amount > available THEN RAISE EXCEPTION 'insufficient_funds'; END IF;
  INSERT INTO public.expenses(id, tenant_id, expense_no, account_id, amount, vat_amount, currency, category, description, expense_date, status, created_by)
  VALUES (expense_id, _tenant_id, 'EXP-' || expense_id::text, account.id, amount, vat, account.currency,
    coalesce(nullif(_payload->>'category', ''), 'other'), _payload->>'description', expense_date, 'pending', auth.uid());
  INSERT INTO public.cash_transactions(id, tenant_id, transaction_no, account_id, direction, amount, currency, category, reference, description, occurred_at, created_by)
  VALUES (cash_id, _tenant_id, 'XRC-' || cash_id::text, account.id, 'out', amount, account.currency, 'expense',
    'EXPENSE:' || expense_id::text, _payload->>'description', expense_date::timestamp AT TIME ZONE 'Asia/Baku', auth.uid());
  result_payload := jsonb_build_object('expense_id', expense_id, 'transaction_id', cash_id);
  INSERT INTO public.audit_events(id, tenant_id, actor_id, module, action, detail, payload)
    VALUES (gen_random_uuid()::text, _tenant_id, auth.uid(), 'finance', 'expense_created', 'Kassa xərci yaradıldı', result_payload);
  UPDATE public.operation_requests SET status = 'completed', result = result_payload, completed_at = now()
    WHERE id = request.id;
  RETURN result_payload;
END;
$function$;

-- public.create_sales_order_complete: Order creation
CREATE OR REPLACE FUNCTION public.create_sales_order_complete(_tenant_id uuid, _request_key text, _order_no text, _customer_id uuid, _order_date date, _currency text, _notes text, _items jsonb, _credit jsonb DEFAULT NULL::jsonb, _bonus_allocations jsonb DEFAULT '[]'::jsonb, _initial_payment numeric DEFAULT 0, _account_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  request public.operation_requests%rowtype;
  payload_hash text;
  result_payload jsonb;
  created_order_id uuid;
  created_credit_id uuid;
  payment_id uuid;
  resolved_account_id uuid;
  credit_payload jsonb := _credit;
  paid_initial numeric := round(coalesce(_initial_payment,0),2);
  target_initial numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_module_access(_tenant_id,'sales','edit') THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key)>160 THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  IF coalesce(_initial_payment,0)<0 OR _initial_payment::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'invalid_initial_payment'; END IF;
  IF jsonb_typeof(coalesce(_bonus_allocations,'[]'::jsonb))<>'array' THEN RAISE EXCEPTION 'invalid_bonus_allocations'; END IF;
  payload_hash := md5(jsonb_build_object('order_no',_order_no,'customer_id',_customer_id,
    'order_date',_order_date,'currency',_currency,'notes',_notes,'items',_items,'credit',_credit,
    'bonus_allocations',_bonus_allocations,'initial_payment',_initial_payment,'account_id',_account_id)::text);
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,trim(_request_key),'create_sales_order_complete',payload_hash)
    ON CONFLICT(tenant_id,request_key) DO NOTHING;
  SELECT * INTO request FROM public.operation_requests
    WHERE tenant_id=_tenant_id AND request_key=trim(_request_key) FOR UPDATE;
  IF request.operation<>'create_sales_order_complete' OR request.request_hash<>payload_hash THEN
    RAISE EXCEPTION 'idempotency_key_payload_mismatch';
  END IF;
  IF request.status='completed' THEN RETURN request.result; END IF;

  IF credit_payload IS NOT NULL THEN
    IF jsonb_typeof(credit_payload)<>'object' THEN RAISE EXCEPTION 'invalid_credit_payload'; END IF;
    IF round(coalesce((credit_payload->>'initial_payment')::numeric,paid_initial),2) IS DISTINCT FROM paid_initial THEN
      RAISE EXCEPTION 'credit_initial_payment_mismatch';
    END IF;
    target_initial := round(coalesce((credit_payload->>'required_initial')::numeric,paid_initial),2);
    IF target_initial<paid_initial OR target_initial::text IN ('NaN','Infinity','-Infinity') THEN
      RAISE EXCEPTION 'invalid_initial_payment_target';
    END IF;
    -- Create an unpaid draft; the explicit-account payment command owns collection.
    credit_payload := credit_payload || jsonb_build_object('initial_payment',0,'required_initial',target_initial);
  END IF;
  IF paid_initial>0 THEN
    SELECT id INTO resolved_account_id FROM public.cash_accounts
      WHERE id=_account_id AND tenant_id=_tenant_id AND is_active;
    IF _account_id IS NOT NULL AND resolved_account_id IS NULL THEN RAISE EXCEPTION 'cash_account_not_found'; END IF;
    IF resolved_account_id IS NULL THEN resolved_account_id:=private.ensure_main_cash_account(_tenant_id,_currency); END IF;
  END IF;
  result_payload:=public.create_sales_order_atomic(_tenant_id,'sales-core:'||md5(trim(_request_key)),
    _order_no,_customer_id,_order_date,_currency,_notes,coalesce(_items,'[]'::jsonb),credit_payload);
  created_order_id:=(result_payload->>'order_id')::uuid;
  created_credit_id:=(result_payload->>'credit_id')::uuid;
  IF credit_payload IS NOT NULL AND created_credit_id IS NULL THEN RAISE EXCEPTION 'credit_creation_failed'; END IF;
  IF jsonb_array_length(coalesce(_bonus_allocations,'[]'::jsonb))>0 THEN
    PERFORM public.set_order_bonus_assignments(created_order_id,coalesce(_order_date,current_date),_bonus_allocations,'Sifarişin yaradılması');
  END IF;
  IF paid_initial>0 THEN
    IF created_credit_id IS NOT NULL THEN
      PERFORM public.post_credit_initial_payment(_tenant_id,created_credit_id,paid_initial,resolved_account_id,'Sifarişin yaradılması');
      SELECT id INTO payment_id FROM public.cash_transactions
        WHERE tenant_id=_tenant_id AND account_id=resolved_account_id
          AND reference_id=created_order_id AND direction='in'
        ORDER BY created_at DESC,id DESC LIMIT 1;
    ELSE
      payment_id:=public.register_order_payment(created_order_id,paid_initial,resolved_account_id);
    END IF;
  END IF;
  result_payload:=result_payload||jsonb_build_object('request_key',trim(_request_key),'initial_payment_id',payment_id,'schema_version',3);
  UPDATE public.operation_requests SET status='completed',result=result_payload,completed_at=now() WHERE id=request.id;
  RETURN result_payload;
END;
$function$;

-- public.edit_cash_expense_atomic: Atomic pending expense edit
CREATE OR REPLACE FUNCTION public.edit_cash_expense_atomic(_tenant_id uuid, _request_key text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  request public.operation_requests%rowtype;
  expense public.expenses%rowtype;
  posting public.cash_transactions%rowtype;
  account public.cash_accounts%rowtype;
  new_amount numeric := (_payload->>'amount')::numeric;
  vat numeric := coalesce((_payload->>'vat_amount')::numeric,0);
  business_date date := (_payload->>'expense_date')::date;
  available numeric;
  posting_count integer;
  result_payload jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'finance','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key) > 160 THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  IF new_amount IS NULL OR new_amount <= 0 OR new_amount::text IN ('NaN','Infinity','-Infinity') OR new_amount <> round(new_amount,2)
    OR vat < 0 OR vat > new_amount OR vat::text IN ('NaN','Infinity','-Infinity') OR vat <> round(vat,2)
    OR business_date IS NULL THEN RAISE EXCEPTION 'invalid_amount'; END IF;
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,_request_key,'edit_cash_expense_atomic',md5(_payload::text)) ON CONFLICT (tenant_id,request_key) DO NOTHING;
  SELECT * INTO request FROM public.operation_requests WHERE tenant_id = _tenant_id AND request_key = _request_key FOR UPDATE;
  IF request.operation <> 'edit_cash_expense_atomic' OR request.request_hash <> md5(_payload::text) THEN
    RAISE EXCEPTION 'idempotency_key_payload_mismatch';
  END IF;
  IF request.status = 'completed' THEN RETURN request.result; END IF;
  SELECT * INTO expense FROM public.expenses WHERE tenant_id = _tenant_id AND id = (_payload->>'expense_id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'expense_not_found'; END IF;
  IF expense.status NOT IN ('pending','draft') THEN RAISE EXCEPTION 'expense_not_editable'; END IF;
  IF _payload->'expected' IS DISTINCT FROM jsonb_build_object('amount',expense.amount,'vat_amount',coalesce(expense.vat_amount,0),
    'account_id',expense.account_id,'category',expense.category,'description',coalesce(expense.description,''),'expense_date',expense.expense_date) THEN
    RAISE EXCEPTION 'expense_changed_refresh_required';
  END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id,expense.expense_date);
  PERFORM private.assert_open_accounting_period(_tenant_id,business_date);
  SELECT count(*) INTO posting_count FROM public.cash_transactions
    WHERE tenant_id = _tenant_id AND direction::text = 'out' AND reversal_of IS NULL
      AND (reference = 'EXPENSE:' || expense.id::text OR (reference_type = 'expense' AND reference_id = expense.id));
  IF posting_count <> 1 THEN RAISE EXCEPTION 'expense_posting_requires_reconciliation'; END IF;
  SELECT * INTO posting FROM public.cash_transactions
    WHERE tenant_id = _tenant_id AND direction::text = 'out' AND reversal_of IS NULL
      AND (reference = 'EXPENSE:' || expense.id::text OR (reference_type = 'expense' AND reference_id = expense.id)) FOR UPDATE;
  IF posting.amount <> expense.amount OR posting.currency <> expense.currency OR posting.account_id IS DISTINCT FROM expense.account_id
    OR EXISTS(SELECT 1 FROM public.cash_transactions WHERE tenant_id = _tenant_id AND reversal_of = posting.id) THEN
    RAISE EXCEPTION 'expense_posting_requires_reconciliation';
  END IF;
  PERFORM id FROM public.cash_accounts WHERE tenant_id = _tenant_id
    AND id IN (posting.account_id,(_payload->>'account_id')::uuid) ORDER BY id FOR UPDATE;
  SELECT * INTO account FROM public.cash_accounts WHERE tenant_id = _tenant_id AND id = (_payload->>'account_id')::uuid AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  IF account.currency <> expense.currency OR coalesce(nullif(_payload->>'currency',''),account.currency) <> account.currency THEN
    RAISE EXCEPTION 'currency_mismatch';
  END IF;
  SELECT coalesce(account.opening_balance,0) + coalesce(sum(CASE WHEN direction::text = 'in' THEN t.amount ELSE -t.amount END),0)
    INTO available FROM public.cash_transactions t WHERE t.tenant_id = _tenant_id AND t.account_id = account.id AND t.id <> posting.id;
  IF new_amount > available THEN RAISE EXCEPTION 'insufficient_funds'; END IF;
  UPDATE public.cash_transactions SET account_id = account.id,amount = new_amount,
    description = _payload->>'description',occurred_at = business_date::timestamp AT TIME ZONE 'Asia/Baku'
    WHERE tenant_id = _tenant_id AND id = posting.id;
  UPDATE public.expenses SET account_id = account.id,cash_account_id = account.id,cash_transaction_id = posting.id,
    amount = new_amount,vat_amount = vat,category = coalesce(nullif(_payload->>'category',''),'other'),
    description = _payload->>'description',expense_date = business_date,updated_at = now()
    WHERE tenant_id = _tenant_id AND id = expense.id;
  result_payload := jsonb_build_object('expense_id',expense.id,'transaction_id',posting.id,'amount',new_amount);
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'finance','expense_edited','Gözləyən xərc dəyişdirildi',
      jsonb_build_object('before',to_jsonb(expense),'after',_payload,'result',result_payload));
  UPDATE public.operation_requests SET status = 'completed',result = result_payload,completed_at = now() WHERE id = request.id;
  RETURN result_payload;
END;
$function$;

-- public.finish_webhook_audit: Signed HTTP webhook audit
CREATE OR REPLACE FUNCTION public.finish_webhook_audit(_dispatch_id uuid, _attempt_id uuid, _code integer, _latency integer, _error text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE item public.webhook_dispatches%rowtype; success boolean;
BEGIN
  SELECT * INTO item FROM public.webhook_dispatches WHERE id=_dispatch_id AND attempt_id=_attempt_id AND status='processing' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'dispatch_lease_mismatch'; END IF;
  success:=_code BETWEEN 200 AND 299 AND EXISTS(SELECT 1 FROM public.webhook_receipts WHERE dispatch_id=item.id);
  UPDATE public.webhook_dispatches SET status=CASE WHEN success THEN 'delivered' ELSE 'failed' END,response_code=_code,
    latency_ms=greatest(_latency,0),error_code=CASE WHEN success THEN NULL ELSE coalesce(_error,'receipt_missing') END,completed_at=now(),lease_until=NULL WHERE id=item.id;
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,item.tenant_id,item.created_by,'api','http_dispatch_finished','İmzalı HTTP webhook göndərişi',jsonb_build_object('dispatch_id',item.id,'delivered',success,'response_code',_code));
  RETURN jsonb_build_object('dispatch_id',item.id,'delivered',success,'response_code',_code,'latency_ms',greatest(_latency,0));
END $function$;

-- public.import_warehouse_stock_atomic: CSV stock import, CSV stock import completed
CREATE OR REPLACE FUNCTION public.import_warehouse_stock_atomic(_tenant_id uuid, _request_key text, _rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE req public.operation_requests%rowtype; item jsonb; product public.products%rowtype;
  warehouse_id uuid; quantity numeric; cost numeric; sale_price_value numeric; minimum numeric;
  item_sku text; product_name text; movement_id uuid; results jsonb := '[]'; result_payload jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'warehouse','edit'),false)
    THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key)>160 OR jsonb_typeof(_rows) IS DISTINCT FROM 'array'
    OR jsonb_array_length(_rows)<1 OR jsonb_array_length(_rows)>500 THEN RAISE EXCEPTION 'invalid_import_request'; END IF;
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,_request_key,'import_warehouse_stock_atomic',md5(_rows::text)) ON CONFLICT(tenant_id,request_key) DO NOTHING;
  SELECT * INTO req FROM public.operation_requests WHERE tenant_id=_tenant_id AND request_key=_request_key FOR UPDATE;
  IF req.operation<>'import_warehouse_stock_atomic' OR req.request_hash<>md5(_rows::text)
    THEN RAISE EXCEPTION 'idempotency_key_payload_mismatch'; END IF;
  IF req.status='completed' THEN RETURN req.result; END IF;
  -- Serialize catalog creation and acquire inventory locks in a stable order.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('warehouse-import:'||_tenant_id::text,0));
  PERFORM private.assert_open_accounting_period(_tenant_id,current_date);
  FOR item IN SELECT value FROM jsonb_array_elements(_rows) WITH ORDINALITY rows(value,position)
    ORDER BY value->>'warehouseId',value->>'sku',position LOOP
    warehouse_id := (item->>'warehouseId')::uuid;
    quantity := (item->>'qty')::numeric; cost := (item->>'costPrice')::numeric;
    sale_price_value := (item->>'salePrice')::numeric; minimum := (item->>'reorderLevel')::numeric;
    item_sku := nullif(upper(trim(item->>'sku')),''); product_name := nullif(trim(item->>'product'),'');
    IF product_name IS NULL OR length(product_name)>300 OR length(item_sku)>120 OR quantity IS NULL OR quantity<=0
      OR quantity::text IN ('NaN','Infinity','-Infinity')
      OR cost<0 OR cost::text IN ('NaN','Infinity','-Infinity')
      OR sale_price_value<0 OR sale_price_value::text IN ('NaN','Infinity','-Infinity')
      OR minimum<0 OR minimum::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'invalid_import_row'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.warehouses WHERE id=warehouse_id AND tenant_id=_tenant_id AND is_active)
      THEN RAISE EXCEPTION 'invalid_stock_scope'; END IF;
    SELECT * INTO product FROM public.products WHERE tenant_id=_tenant_id
      AND CASE WHEN item_sku IS NOT NULL THEN products.sku=item_sku ELSE name=product_name END ORDER BY id LIMIT 1 FOR UPDATE;
    IF FOUND THEN
      IF product.currency<>'AZN' OR NOT product.is_active THEN RAISE EXCEPTION 'invalid_import_product'; END IF;
      UPDATE public.products SET price=coalesce(sale_price_value,products.price),
        cost_price=coalesce(cost,products.cost_price),minimum_stock=coalesce(minimum,products.minimum_stock),
        serial_tracked=coalesce((item->>'serialTracked')::boolean,products.serial_tracked),
        description=coalesce(nullif(item->>'category',''),products.description),unit=coalesce(nullif(item->>'unit',''),products.unit),updated_at=now()
        WHERE id=product.id AND tenant_id=_tenant_id RETURNING * INTO product;
    ELSE
      INSERT INTO public.products(tenant_id,sku,name,description,unit,price,cost_price,minimum_stock,serial_tracked,currency,created_by)
        VALUES(_tenant_id,coalesce(item_sku,'IMP-'||gen_random_uuid()::text),product_name,nullif(item->>'category',''),
          coalesce(nullif(item->>'unit',''),'pcs'),coalesce(sale_price_value,0),coalesce(cost,0),coalesce(minimum,0),
          coalesce((item->>'serialTracked')::boolean,false),'AZN',auth.uid()) RETURNING * INTO product;
    END IF;
    movement_id := public.receive_stock(_tenant_id,warehouse_id,product.id,quantity,coalesce(cost,product.cost_price),
      'csv_import',req.id,'CSV-dən qalıq idxalı');
    results := results||jsonb_build_array(jsonb_build_object('product_id',product.id,'warehouse_id',warehouse_id,
      'movement_id',movement_id,'quantity',quantity));
  END LOOP;
  result_payload := jsonb_build_object('request_id',req.id,'rows',results,'row_count',jsonb_array_length(results));
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'warehouse','csv_import','CSV-dən qalıq idxalı tamamlandı',result_payload);
  UPDATE public.operation_requests SET status='completed',result=result_payload,completed_at=now() WHERE id=req.id;
  RETURN result_payload;
END $function$;

-- public.pay_vendor_invoice_atomic: Vendor invoice payment, Vendor payable settlement, Vendor payable, Cash payment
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
  IF inv.currency<>'AZN' OR po.currency<>inv.currency THEN RAISE EXCEPTION 'invoice_fx_posting_required'; END IF;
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
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
    VALUES(_tenant_id,business_date,inv.invoice_number,'Təchizatçı borcunun ödənişi','vendor_invoice_payment',cash_id,auth.uid()) RETURNING id INTO journal_id;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
    VALUES(journal_id,payable_gl,total_amount,0,'Təchizatçıya borc',1),(journal_id,cash_gl,0,total_amount,'Kassadan ödəniş',2);
  UPDATE public.journal_entries SET posted=true WHERE id=journal_id;
  INSERT INTO public.vendor_invoice_payments(tenant_id,invoice_id,account_id,cash_transaction_id,journal_entry_id,amount,currency,created_by)
    VALUES(_tenant_id,inv.id,account.id,cash_id,journal_id,total_amount,inv.currency,auth.uid()) RETURNING id INTO payment_id;
  UPDATE public.vendor_invoices SET status='paid',updated_at=now() WHERE id=inv.id;
  result_payload:=jsonb_build_object('payment_id',payment_id,'invoice_id',inv.id,'cash_transaction_id',cash_id,'journal_entry_id',journal_id,'amount',total_amount);
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'procurement','invoice_paid',inv.invoice_number,result_payload);
  UPDATE public.operation_requests SET status='completed',completed_at=now(),result=result_payload WHERE id=req.id;
  RETURN result_payload;
END $function$;

-- public.pay_vendor_invoice_with_tax_atomic: Recoverable vendor invoice tax, Recoverable input tax, Vendor tax payable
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
  IF inv.currency<>'AZN' THEN RAISE EXCEPTION 'invoice_fx_posting_required'; END IF;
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

-- public.post_invoice_to_gl: Sales invoice, Accounts receivable, Revenue, VAT
CREATE OR REPLACE FUNCTION public.post_invoice_to_gl(_invoice_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE inv public.sales_invoices%rowtype; linked_order uuid; source_order public.orders%rowtype;
  entry_id uuid; ar uuid; revenue uuid; vat_account uuid;
BEGIN
  SELECT order_id INTO linked_order FROM public.sales_invoices WHERE id=_invoice_id;
  -- Order first matches cancellation and delivery lock order.
  IF linked_order IS NOT NULL THEN SELECT * INTO source_order FROM public.orders WHERE id=linked_order FOR UPDATE; END IF;
  SELECT * INTO inv FROM public.sales_invoices WHERE id=_invoice_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT private.has_module_access(inv.tenant_id,'invoices','edit') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF inv.status::text='cancelled' THEN RAISE EXCEPTION 'cancelled_invoice_is_terminal'; END IF;
  IF inv.posted THEN
    IF NOT EXISTS(SELECT 1 FROM public.journal_entries WHERE id=inv.journal_entry_id AND tenant_id=inv.tenant_id AND posted) THEN
      RAISE EXCEPTION 'invoice_journal_requires_reconciliation';
    END IF;
    RETURN inv.journal_entry_id;
  END IF;
  IF inv.currency<>'AZN' THEN RAISE EXCEPTION 'invoice_currency_not_supported'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.sales_invoice_lines WHERE invoice_id=inv.id AND tenant_id=inv.tenant_id)
    OR inv.total<>(SELECT coalesce(sum(line_total),0) FROM public.sales_invoice_lines WHERE invoice_id=inv.id AND tenant_id=inv.tenant_id)
    OR inv.vat_total<>(SELECT coalesce(sum(round(round(qty*unit_price*(1-discount_pct/100),2)*vat_rate/100,2)),0)
      FROM public.sales_invoice_lines WHERE invoice_id=inv.id AND tenant_id=inv.tenant_id) THEN
    RAISE EXCEPTION 'invoice_lines_require_reconciliation';
  END IF;
  IF inv.order_id IS NOT NULL THEN
    IF source_order.tenant_id IS DISTINCT FROM inv.tenant_id OR source_order.status::text='cancelled' THEN
      RAISE EXCEPTION 'invoice_order_mismatch';
    END IF;
    IF round(source_order.total,2)<>inv.total OR round(source_order.vat_total,2)<>inv.vat_total THEN
      RAISE EXCEPTION 'invoice_order_totals_mismatch';
    END IF;
    SELECT journal_entry_id INTO entry_id FROM public.order_accounting_events
      WHERE tenant_id=inv.tenant_id AND order_id=inv.order_id AND event_type='delivery';
    IF entry_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.journal_entries WHERE id=entry_id AND tenant_id=inv.tenant_id AND posted) THEN
      RAISE EXCEPTION 'invoice_order_delivery_required';
    END IF;
  ELSE
    PERFORM private.assert_open_accounting_period(inv.tenant_id,inv.invoice_date);
    IF inv.total<=0 OR inv.total<>inv.subtotal+inv.vat_total THEN RAISE EXCEPTION 'invalid_invoice_total'; END IF;
    IF EXISTS(SELECT 1 FROM public.journal_entries WHERE tenant_id=inv.tenant_id AND source_type='sales_invoice' AND source_id=inv.id) THEN
      RAISE EXCEPTION 'invoice_journal_requires_reconciliation';
    END IF;
    ar := public.gl_account_by_code(inv.tenant_id,'1200');
    revenue := public.gl_account_by_code(inv.tenant_id,'4000');
    vat_account := public.gl_account_by_code(inv.tenant_id,'2100');
    IF ar IS NULL OR revenue IS NULL OR (inv.vat_total>0 AND vat_account IS NULL) THEN RAISE EXCEPTION 'chart_of_accounts_incomplete'; END IF;
    INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
      VALUES(inv.tenant_id,inv.invoice_date,inv.invoice_no,'Satış fakturası','sales_invoice',inv.id,auth.uid()) RETURNING id INTO entry_id;
    INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES
      (entry_id,ar,inv.total,0,'Debitor borcu',1),(entry_id,revenue,0,inv.subtotal,'Satış gəliri',2);
    IF inv.vat_total>0 THEN INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
      VALUES(entry_id,vat_account,0,inv.vat_total,'ƏDV',3); END IF;
    UPDATE public.journal_entries SET posted=true WHERE id=entry_id;
  END IF;
  UPDATE public.sales_invoices SET posted=true,journal_entry_id=entry_id,
    status=CASE WHEN status='draft' THEN 'issued'::public.sales_invoice_status ELSE status END,updated_at=now() WHERE id=inv.id;
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,inv.tenant_id,auth.uid(),'invoices','invoice_posted',inv.invoice_no,
      jsonb_build_object('invoice_id',inv.id,'journal_entry_id',entry_id));
  RETURN entry_id;
END $function$;

-- public.post_manual_stock_movement: Manual stock movement
CREATE OR REPLACE FUNCTION public.post_manual_stock_movement(_tenant_id uuid, _warehouse_id uuid, _product_id uuid, _kind text, _quantity numeric, _unit_cost numeric DEFAULT NULL::numeric, _document_no text DEFAULT NULL::text, _note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE movement uuid; total numeric; unit numeric; amount numeric; current_cost numeric; label text;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'warehouse','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  IF _kind NOT IN('out','adjust') OR _quantity IS NULL OR _quantity=0 OR _quantity::text IN('NaN','Infinity','-Infinity')
    OR (_kind='out' AND _quantity<0) OR (_unit_cost IS NOT NULL AND (_unit_cost<0 OR _unit_cost::text IN('NaN','Infinity')))
    THEN RAISE EXCEPTION 'invalid_stock_quantity'; END IF;
  PERFORM private.assert_stock_scope(_tenant_id,_warehouse_id,_product_id);
  PERFORM private.assert_open_accounting_period(_tenant_id,current_date);
  label:=concat_ws(' · ',nullif(trim(coalesce(_document_no,'')),''),nullif(trim(coalesce(_note,'')),''));

  IF _kind='adjust' AND _quantity>0 THEN
    SELECT avg_cost INTO current_cost FROM public.stock_balances
      WHERE tenant_id=_tenant_id AND warehouse_id=_warehouse_id AND product_id=_product_id FOR UPDATE;
    unit:=coalesce(_unit_cost,current_cost,0);
    INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by)
      VALUES(_tenant_id,_warehouse_id,_product_id,'adjustment',_quantity,unit,'manual_adjustment',NULL,coalesce(nullif(label,''),'Sayım düzəlişi'),auth.uid())
      RETURNING id INTO movement;
    -- 'adjustment' rows are not blended by the movement trigger, so the balance blends the cost itself.
    PERFORM private.raise_stock_balance(_tenant_id,_warehouse_id,_product_id,_quantity,unit,true);
    INSERT INTO public.inventory_cost_layers(tenant_id,warehouse_id,product_id,source_movement_id,source_type,source_id,original_qty,remaining_qty,unit_cost)
      VALUES(_tenant_id,_warehouse_id,_product_id,movement,'manual_adjustment',NULL,_quantity,_quantity,unit);
  ELSE
    amount:=abs(_quantity);
    total:=private.take_stock_out(_tenant_id,_warehouse_id,_product_id,amount);
    unit:=round(total/amount,6);
    INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by)
      VALUES(_tenant_id,_warehouse_id,_product_id,CASE WHEN _kind='out' THEN 'write_off' ELSE 'adjustment' END,-amount,unit,
        CASE WHEN _kind='out' THEN 'manual_write_off' ELSE 'manual_adjustment' END,NULL,
        coalesce(nullif(label,''),CASE WHEN _kind='out' THEN 'Əl ilə məxaric' ELSE 'Sayım düzəlişi' END),auth.uid())
      RETURNING id INTO movement;
  END IF;

  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'warehouse',CASE WHEN _kind='out' THEN 'write_off' ELSE 'adjustment' END,
      'Əl ilə anbar hərəkəti',jsonb_build_object('movement_id',movement,'product_id',_product_id,'quantity',_quantity,'document_no',_document_no));
  RETURN movement;
END $function$;

-- public.post_material_production: BOM material consumption, Finished goods, Material conversion to finished goods, Consumed materials, BOM material conversion
CREATE OR REPLACE FUNCTION public.post_material_production(_tenant_id uuid, _request_key text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE req public.operation_requests%rowtype; material jsonb; components jsonb:=_payload->'materials';
  output_id uuid:=(_payload->>'product_id')::uuid; warehouse uuid:=(_payload->>'warehouse_id')::uuid;
  output_qty numeric:=(_payload->>'quantity')::numeric; product uuid; required_qty numeric; need numeric; take numeric;
  balance public.stock_balances%rowtype; layer public.inventory_cost_layers%rowtype; method text;
  batch uuid:=gen_random_uuid(); journal uuid; movement uuid; material_cost numeric; total_cost numeric:=0;
  allocations jsonb:='[]'; result_payload jsonb; inventory_gl uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'production','edit'),false)
    OR NOT coalesce(private.has_module_access(_tenant_id,'warehouse','edit'),false) THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key)>160 OR output_qty IS NULL OR output_qty<=0
    OR output_qty::text IN('NaN','Infinity','-Infinity') OR output_qty<>round(output_qty,3)
    OR jsonb_typeof(components) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_production_request'; END IF;
  IF jsonb_array_length(components)=0 OR jsonb_array_length(components)>100 THEN RAISE EXCEPTION 'production_materials_required'; END IF;
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,_request_key,'post_material_production',md5(_payload::text)) ON CONFLICT(tenant_id,request_key) DO NOTHING;
  SELECT * INTO req FROM public.operation_requests WHERE tenant_id=_tenant_id AND request_key=_request_key FOR UPDATE;
  IF req.operation<>'post_material_production' OR req.request_hash<>md5(_payload::text) THEN RAISE EXCEPTION 'idempotency_key_payload_mismatch'; END IF;
  IF req.status='completed' THEN RETURN req.result; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.warehouses WHERE id=warehouse AND tenant_id=_tenant_id AND is_active)
    OR NOT EXISTS(SELECT 1 FROM public.products WHERE id=output_id AND tenant_id=_tenant_id AND is_active) THEN RAISE EXCEPTION 'invalid_production_scope'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(components) m GROUP BY m->>'product_id' HAVING count(*)>1) THEN RAISE EXCEPTION 'duplicate_material'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id,current_date);
  PERFORM public.ensure_inventory_accounts(_tenant_id);
  SELECT valuation_method INTO method FROM public.inventory_accounting_settings WHERE tenant_id=_tenant_id;
  -- Serializes new output balance creation; all material balances are then locked in product order.
  PERFORM pg_advisory_xact_lock(hashtextextended('production:'||_tenant_id::text,0));
  INSERT INTO public.stock_balances(tenant_id,warehouse_id,product_id,on_hand,reserved)
    VALUES(_tenant_id,warehouse,output_id,0,0) ON CONFLICT(tenant_id,warehouse_id,product_id) DO NOTHING;
  PERFORM 1 FROM public.stock_balances WHERE tenant_id=_tenant_id AND warehouse_id=warehouse
    AND (product_id=output_id OR product_id IN(SELECT (m->>'product_id')::uuid FROM jsonb_array_elements(components) m)) ORDER BY product_id FOR UPDATE;
  FOR material IN SELECT value FROM jsonb_array_elements(components) ORDER BY value->>'product_id' LOOP
    product:=(material->>'product_id')::uuid; required_qty:=(material->>'quantity')::numeric;
    IF product=output_id OR required_qty IS NULL OR required_qty<=0 OR required_qty::text IN('NaN','Infinity','-Infinity')
      OR required_qty<>round(required_qty,3) OR NOT EXISTS(SELECT 1 FROM public.products WHERE id=product AND tenant_id=_tenant_id AND is_active)
      THEN RAISE EXCEPTION 'invalid_production_material'; END IF;
    SELECT * INTO balance FROM public.stock_balances WHERE tenant_id=_tenant_id AND warehouse_id=warehouse AND product_id=product FOR UPDATE;
    IF NOT FOUND OR balance.on_hand-balance.reserved-coalesce(balance.problem_qty,0)<required_qty THEN RAISE EXCEPTION 'insufficient_material_stock'; END IF;
    material_cost:=0;
    IF method='fifo' THEN
      need:=required_qty;
      FOR layer IN SELECT * FROM public.inventory_cost_layers WHERE tenant_id=_tenant_id AND warehouse_id=warehouse
        AND product_id=product AND remaining_qty>0 ORDER BY received_at,id FOR UPDATE LOOP
        EXIT WHEN need<=0;
        take:=least(need,layer.remaining_qty); material_cost:=material_cost+take*layer.unit_cost;
        UPDATE public.inventory_cost_layers SET remaining_qty=remaining_qty-take WHERE id=layer.id;
        need:=need-take;
      END LOOP;
      IF need>0 THEN RAISE EXCEPTION 'material_cost_layers_require_reconciliation'; END IF;
    ELSE material_cost:=required_qty*balance.avg_cost;
    END IF;
    UPDATE public.stock_balances SET on_hand=on_hand-required_qty,updated_at=now()
      WHERE tenant_id=_tenant_id AND warehouse_id=warehouse AND product_id=product;
    INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by)
      VALUES(_tenant_id,warehouse,product,'write_off',-required_qty,round(material_cost/required_qty,6),'production_batch',batch,'Resept üzrə material sərfi',auth.uid()) RETURNING id INTO movement;
    allocations:=allocations||jsonb_build_array(jsonb_build_object('product_id',product,'quantity',required_qty,'total_cost',material_cost,'movement_id',movement));
    total_cost:=total_cost+material_cost;
  END LOOP;
  IF round(total_cost,2)<=0 THEN RAISE EXCEPTION 'production_material_valuation_required'; END IF;
  PERFORM public.receive_stock(_tenant_id,warehouse,output_id,output_qty,round(total_cost/output_qty,6),'production_batch',batch,'Hazır məhsul');
  inventory_gl:=public.gl_account_by_code(_tenant_id,'2050');
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
    VALUES(_tenant_id,current_date,'PROD-'||batch::text,'Materialların hazır məhsula çevrilməsi','production_batch',batch,auth.uid()) RETURNING id INTO journal;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
    VALUES(journal,inventory_gl,round(total_cost,2),0,'Hazır məhsul',1),(journal,inventory_gl,0,round(total_cost,2),'Sərf edilmiş materiallar',2);
  UPDATE public.journal_entries SET posted=true WHERE id=journal;
  INSERT INTO public.production_batches(id,tenant_id,batch_no,warehouse_id,product_id,quantity,total_cost,unit_cost,valuation_method,journal_entry_id,created_by)
    VALUES(batch,_tenant_id,'PROD-'||batch::text,warehouse,output_id,output_qty,total_cost,round(total_cost/output_qty,6),method,journal,auth.uid());
  INSERT INTO public.production_batch_materials(batch_id,product_id,quantity,total_cost,stock_movement_id)
    SELECT batch,(m->>'product_id')::uuid,(m->>'quantity')::numeric,(m->>'total_cost')::numeric,(m->>'movement_id')::uuid FROM jsonb_array_elements(allocations) m;
  result_payload:=jsonb_build_object('batch_id',batch,'journal_entry_id',journal,'quantity',output_qty,'total_cost',total_cost,'unit_cost',round(total_cost/output_qty,6));
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'production','batch_posted','Resept üzrə istehsal',result_payload);
  UPDATE public.operation_requests SET status='completed',result=result_payload,completed_at=now() WHERE id=req.id;
  RETURN result_payload;
END $function$;

-- public.post_payment_to_gl: Invoice receipt, Cash receipt, Receivable settled
CREATE OR REPLACE FUNCTION public.post_payment_to_gl(_payment_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE pay public.invoice_payments%rowtype; inv public.sales_invoices%rowtype; account public.cash_accounts%rowtype;
  entry_id uuid; cash_id uuid; ar uuid; cash_gl uuid; invoice_id uuid;
BEGIN
  SELECT p.invoice_id INTO invoice_id FROM public.invoice_payments p WHERE p.id=_payment_id;
  SELECT * INTO inv FROM public.sales_invoices WHERE id=invoice_id FOR UPDATE;
  SELECT * INTO pay FROM public.invoice_payments WHERE id=_payment_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT private.has_module_access(pay.tenant_id,'invoices','edit')
    OR NOT private.has_module_access(pay.tenant_id,'finance','edit') OR inv.tenant_id IS DISTINCT FROM pay.tenant_id THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF inv.status::text='cancelled' OR pay.reversed_at IS NOT NULL THEN RAISE EXCEPTION 'cancelled_invoice_is_terminal'; END IF;
  IF inv.order_id IS NOT NULL THEN RAISE EXCEPTION 'invoice_payment_use_sales_lifecycle'; END IF;
  IF pay.journal_entry_id IS NOT NULL AND pay.cash_transaction_id IS NOT NULL THEN RETURN pay.journal_entry_id; END IF;
  -- Never auto-repair historical partial postings: they need administrator review.
  IF pay.journal_entry_id IS NOT NULL OR pay.cash_transaction_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.journal_entries
    WHERE tenant_id=pay.tenant_id AND source_type='invoice_payment' AND source_id=pay.id) THEN
    RAISE EXCEPTION 'invoice_payment_requires_reconciliation';
  END IF;
  IF NOT inv.posted THEN RAISE EXCEPTION 'invoice_posting_required'; END IF;
  IF inv.paid_amount>inv.total THEN RAISE EXCEPTION 'invoice_payment_requires_reconciliation'; END IF;
  PERFORM private.assert_open_accounting_period(pay.tenant_id,pay.paid_at);
  SELECT * INTO account FROM public.cash_accounts WHERE id=pay.account_id AND tenant_id=pay.tenant_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  IF pay.currency<>'AZN' OR account.currency<>pay.currency OR inv.currency<>pay.currency THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
  IF pay.amount<=0 OR pay.amount::text IN('NaN','Infinity','-Infinity') OR pay.amount<>round(pay.amount,2) THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;
  ar := public.gl_account_by_code(pay.tenant_id,'1200');
  cash_gl := coalesce(account.gl_account_id,public.gl_account_by_code(pay.tenant_id,CASE WHEN account.type::text='cash' THEN '1000' ELSE '1010' END));
  IF ar IS NULL OR cash_gl IS NULL OR NOT EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE id=cash_gl AND tenant_id=pay.tenant_id) THEN
    RAISE EXCEPTION 'chart_of_accounts_incomplete';
  END IF;
  INSERT INTO public.cash_transactions(tenant_id,account_id,direction,amount,currency,category,reference_type,reference_id,
    reference,customer_id,description,occurred_at,created_by)
    VALUES(pay.tenant_id,account.id,'in',pay.amount,pay.currency,'invoice_payment','invoice_payment',pay.id,
      inv.invoice_no,inv.customer_id,'Faktura ödənişi',pay.paid_at::timestamp AT TIME ZONE 'Asia/Baku',auth.uid()) RETURNING id INTO cash_id;
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
    VALUES(pay.tenant_id,pay.paid_at,inv.invoice_no,'Faktura ödənişi','invoice_payment',pay.id,auth.uid()) RETURNING id INTO entry_id;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES
    (entry_id,cash_gl,pay.amount,0,'Kassaya mədaxil',1),(entry_id,ar,0,pay.amount,'Debitor bağlanması',2);
  UPDATE public.journal_entries SET posted=true WHERE id=entry_id;
  UPDATE public.invoice_payments SET cash_transaction_id=cash_id,journal_entry_id=entry_id WHERE id=pay.id;
  RETURN entry_id;
END $function$;

-- public.process_sales_order_status: Status cancellation
CREATE OR REPLACE FUNCTION public.process_sales_order_status(_order_id uuid, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE o public.orders%rowtype; it record; b record; l record; need numeric; take numeric; method text; mv uuid; cogs numeric:=0; je uuid; n int:=1;
 ar uuid; rev uuid; vat uuid; ia uuid; ca uuid; aa uuid; paid numeric; oldq numeric; oldc numeric; available numeric;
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
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES(je,ar,o.total,0,'Müştəri borcu',1),(je,rev,0,o.subtotal,'Satış gəliri',2),(je,vat,0,COALESCE(o.vat_total,0),'ƏDV',3); n:=4;
  IF cogs>0 THEN INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES(je,ca,round(cogs,2),0,'Satışın mayası',n),(je,ia,0,round(cogs,2),'Mal ehtiyatı',n+1); n:=n+2; END IF;
  paid:=LEAST(COALESCE(o.paid_amount,0),o.total); IF paid>0 THEN INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES(je,aa,paid,0,'Avansın bağlanması',n),(je,ar,0,paid,'Ödənilmiş debitor',n+1); END IF;
  UPDATE public.journal_entries SET posted=true WHERE id=je; INSERT INTO public.order_accounting_events(tenant_id,order_id,event_type,journal_entry_id,amount,cogs,created_by) VALUES(o.tenant_id,o.id,'delivery',je,o.total,round(cogs,2),auth.uid()); UPDATE public.orders SET status='delivered',updated_at=now() WHERE id=o.id;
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

-- public.receive_landed_cost_shipment: Landed cost receipt, Inventory, Payables
CREATE OR REPLACE FUNCTION public.receive_landed_cost_shipment(_shipment uuid, _warehouse uuid, _receipt_date date DEFAULT CURRENT_DATE)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  s public.procurement_shipments%rowtype;
  existing public.procurement_receipts%rowtype;
  r uuid; x record; m uuid; je uuid; total_value numeric:=0; line_count integer:=0;
BEGIN
  SELECT * INTO s FROM public.procurement_shipments WHERE id=_shipment FOR UPDATE;
  IF s.id IS NULL OR auth.uid() IS NULL OR NOT coalesce(private.has_module_access(s.tenant_id,'warehouse','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  SELECT * INTO existing FROM public.procurement_receipts WHERE shipment_id=s.id;
  IF FOUND THEN
    IF existing.warehouse_id IS DISTINCT FROM _warehouse OR existing.receipt_date IS DISTINCT FROM _receipt_date THEN
      RAISE EXCEPTION 'receipt_replay_payload_mismatch';
    END IF;
    IF existing.tenant_id IS DISTINCT FROM s.tenant_id OR NOT EXISTS(
      SELECT 1 FROM public.journal_entries j WHERE j.tenant_id=s.tenant_id
        AND j.source_type='procurement_receipt' AND j.source_id=existing.id AND j.posted
    ) THEN RAISE EXCEPTION 'existing_receipt_posting_missing'; END IF;
    RETURN existing.id;
  END IF;
  IF _receipt_date IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.warehouses WHERE id=_warehouse AND tenant_id=s.tenant_id AND is_active
  ) THEN RAISE EXCEPTION 'invalid_receipt_scope'; END IF;
  IF s.status<>'costed' OR s.costing_approved_at IS NULL THEN RAISE EXCEPTION 'costing_not_approved'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.procurement_shipment_lines sl
    LEFT JOIN public.purchase_order_lines pol ON pol.id=sl.po_line_id
    LEFT JOIN public.purchase_orders po ON po.id=pol.po_id
    LEFT JOIN public.products p ON p.id=pol.product_id
    LEFT JOIN public.procurement_landed_cost_lines lc ON lc.shipment_line_id=sl.id
      AND lc.shipment_id=s.id AND lc.costing_version=s.costing_version AND lc.is_approved
    WHERE sl.shipment_id=s.id AND (
      sl.tenant_id IS DISTINCT FROM s.tenant_id OR po.tenant_id IS DISTINCT FROM s.tenant_id
      OR p.tenant_id IS DISTINCT FROM s.tenant_id OR lc.tenant_id IS DISTINCT FROM s.tenant_id
      OR sl.received_qty<=0 OR lc.unit_landed_cost<0
      OR abs(sl.received_qty*lc.unit_landed_cost-lc.landed_total)>0.02
    )
  ) THEN RAISE EXCEPTION 'invalid_receipt_line'; END IF;
  PERFORM private.assert_open_accounting_period(s.tenant_id,_receipt_date);
  PERFORM public.ensure_inventory_accounts(s.tenant_id);
  INSERT INTO public.procurement_receipts(tenant_id,receipt_no,shipment_id,warehouse_id,receipt_date,created_by)
    VALUES(s.tenant_id,'GRN-'||gen_random_uuid(),s.id,_warehouse,_receipt_date,auth.uid()) RETURNING id INTO r;
  FOR x IN SELECT sl.*,pol.product_id,lc.unit_landed_cost,lc.landed_total
    FROM public.procurement_shipment_lines sl
    JOIN public.purchase_order_lines pol ON pol.id=sl.po_line_id
    JOIN public.procurement_landed_cost_lines lc ON lc.shipment_line_id=sl.id
      AND lc.shipment_id=s.id AND lc.costing_version=s.costing_version AND lc.is_approved
    WHERE sl.shipment_id=s.id ORDER BY pol.product_id,sl.id FOR UPDATE OF sl,pol,lc
  LOOP
    m:=public.receive_stock(s.tenant_id,_warehouse,x.product_id,x.received_qty,x.unit_landed_cost,
      'procurement_receipt',r,s.shipment_no);
    INSERT INTO public.inventory_cost_layers(tenant_id,warehouse_id,product_id,source_movement_id,
      source_type,source_id,received_at,original_qty,remaining_qty,unit_cost)
      VALUES(s.tenant_id,_warehouse,x.product_id,m,'procurement_receipt',r,_receipt_date,
        x.received_qty,x.received_qty,x.unit_landed_cost);
    INSERT INTO public.procurement_receipt_lines(receipt_id,shipment_line_id,product_id,po_line_id,
      lot_no,received_qty,unit_landed_cost,landed_total,stock_movement_id)
      VALUES(r,x.id,x.product_id,x.po_line_id,x.lot_no,x.received_qty,x.unit_landed_cost,x.landed_total,m);
    total_value:=total_value+x.landed_total; line_count:=line_count+1;
  END LOOP;
  IF line_count=0 OR total_value<=0 THEN RAISE EXCEPTION 'approved_cost_lines_missing'; END IF;
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
    VALUES(s.tenant_id,_receipt_date,s.shipment_no,'Maya ilə anbar qəbulu','procurement_receipt',r,auth.uid())
    RETURNING id INTO je;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no) VALUES
    (je,public.gl_account_by_code(s.tenant_id,'2050'),round(total_value,2),0,'Mal ehtiyatı',1),
    (je,public.gl_account_by_code(s.tenant_id,'2200'),0,round(total_value,2),'Təchizatçıya borc',2);
  UPDATE public.journal_entries SET posted=true WHERE id=je;
  UPDATE public.procurement_shipments SET status='received',warehouse_id=_warehouse,received_at=now(),
    received_by=auth.uid(),updated_at=now() WHERE id=s.id;
  RETURN r;
END;
$function$;

-- public.receive_stock: Stock receipt
CREATE OR REPLACE FUNCTION public.receive_stock(_tenant_id uuid, _warehouse_id uuid, _product_id uuid, _quantity numeric, _unit_cost numeric, _reference_type text DEFAULT NULL::text, _reference_id uuid DEFAULT NULL::uuid, _note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE movement_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_module_access(_tenant_id,'warehouse','edit') THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF _quantity IS NULL OR _quantity<=0 OR _quantity::text IN('NaN','Infinity','-Infinity')
    OR _unit_cost IS NULL OR _unit_cost<0 OR _unit_cost::text IN('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'invalid_stock_receipt'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.products WHERE id=_product_id AND tenant_id=_tenant_id)
    OR NOT EXISTS(SELECT 1 FROM public.warehouses WHERE id=_warehouse_id AND tenant_id=_tenant_id AND is_active)
    THEN RAISE EXCEPTION 'invalid_stock_scope'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id,current_date);
  INSERT INTO public.stock_balances(tenant_id,warehouse_id,product_id,on_hand,reserved)
    VALUES(_tenant_id,_warehouse_id,_product_id,_quantity,0)
    ON CONFLICT(tenant_id,warehouse_id,product_id) DO UPDATE SET on_hand=public.stock_balances.on_hand+excluded.on_hand,updated_at=now();
  INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by)
    VALUES(_tenant_id,_warehouse_id,_product_id,'receipt',_quantity,_unit_cost,_reference_type,_reference_id,_note,auth.uid()) RETURNING id INTO movement_id;
  -- Landed-cost receipts own their dated layers in receive_landed_cost_shipment.
  IF _reference_type IS DISTINCT FROM 'procurement_receipt' THEN
    INSERT INTO public.inventory_cost_layers(tenant_id,warehouse_id,product_id,source_movement_id,source_type,source_id,original_qty,remaining_qty,unit_cost)
      VALUES(_tenant_id,_warehouse_id,_product_id,movement_id,coalesce(_reference_type,'manual_receipt'),_reference_id,_quantity,_quantity,_unit_cost);
  END IF;
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'warehouse','receipt','Anbara mədaxil',jsonb_build_object('movement_id',movement_id,'quantity',_quantity));
  RETURN movement_id;
END $function$;

-- public.refund_cash_expense_atomic: Expense cancellation
CREATE OR REPLACE FUNCTION public.refund_cash_expense_atomic(_tenant_id uuid, _request_key text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  request public.operation_requests%rowtype;
  expense public.expenses%rowtype;
  posting public.cash_transactions%rowtype;
  posting_count integer;
  reversal_id uuid;
  result_payload jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'finance','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key) > 160 THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,_request_key,'refund_cash_expense_atomic',md5(_payload::text)) ON CONFLICT (tenant_id,request_key) DO NOTHING;
  SELECT * INTO request FROM public.operation_requests WHERE tenant_id = _tenant_id AND request_key = _request_key FOR UPDATE;
  IF request.operation <> 'refund_cash_expense_atomic' OR request.request_hash <> md5(_payload::text) THEN RAISE EXCEPTION 'idempotency_key_payload_mismatch'; END IF;
  IF request.status = 'completed' THEN RETURN request.result; END IF;
  SELECT * INTO expense FROM public.expenses WHERE tenant_id = _tenant_id AND id = (_payload->>'expense_id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'expense_not_found'; END IF;
  IF expense.status <> 'cancelled' THEN
    IF coalesce((_payload->>'only_pending')::boolean,false) AND expense.status <> 'refund_pending' THEN RAISE EXCEPTION 'refund_not_pending'; END IF;
    IF expense.status NOT IN ('pending','draft','approved','paid','refund_pending','rejected') THEN RAISE EXCEPTION 'invalid_expense_status'; END IF;
    PERFORM private.assert_open_accounting_period(_tenant_id,current_date);
    SELECT count(*) INTO posting_count FROM public.cash_transactions WHERE tenant_id = _tenant_id AND reference = 'EXPENSE:' || expense.id::text AND direction::text = 'out' AND reversal_of IS NULL;
    IF posting_count > 1 THEN RAISE EXCEPTION 'expense_duplicate_postings_require_reconciliation'; END IF;
    SELECT * INTO posting FROM public.cash_transactions WHERE tenant_id = _tenant_id AND reference = 'EXPENSE:' || expense.id::text AND direction::text = 'out' AND reversal_of IS NULL FOR UPDATE;
    IF FOUND THEN
      PERFORM id FROM public.cash_accounts WHERE tenant_id = _tenant_id AND id = posting.account_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
      SELECT id INTO reversal_id FROM public.cash_transactions WHERE tenant_id = _tenant_id AND (reversal_of = posting.id OR reference = 'EXPENSE-REVERSAL:' || expense.id::text) LIMIT 1;
      IF reversal_id IS NULL THEN
        reversal_id := gen_random_uuid();
        INSERT INTO public.cash_transactions(id,tenant_id,account_id,transaction_no,direction,amount,currency,category,reference,reversal_of,description,occurred_at,created_by)
          VALUES(reversal_id,_tenant_id,posting.account_id,'REFUND-' || reversal_id::text,'in',posting.amount,posting.currency,'expense_reversal',
            'EXPENSE-REVERSAL:' || expense.id::text,posting.id,_payload->>'reason',now(),auth.uid());
      END IF;
    END IF;
    UPDATE public.expenses SET status = 'cancelled' WHERE id = expense.id AND tenant_id = _tenant_id;
    INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
      VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'finance','expense_refunded',coalesce(_payload->>'reason','Xərcin ləğvi'),jsonb_build_object('expense_id',expense.id,'reversal_id',reversal_id));
  END IF;
  result_payload := jsonb_build_object('expense_id',expense.id,'status','cancelled');
  UPDATE public.operation_requests SET status = 'completed',result = result_payload,completed_at = now() WHERE id = request.id;
  RETURN result_payload;
END;
$function$;

-- public.release_stock_reservation: Reservation released
CREATE OR REPLACE FUNCTION public.release_stock_reservation(_tenant_id uuid, _reservation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE reservation_row public.stock_reservations%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    private.has_module_access(_tenant_id,'warehouse','edit')
    OR private.has_module_access(_tenant_id,'sales','edit')
  ) THEN RAISE EXCEPTION 'permission_denied'; END IF;
  -- Match reserve's lock order: order, reservation, balance.
  PERFORM 1 FROM public.orders WHERE tenant_id=_tenant_id AND id=(
    SELECT order_id FROM public.stock_reservations WHERE id=_reservation_id AND tenant_id=_tenant_id
  ) FOR UPDATE;
  SELECT * INTO reservation_row FROM public.stock_reservations
    WHERE id=_reservation_id AND tenant_id=_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'reservation_not_found'; END IF;
  IF reservation_row.status<>'active' THEN RETURN; END IF;
  UPDATE public.stock_balances SET reserved=reserved-reservation_row.quantity,updated_at=now()
    WHERE tenant_id=_tenant_id AND warehouse_id=reservation_row.warehouse_id
      AND product_id=reservation_row.product_id AND reserved>=reservation_row.quantity;
  IF NOT FOUND THEN RAISE EXCEPTION 'reservation_balance_mismatch'; END IF;
  UPDATE public.stock_reservations SET status='released',updated_at=now() WHERE id=_reservation_id;
  INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,reference_type,reference_id,note,created_by)
    VALUES (_tenant_id,reservation_row.warehouse_id,reservation_row.product_id,'release',-reservation_row.quantity,
      'stock_reservation',_reservation_id,'Rezerv azad edildi',auth.uid());
END;
$function$;

-- public.reserve_stock: Order reservation
CREATE OR REPLACE FUNCTION public.reserve_stock(_tenant_id uuid, _warehouse_id uuid, _product_id uuid, _order_id uuid, _order_item_id uuid DEFAULT NULL::uuid, _quantity numeric DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  reservation_id uuid;
  available_quantity numeric;
  order_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    private.has_module_access(_tenant_id, 'warehouse', 'edit')
    OR private.has_module_access(_tenant_id, 'sales', 'edit')
  ) THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF _quantity IS NULL OR _quantity <= 0 OR _quantity::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'invalid_quantity';
  END IF;
  SELECT status::text INTO order_status FROM public.orders
    WHERE id=_order_id AND tenant_id=_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found'; END IF;
  IF order_status IN ('cancelled','delivered') THEN RAISE EXCEPTION 'order_not_reservable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.warehouses WHERE id=_warehouse_id AND tenant_id=_tenant_id AND is_active)
    OR NOT EXISTS (SELECT 1 FROM public.products WHERE id=_product_id AND tenant_id=_tenant_id) THEN
    RAISE EXCEPTION 'invalid_stock_scope';
  END IF;
  IF _order_item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.order_items WHERE id=_order_item_id AND order_id=_order_id
      AND tenant_id=_tenant_id AND product_id=_product_id
  ) THEN RAISE EXCEPTION 'invalid_order_item'; END IF;
  SELECT on_hand-reserved-COALESCE(problem_qty,0) INTO available_quantity
    FROM public.stock_balances WHERE tenant_id=_tenant_id
      AND warehouse_id=_warehouse_id AND product_id=_product_id FOR UPDATE;
  IF COALESCE(available_quantity,0)<_quantity THEN RAISE EXCEPTION 'insufficient_available_stock'; END IF;
  INSERT INTO public.stock_reservations(tenant_id,warehouse_id,product_id,order_id,order_item_id,quantity,status,created_by)
    VALUES (_tenant_id,_warehouse_id,_product_id,_order_id,_order_item_id,_quantity,'active',auth.uid())
    RETURNING id INTO reservation_id;
  UPDATE public.stock_balances SET reserved=reserved+_quantity,updated_at=now()
    WHERE tenant_id=_tenant_id AND warehouse_id=_warehouse_id AND product_id=_product_id;
  INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,reference_type,reference_id,note,created_by)
    VALUES (_tenant_id,_warehouse_id,_product_id,'reservation',_quantity,'stock_reservation',reservation_id,'Sifariş üçün rezerv',auth.uid());
  RETURN reservation_id;
END;
$function$;

-- public.reverse_material_production: Production batch cancelled: , Material returned from cancelled production, Reversal: 
CREATE OR REPLACE FUNCTION public.reverse_material_production(_tenant_id uuid, _batch_id uuid, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  b public.production_batches%rowtype;
  balance public.stock_balances%rowtype;
  layer public.inventory_cost_layers%rowtype;
  material public.production_batch_materials%rowtype;
  output_movement uuid; movement uuid; journal uuid; unit numeric;
  reason text := trim(coalesce(_reason, ''));
  result_payload jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'production','edit'),false)
    OR NOT coalesce(private.has_module_access(_tenant_id,'warehouse','edit'),false) THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF length(reason) < 3 OR length(reason) > 500 THEN RAISE EXCEPTION 'production_reversal_reason_required'; END IF;

  SELECT * INTO b FROM public.production_batches WHERE id=_batch_id AND tenant_id=_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'production_batch_not_found'; END IF;
  -- A repeated call (double click, retry) returns the first result instead of reversing twice.
  IF b.reversed_at IS NOT NULL THEN
    RETURN jsonb_build_object('batch_id',b.id,'journal_entry_id',b.reversal_journal_entry_id,'already_reversed',true);
  END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id,current_date);

  -- Same lock order as post_material_production: tenant production lock, then balances in product order.
  PERFORM pg_advisory_xact_lock(hashtextextended('production:'||_tenant_id::text,0));
  PERFORM 1 FROM public.stock_balances WHERE tenant_id=_tenant_id AND warehouse_id=b.warehouse_id
    AND (product_id=b.product_id OR product_id IN (SELECT m.product_id FROM public.production_batch_materials m WHERE m.batch_id=b.id))
    ORDER BY product_id FOR UPDATE;

  -- 1. Finished goods leave the warehouse. They must still be on hand and unreserved, and their own cost layer
  --    must be untouched; otherwise they were sold, reserved or transferred and the batch cannot be undone.
  SELECT * INTO balance FROM public.stock_balances WHERE tenant_id=_tenant_id AND warehouse_id=b.warehouse_id AND product_id=b.product_id;
  IF NOT FOUND OR balance.on_hand - balance.reserved - coalesce(balance.problem_qty,0) < b.quantity THEN
    RAISE EXCEPTION 'production_output_already_used';
  END IF;
  SELECT * INTO layer FROM public.inventory_cost_layers
    WHERE tenant_id=_tenant_id AND source_type='production_batch' AND source_id=b.id FOR UPDATE;
  IF FOUND THEN
    IF layer.remaining_qty < b.quantity THEN RAISE EXCEPTION 'production_output_already_used'; END IF;
    UPDATE public.inventory_cost_layers SET remaining_qty=remaining_qty-b.quantity WHERE id=layer.id;
  ELSIF b.valuation_method='fifo' THEN
    RAISE EXCEPTION 'inventory_cost_layer_missing';
  END IF;
  SELECT id INTO output_movement FROM public.stock_movements
    WHERE tenant_id=_tenant_id AND reference_type='production_batch' AND reference_id=b.id AND movement_type='receipt'
    ORDER BY created_at LIMIT 1;
  UPDATE public.stock_balances SET on_hand=on_hand-b.quantity, updated_at=now()
    WHERE tenant_id=_tenant_id AND warehouse_id=b.warehouse_id AND product_id=b.product_id;
  INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by,reversal_of)
    VALUES(_tenant_id,b.warehouse_id,b.product_id,'write_off',-b.quantity,b.unit_cost,'production_reversal',b.id,
      'İstehsal partiyası ləğv edildi: '||reason,auth.uid(),output_movement);

  -- 2. Every material comes back at the cost it was consumed at, as a new cost layer. The balance is raised
  --    before the movement so the receipt trigger re-weights avg_cost correctly.
  FOR material IN SELECT * FROM public.production_batch_materials WHERE batch_id=b.id ORDER BY product_id LOOP
    unit := round(material.total_cost / material.quantity, 6);
    INSERT INTO public.stock_balances(tenant_id,warehouse_id,product_id,on_hand,reserved)
      VALUES(_tenant_id,b.warehouse_id,material.product_id,material.quantity,0)
      ON CONFLICT(tenant_id,warehouse_id,product_id) DO UPDATE SET on_hand=public.stock_balances.on_hand+excluded.on_hand, updated_at=now();
    INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by,reversal_of)
      VALUES(_tenant_id,b.warehouse_id,material.product_id,'receipt',material.quantity,unit,'production_reversal',b.id,
        'Ləğv edilmiş istehsaldan qaytarılan material',auth.uid(),material.stock_movement_id)
      RETURNING id INTO movement;
    INSERT INTO public.inventory_cost_layers(tenant_id,warehouse_id,product_id,source_movement_id,source_type,source_id,original_qty,remaining_qty,unit_cost)
      VALUES(_tenant_id,b.warehouse_id,material.product_id,movement,'production_reversal',b.id,material.quantity,material.quantity,unit);
  END LOOP;

  -- 3. Mirror journal entry (debit and credit swapped), dated today.
  INSERT INTO public.journal_entries(tenant_id,entry_date,reference,description,source_type,source_id,created_by)
    VALUES(_tenant_id,current_date,b.batch_no||'-R','İstehsal partiyası ləğv edildi: '||reason,'production_reversal',b.id,auth.uid())
    RETURNING id INTO journal;
  INSERT INTO public.journal_lines(entry_id,account_id,debit,credit,memo,line_no)
    SELECT journal,account_id,credit,debit,'Ləğv: '||coalesce(memo,''),line_no
      FROM public.journal_lines WHERE entry_id=b.journal_entry_id ORDER BY line_no;
  UPDATE public.journal_entries SET posted=true WHERE id=journal;

  UPDATE public.production_batches
    SET reversed_at=now(), reversed_by=auth.uid(), reversal_reason=reason, reversal_journal_entry_id=journal
    WHERE id=b.id;
  result_payload := jsonb_build_object('batch_id',b.id,'journal_entry_id',journal,'quantity',b.quantity,'total_cost',b.total_cost);
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'production','batch_reversed',reason,result_payload);
  RETURN result_payload;
END $function$;

-- public.rotate_webhook_audit_key: Webhook signing key rotated
CREATE OR REPLACE FUNCTION public.rotate_webhook_audit_key(_tenant_id uuid, _endpoint_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE version integer;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'api','edit'),false) THEN RAISE EXCEPTION 'permission_denied'; END IF;
  UPDATE public.webhook_endpoints SET key_version=key_version+1 WHERE tenant_id=_tenant_id AND id=_endpoint_id RETURNING key_version INTO version;
  IF version IS NULL THEN RAISE EXCEPTION 'endpoint_not_found'; END IF;
  UPDATE private.webhook_signing_keys SET secret=gen_random_uuid()::text||gen_random_uuid()::text WHERE endpoint_id=_endpoint_id;
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'api','signing_key_rotated','Webhook imza açarı yeniləndi',jsonb_build_object('endpoint_id',_endpoint_id,'version',version));
  RETURN version;
END $function$;

-- public.run_kpi_period_atomic: KPI/Bonus payout, KPI payout - 
CREATE OR REPLACE FUNCTION public.run_kpi_period_atomic(_tenant_id uuid, _request_key text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE req public.operation_requests%rowtype; period_row public.kpi_periods%rowtype;
  business_period date := ((_payload->>'period')||'-01')::date;
  action_name text := _payload->>'action'; snap jsonb := _payload->'snapshot';
  value numeric; employee jsonb; employee_amount numeric; employee_ids text[] := '{}'; result_payload jsonb;
  expense_result jsonb; account public.cash_accounts%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'kpi','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key)>120 OR action_name IS NULL
    OR action_name NOT IN ('close','approve','payout') OR (_payload->>'period') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
    OR business_period IS NULL OR business_period>date_trunc('month',now() AT TIME ZONE 'Asia/Baku')::date THEN RAISE EXCEPTION 'invalid_kpi_request'; END IF;
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,_request_key,'run_kpi_period_atomic',md5(_payload::text)) ON CONFLICT(tenant_id,request_key) DO NOTHING;
  SELECT * INTO req FROM public.operation_requests WHERE tenant_id=_tenant_id AND request_key=_request_key FOR UPDATE;
  IF req.operation<>'run_kpi_period_atomic' OR req.request_hash<>md5(_payload::text) THEN RAISE EXCEPTION 'idempotency_key_payload_mismatch'; END IF;
  IF req.status='completed' THEN RETURN req.result; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(_tenant_id::text||':kpi:'||business_period::text,0));
  SELECT * INTO period_row FROM public.kpi_periods WHERE tenant_id=_tenant_id AND period=business_period FOR UPDATE;
  IF action_name='close' THEN
    IF FOUND THEN RAISE EXCEPTION 'kpi_period_already_closed'; END IF;
    IF jsonb_typeof(snap->'payoutRows') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_kpi_snapshot'; END IF;
    value:=0;
    FOR employee IN SELECT * FROM jsonb_array_elements(snap->'payoutRows') LOOP
      IF nullif(employee->>'employeeId','') IS NULL OR employee->>'employeeId'=ANY(employee_ids)
        OR NOT EXISTS(SELECT 1 FROM public.employees WHERE tenant_id=_tenant_id
          AND (record_key=employee->>'employeeId' OR id::text=employee->>'employeeId')) THEN RAISE EXCEPTION 'invalid_kpi_employee_scope'; END IF;
      employee_ids:=array_append(employee_ids,employee->>'employeeId');
      employee_amount:=(employee->>'payoutAmount')::numeric;
      IF employee_amount IS NULL OR employee_amount<0 OR employee_amount<>round(employee_amount,2)
        OR employee_amount::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'invalid_kpi_amount'; END IF;
      value:=value+employee_amount;
    END LOOP;
    IF (snap->>'payoutAmount')::numeric IS DISTINCT FROM value THEN RAISE EXCEPTION 'kpi_total_mismatch'; END IF;
    INSERT INTO public.kpi_periods(tenant_id,period,status,snapshot,payout_amount,closed_by)
      VALUES(_tenant_id,business_period,'closed',snap,value,auth.uid()) RETURNING * INTO period_row;
  ELSIF action_name='approve' THEN
    IF period_row.id IS NULL OR period_row.status<>'closed' THEN RAISE EXCEPTION 'kpi_period_not_closed'; END IF;
    UPDATE public.kpi_periods SET status='approved',approved_at=now(),approved_by=auth.uid()
      WHERE id=period_row.id RETURNING * INTO period_row;
  ELSE
    IF period_row.id IS NULL OR period_row.status<>'approved' THEN RAISE EXCEPTION 'kpi_period_not_approved'; END IF;
    IF NOT coalesce(private.has_module_access(_tenant_id,'finance','edit'),false) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
    IF period_row.payout_amount>0 THEN
      SELECT * INTO account FROM public.cash_accounts WHERE tenant_id=_tenant_id AND id=(_payload->>'account_id')::uuid AND is_active;
      IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
      IF account.currency<>'AZN' THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
      expense_result:=public.create_cash_expense_atomic(_tenant_id,'kpi-expense:'||period_row.id::text,
        jsonb_build_object('account_id',account.id,'amount',period_row.payout_amount,'currency','AZN',
          'expense_date',(now() AT TIME ZONE 'Asia/Baku')::date,'category','KPI/bonus ödənişi','description','KPI ödənişi - '||(_payload->>'period')));
      UPDATE public.expenses SET status='approved' WHERE id=(expense_result->>'expense_id')::uuid AND tenant_id=_tenant_id;
    END IF;
    UPDATE public.kpi_periods SET status='paid',paid_at=now(),expense_id=(expense_result->>'expense_id')::uuid,account_id=account.id
      WHERE id=period_row.id RETURNING * INTO period_row;
  END IF;
  result_payload:=to_jsonb(period_row);
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'kpi','period_'||action_name,business_period::text,result_payload);
  UPDATE public.operation_requests SET status='completed',result=result_payload,completed_at=now() WHERE id=req.id;
  RETURN result_payload;
END $function$;

-- public.settle_receivable_atomic: Debtor full settlement
CREATE OR REPLACE FUNCTION public.settle_receivable_atomic(_tenant_id uuid, _request_key text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  req public.operation_requests%rowtype;
  credit public.credit_contracts%rowtype;
  sale public.orders%rowtype;
  account public.cash_accounts%rowtype;
  v_source_id uuid := (_payload->>'source_id')::uuid;
  kind text := _payload->>'source_type';
  business_date date := (now() AT TIME ZONE 'Asia/Baku')::date;
  value numeric; penalty numeric; receipt uuid; result_payload jsonb; linked_order uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'finance','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key)>120 OR v_source_id IS NULL
    OR kind IS NULL OR kind NOT IN ('credit','order','vendor_invoice') THEN RAISE EXCEPTION 'invalid_settlement_request'; END IF;
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,_request_key,'settle_receivable_atomic',md5(_payload::text)) ON CONFLICT(tenant_id,request_key) DO NOTHING;
  SELECT * INTO req FROM public.operation_requests WHERE tenant_id=_tenant_id AND request_key=_request_key FOR UPDATE;
  IF req.operation<>'settle_receivable_atomic' OR req.request_hash<>md5(_payload::text) THEN RAISE EXCEPTION 'idempotency_key_payload_mismatch'; END IF;
  IF req.status='completed' THEN RETURN req.result; END IF;
  -- A different request key cannot collect the same full settlement twice.
  PERFORM pg_advisory_xact_lock(hashtextextended(_tenant_id::text||':settlement:'||kind||':'||v_source_id::text,0));
  IF EXISTS(SELECT 1 FROM public.receivable_settlements WHERE tenant_id=_tenant_id AND source_type=kind AND source_id=v_source_id) THEN
    RAISE EXCEPTION 'receivable_already_settled';
  END IF;
  SELECT * INTO account FROM public.cash_accounts WHERE tenant_id=_tenant_id AND id=(_payload->>'account_id')::uuid AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id,business_date);
  IF kind='vendor_invoice' THEN
    result_payload:=public.pay_vendor_invoice_atomic(_tenant_id,'settle-invoice:'||req.id::text,
      jsonb_build_object('invoice_id',v_source_id,'account_id',account.id,'payment_date',business_date));
    value:=(result_payload->>'amount')::numeric;
    receipt:=(result_payload->>'payment_id')::uuid;
  ELSIF kind='credit' THEN
    SELECT c.order_id INTO linked_order FROM public.credit_contracts c WHERE c.id=v_source_id AND c.tenant_id=_tenant_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'credit_not_found'; END IF;
    IF linked_order IS NOT NULL THEN
      SELECT * INTO sale FROM public.orders WHERE id=linked_order AND tenant_id=_tenant_id FOR UPDATE;
      IF NOT FOUND OR sale.status='cancelled' THEN RAISE EXCEPTION 'order_not_active'; END IF;
      IF sale.currency<>account.currency THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
    ELSIF account.currency<>'AZN' THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
    SELECT * INTO credit FROM public.credit_contracts WHERE id=v_source_id AND tenant_id=_tenant_id FOR UPDATE;
    IF credit.order_id IS DISTINCT FROM linked_order THEN RAISE EXCEPTION 'credit_order_changed'; END IF;
    IF credit.status NOT IN ('active','overdue') THEN RAISE EXCEPTION 'credit_not_active'; END IF;
    SELECT coalesce(sum(principal_due-principal_paid),0),coalesce(sum(penalty_due-penalty_paid),0)
      INTO value,penalty FROM public.credit_installments WHERE tenant_id=_tenant_id AND credit_id=credit.id AND status<>'waived';
    value:=value+penalty;
    IF value<=0 THEN RAISE EXCEPTION 'receivable_already_settled'; END IF;
    receipt:=public.post_credit_payment(_tenant_id,credit.id,'SETTLE-'||req.id::text,value,penalty,account.id,'cash','Borcun tam bağlanması');
    result_payload:=jsonb_build_object('payment_id',receipt,'amount',value,'principal',value-penalty,'penalty',penalty);
  ELSE
    IF NOT coalesce(private.has_module_access(_tenant_id,'sales','edit'),false) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
    SELECT * INTO sale FROM public.orders WHERE id=v_source_id AND tenant_id=_tenant_id FOR UPDATE;
    IF NOT FOUND OR sale.status='cancelled' THEN RAISE EXCEPTION 'order_not_active'; END IF;
    IF EXISTS(SELECT 1 FROM public.credit_contracts WHERE tenant_id=_tenant_id AND order_id=sale.id AND status<>'cancelled') THEN RAISE EXCEPTION 'settle_linked_credit_instead'; END IF;
    IF sale.currency<>account.currency THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
    value:=round(sale.total-coalesce(sale.paid_amount,0),2);
    IF value<=0 THEN RAISE EXCEPTION 'receivable_already_settled'; END IF;
    receipt:=public.register_order_payment(sale.id,value,account.id);
    result_payload:=jsonb_build_object('transaction_id',receipt,'amount',value);
  END IF;
  INSERT INTO public.receivable_settlements(tenant_id,source_type,source_id,credit_id,order_id,invoice_id,amount,currency,account_id,receipt_id,result,created_by)
    VALUES(_tenant_id,kind,v_source_id,CASE WHEN kind='credit' THEN v_source_id END,
      CASE WHEN kind='order' THEN v_source_id END,CASE WHEN kind='vendor_invoice' THEN v_source_id END,
      value,account.currency,account.id,receipt,result_payload,auth.uid());
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'finance','receivable_settled',kind||':'||v_source_id::text,result_payload);
  UPDATE public.operation_requests SET status='completed',result=result_payload,completed_at=now() WHERE id=req.id;
  RETURN result_payload;
END $function$;

-- public.transfer_cash_atomic: Atomic cash transfer
CREATE OR REPLACE FUNCTION public.transfer_cash_atomic(_tenant_id uuid, _request_key text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  request public.operation_requests%rowtype;
  source public.cash_accounts%rowtype;
  target public.cash_accounts%rowtype;
  source_id uuid := (_payload->>'from_account_id')::uuid;
  target_id uuid := (_payload->>'to_account_id')::uuid;
  value numeric := (_payload->>'amount')::numeric;
  business_date date := coalesce(nullif(_payload->>'occurred_at', '')::date, current_date);
  available numeric;
  transfer_id uuid := gen_random_uuid();
  result_payload jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF nullif(trim(_request_key), '') IS NULL OR length(_request_key) > 160 THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  IF source_id IS NULL OR target_id IS NULL OR source_id = target_id THEN RAISE EXCEPTION 'invalid_accounts'; END IF;
  IF value IS NULL OR value <= 0 OR value::text IN ('NaN','Infinity','-Infinity') OR value <> round(value, 2) THEN RAISE EXCEPTION 'invalid_amount'; END IF;
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES (_tenant_id,_request_key,'transfer_cash_atomic',md5(_payload::text)) ON CONFLICT (tenant_id,request_key) DO NOTHING;
  SELECT * INTO request FROM public.operation_requests WHERE tenant_id = _tenant_id AND request_key = _request_key FOR UPDATE;
  IF request.operation <> 'transfer_cash_atomic' OR request.request_hash <> md5(_payload::text) THEN RAISE EXCEPTION 'idempotency_key_payload_mismatch'; END IF;
  IF request.status = 'completed' THEN RETURN request.result; END IF;
  -- Lock both accounts in a stable order, including opposite-direction transfers.
  PERFORM id FROM public.cash_accounts WHERE tenant_id = _tenant_id AND id IN (source_id,target_id) ORDER BY id FOR UPDATE;
  SELECT * INTO source FROM public.cash_accounts WHERE tenant_id = _tenant_id AND id = source_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  SELECT * INTO target FROM public.cash_accounts WHERE tenant_id = _tenant_id AND id = target_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found'; END IF;
  IF source.currency <> target.currency THEN RAISE EXCEPTION 'currency_mismatch'; END IF;
  PERFORM private.assert_open_accounting_period(_tenant_id,business_date);
  SELECT coalesce(source.opening_balance,0) + coalesce(sum(CASE WHEN direction::text = 'in' THEN amount ELSE -amount END),0)
    INTO available FROM public.cash_transactions WHERE tenant_id = _tenant_id AND account_id = source_id;
  IF value > available THEN RAISE EXCEPTION 'insufficient_funds'; END IF;
  INSERT INTO public.cash_transactions(tenant_id,account_id,transaction_no,direction,amount,currency,category,reference,description,occurred_at,created_by)
  VALUES
    (_tenant_id,source_id,'TRF-OUT-' || transfer_id::text,'out',value,source.currency,'internal_transfer','TRANSFER:' || transfer_id::text,_payload->>'description',business_date::timestamp AT TIME ZONE 'Asia/Baku',auth.uid()),
    (_tenant_id,target_id,'TRF-IN-' || transfer_id::text,'in',value,source.currency,'internal_transfer','TRANSFER:' || transfer_id::text,_payload->>'description',business_date::timestamp AT TIME ZONE 'Asia/Baku',auth.uid());
  result_payload := jsonb_build_object('transfer_id',transfer_id);
  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'finance','cash_transferred','Kassalar arası köçürmə',result_payload);
  UPDATE public.operation_requests SET status = 'completed', result = result_payload, completed_at = now() WHERE id = request.id;
  RETURN result_payload;
END;
$function$;

-- public.transfer_stock: Stock transfer
CREATE OR REPLACE FUNCTION public.transfer_stock(_tenant_id uuid, _from_warehouse_id uuid, _to_warehouse_id uuid, _product_id uuid, _quantity numeric, _note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE transfer uuid:=gen_random_uuid(); total numeric; unit numeric; in_movement uuid; first_wh uuid; second_wh uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'warehouse','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  IF _quantity IS NULL OR _quantity<=0 OR _quantity::text IN('NaN','Infinity') THEN RAISE EXCEPTION 'invalid_stock_quantity'; END IF;
  IF _from_warehouse_id IS NULL OR _to_warehouse_id IS NULL OR _from_warehouse_id=_to_warehouse_id THEN
    RAISE EXCEPTION 'invalid_stock_transfer';
  END IF;
  PERFORM private.assert_stock_scope(_tenant_id,_from_warehouse_id,_product_id);
  PERFORM private.assert_stock_scope(_tenant_id,_to_warehouse_id,_product_id);
  PERFORM private.assert_open_accounting_period(_tenant_id,current_date);
  -- Lock both balances in one order so two opposite transfers cannot deadlock.
  first_wh:=least(_from_warehouse_id,_to_warehouse_id); second_wh:=greatest(_from_warehouse_id,_to_warehouse_id);
  PERFORM 1 FROM public.stock_balances WHERE tenant_id=_tenant_id AND product_id=_product_id
    AND warehouse_id IN(first_wh,second_wh) ORDER BY warehouse_id FOR UPDATE;

  total:=private.take_stock_out(_tenant_id,_from_warehouse_id,_product_id,_quantity);
  unit:=round(total/_quantity,6);
  INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by)
    VALUES(_tenant_id,_from_warehouse_id,_product_id,'transfer_out',-_quantity,unit,'stock_transfer',transfer,coalesce(nullif(_note,''),'Daxili anbar transferi'),auth.uid());
  -- Balance first, then the transfer_in row: its trigger blends the destination average cost.
  PERFORM private.raise_stock_balance(_tenant_id,_to_warehouse_id,_product_id,_quantity,unit,false);
  INSERT INTO public.stock_movements(tenant_id,warehouse_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,note,created_by)
    VALUES(_tenant_id,_to_warehouse_id,_product_id,'transfer_in',_quantity,unit,'stock_transfer',transfer,coalesce(nullif(_note,''),'Daxili anbar transferi'),auth.uid())
    RETURNING id INTO in_movement;
  INSERT INTO public.inventory_cost_layers(tenant_id,warehouse_id,product_id,source_movement_id,source_type,source_id,original_qty,remaining_qty,unit_cost)
    VALUES(_tenant_id,_to_warehouse_id,_product_id,in_movement,'stock_transfer',transfer,_quantity,_quantity,unit);

  INSERT INTO public.audit_events(id,tenant_id,actor_id,module,action,detail,payload)
    VALUES(gen_random_uuid()::text,_tenant_id,auth.uid(),'warehouse','transfer','Anbarlar arası köçürmə',
      jsonb_build_object('transfer_id',transfer,'product_id',_product_id,'from',_from_warehouse_id,'to',_to_warehouse_id,'quantity',_quantity));
  RETURN jsonb_build_object('transfer_id',transfer,'quantity',_quantity,'unit_cost',unit);
END $function$;
