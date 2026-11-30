-- Two server commands checked only company membership, not the module they write to.
--
-- * sync_expense_cash posts and reverses expense cash. A member who only views finance could post a cash
--   outflow through the REST API, and for any expense status, since the command trusted the status the caller
--   sent. It now needs finance edit and posts only what the stored expense status allows (the app saves the
--   expense with its new status before calling it, so the app's calls are unchanged).
-- * convert_quote_to_order creates a sales order (orders are server-write only since 20261128110000). It now
--   needs sales edit, like every other order command.
-- Bodies are otherwise unchanged from the current definitions.

CREATE OR REPLACE FUNCTION public.convert_quote_to_order(_quote_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  q RECORD;
  new_order_id UUID;
  new_no TEXT;
BEGIN
  SELECT * INTO q FROM public.quotes WHERE id = _quote_id;
  IF q IS NULL THEN RAISE EXCEPTION 'quote not found'; END IF;
  IF NOT public.is_tenant_member(q.tenant_id, auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  -- Creating an order is a sales write (orders are server-write only), not something every member may do.
  IF NOT coalesce(private.has_module_access(q.tenant_id, 'sales', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF q.order_id IS NOT NULL THEN RETURN q.order_id; END IF;

  new_no := public.generate_doc_number(q.tenant_id, 'SO', 'orders', 'order_no');

  INSERT INTO public.orders(
    tenant_id, order_no, customer_id, status, currency,
    subtotal, discount_total, tax_total, vat_total, total, quote_id, notes, order_date
  ) VALUES (
    q.tenant_id, new_no, q.customer_id, 'draft', q.currency,
    q.subtotal, q.discount_total, q.tax_total, q.tax_total, q.total, q.id, q.notes, CURRENT_DATE
  ) RETURNING id INTO new_order_id;

  INSERT INTO public.order_items(tenant_id, order_id, product_id, description, qty, unit_price, discount_pct, tax_rate, vat_rate, line_total, line_no)
  SELECT q.tenant_id, new_order_id, qi.product_id, qi.description, qi.qty, qi.unit_price, qi.discount_pct, qi.tax_rate, qi.tax_rate, qi.line_total, qi.sort_order + 1
  FROM public.quote_items qi WHERE qi.quote_id = _quote_id;

  UPDATE public.quotes SET order_id = new_order_id, status = 'accepted' WHERE id = _quote_id;
  RETURN new_order_id;
END $function$;

CREATE OR REPLACE FUNCTION public.sync_expense_cash(_tenant_id uuid, _expense_no text, _status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_expense public.expenses%ROWTYPE;
  v_account uuid;
  v_posting public.cash_transactions%ROWTYPE;
  v_reversal_id uuid;
  v_posted boolean := false;
  v_reversed boolean := false;
  v_balance numeric := 0;
BEGIN
  IF NOT public.is_tenant_member(_tenant_id, auth.uid()) THEN
    RAISE EXCEPTION 'not_tenant_member';
  END IF;
  -- Cash postings are finance writes: a member who only views finance must not move cash.
  IF NOT coalesce(private.has_module_access(_tenant_id, 'finance', 'edit'), false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_expense FROM public.expenses
   WHERE tenant_id = _tenant_id AND expense_no = _expense_no
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'expense_not_found';
  END IF;
  -- Post only what the stored expense says: an outflow for an approved or paid expense, a reversal for a
  -- cancelled or rejected one. The caller's status alone cannot post cash for a draft.
  IF (_status IN ('approved', 'accepted') AND v_expense.status NOT IN ('approved', 'paid'))
    OR (_status IN ('cancelled', 'rejected') AND v_expense.status NOT IN ('cancelled', 'rejected'))
    OR _status NOT IN ('approved', 'accepted', 'cancelled', 'rejected') THEN
    RAISE EXCEPTION 'expense_status_mismatch';
  END IF;

  v_account := COALESCE(v_expense.account_id, private.ensure_main_cash_account(_tenant_id, COALESCE(v_expense.currency, 'AZN')));

  SELECT * INTO v_posting FROM public.cash_transactions
   WHERE tenant_id = _tenant_id
     AND reference_type = 'expense'
     AND reference = 'EXPENSE:' || _expense_no
     AND category = 'expense'
   LIMIT 1;

  IF _status IN ('approved', 'accepted') THEN
    IF v_posting.id IS NULL THEN
      INSERT INTO public.cash_transactions (
        tenant_id, account_id, direction, amount, currency, category,
        reference, reference_type, description, occurred_at, created_by
      ) VALUES (
        _tenant_id, v_account, 'out', COALESCE(v_expense.amount, 0),
        COALESCE(v_expense.currency, 'AZN'), 'expense',
        'EXPENSE:' || _expense_no, 'expense',
        COALESCE(NULLIF(v_expense.description, ''), v_expense.category, 'Xərc'),
        COALESCE(v_expense.expense_date, CURRENT_DATE), auth.uid()
      ) RETURNING * INTO v_posting;
      v_posted := true;
    ELSE
      SELECT id INTO v_reversal_id FROM public.cash_transactions
       WHERE tenant_id = _tenant_id AND reversal_of = v_posting.id LIMIT 1;
      IF v_reversal_id IS NOT NULL THEN
        DELETE FROM public.cash_transactions WHERE id = v_reversal_id;
      END IF;
      UPDATE public.cash_transactions
         SET amount = COALESCE(v_expense.amount, 0),
             account_id = v_account,
             occurred_at = COALESCE(v_expense.expense_date, CURRENT_DATE),
             description = COALESCE(NULLIF(v_expense.description, ''), v_expense.category, 'Xərc')
       WHERE id = v_posting.id;
      v_posted := true;
    END IF;
    UPDATE public.expenses SET account_id = v_account WHERE id = v_expense.id;
  ELSIF _status IN ('cancelled', 'rejected') THEN
    IF v_posting.id IS NOT NULL THEN
      SELECT id INTO v_reversal_id FROM public.cash_transactions
       WHERE tenant_id = _tenant_id AND reversal_of = v_posting.id LIMIT 1;
      IF v_reversal_id IS NULL THEN
        INSERT INTO public.cash_transactions (
          tenant_id, account_id, direction, amount, currency, category,
          reference, reference_type, reversal_of, description, occurred_at, created_by
        ) VALUES (
          _tenant_id, v_posting.account_id, 'in', v_posting.amount,
          v_posting.currency, 'expense_reversal',
          'EXPENSE-REVERSAL:' || _expense_no, 'expense', v_posting.id,
          COALESCE(NULLIF(v_expense.description, ''), v_expense.category, 'Xərc') || ' — ləğv edildi',
          CURRENT_DATE, auth.uid()
        );
        v_reversed := true;
      END IF;
    END IF;
  END IF;

  SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE -amount END), 0)
    INTO v_balance
    FROM public.cash_transactions
   WHERE tenant_id = _tenant_id AND account_id = v_account;

  RETURN jsonb_build_object(
    'account_id', v_account,
    'posted', v_posted,
    'reversed', v_reversed,
    'balance', v_balance
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_expense_cash(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.convert_quote_to_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_expense_cash(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.convert_quote_to_order(uuid) TO authenticated, service_role;
