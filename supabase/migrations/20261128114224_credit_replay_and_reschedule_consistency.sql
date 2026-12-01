-- The sales command still invokes this overload as its owner inside its keyed transaction.
-- Revoke direct API execution; interactive collection must use the keyed overload below.
REVOKE ALL ON FUNCTION public.post_credit_initial_payment(uuid, uuid, numeric, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.post_credit_initial_payment(
  _tenant_id uuid, _credit_id uuid, _amount numeric, _request_key text,
  _cash_account_id uuid DEFAULT NULL, _note text DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  req public.operation_requests%rowtype;
  payload jsonb;
  remaining numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'credits','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF nullif(trim(_request_key),'') IS NULL OR length(_request_key)>120 THEN
    RAISE EXCEPTION 'idempotency_key_required';
  END IF;
  IF _amount IS NULL OR _amount <= 0 OR _amount <> round(_amount,2)
    OR _amount::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'credit_payment_amount_required';
  END IF;
  payload := jsonb_build_object('credit_id',_credit_id,'amount',round(_amount,2),
    'cash_account_id',_cash_account_id,'note',_note);
  INSERT INTO public.operation_requests(tenant_id,request_key,operation,request_hash)
    VALUES(_tenant_id,_request_key,'post_credit_initial_payment',md5(payload::text))
    ON CONFLICT(tenant_id,request_key) DO NOTHING;
  SELECT * INTO req FROM public.operation_requests
    WHERE tenant_id=_tenant_id AND request_key=_request_key FOR UPDATE;
  IF req.operation <> 'post_credit_initial_payment' OR req.request_hash <> md5(payload::text) THEN
    RAISE EXCEPTION 'idempotency_key_payload_mismatch';
  END IF;
  IF req.status='completed' THEN RETURN (req.result->>'remaining')::numeric; END IF;
  remaining := public.post_credit_initial_payment(_tenant_id,_credit_id,_amount,_cash_account_id,_note);
  UPDATE public.operation_requests SET status='completed',
    result=jsonb_build_object('remaining',remaining), completed_at=now() WHERE id=req.id;
  RETURN remaining;
END;
$$;
REVOKE ALL ON FUNCTION public.post_credit_initial_payment(uuid,uuid,numeric,text,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.post_credit_initial_payment(uuid,uuid,numeric,text,uuid,text) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.reschedule_credit_installment(
  _tenant_id uuid, _credit_id uuid, _installment_no integer, _due_date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  contract public.credit_contracts%rowtype;
  installment public.credit_installments%rowtype;
  previous_date date;
  next_date date;
  days_late integer;
  business_date date := (now() AT TIME ZONE 'Asia/Baku')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_module_access(_tenant_id,'credits','edit'),false) THEN
    RAISE EXCEPTION 'permission_denied';
  END IF;
  IF _due_date IS NULL THEN RAISE EXCEPTION 'credit_due_date_required'; END IF;
  SELECT * INTO contract FROM public.credit_contracts
    WHERE id=_credit_id AND tenant_id=_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'credit_not_found'; END IF;
  IF contract.status::text NOT IN ('active','overdue') THEN RAISE EXCEPTION 'credit_not_active'; END IF;
  SELECT * INTO installment FROM public.credit_installments
    WHERE tenant_id=_tenant_id AND credit_id=_credit_id AND installment_no=_installment_no FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'credit_installment_not_found'; END IF;
  IF installment.status IN ('paid','waived') THEN RAISE EXCEPTION 'credit_installment_closed'; END IF;
  SELECT max(due_date) INTO previous_date FROM public.credit_installments
    WHERE tenant_id=_tenant_id AND credit_id=_credit_id AND installment_no<_installment_no;
  SELECT min(due_date) INTO next_date FROM public.credit_installments
    WHERE tenant_id=_tenant_id AND credit_id=_credit_id AND installment_no>_installment_no;
  IF _due_date<=previous_date OR _due_date>=next_date THEN RAISE EXCEPTION 'credit_due_date_out_of_order'; END IF;
  UPDATE public.credit_installments SET due_date=_due_date WHERE id=installment.id;
  -- Re-evaluate all open rows, preserving paid/waived rows and already accrued penalties.
  UPDATE public.credit_installments SET status=CASE
    WHEN due_date<business_date THEN 'overdue'
    WHEN principal_paid>0 THEN 'partial' ELSE 'pending' END
    WHERE tenant_id=_tenant_id AND credit_id=_credit_id AND status NOT IN ('paid','waived');
  SELECT coalesce(max(greatest(0,business_date-due_date)),0) INTO days_late
    FROM public.credit_installments WHERE tenant_id=_tenant_id AND credit_id=_credit_id AND status='overdue';
  UPDATE public.credit_contracts SET
    status=CASE WHEN days_late>0 THEN 'overdue' ELSE 'active' END,
    risk_score=least(100,days_late*2),
    -- A stage set by hand (legal action, restructuring) stays; only the automatic stages follow the lateness.
    collection_stage=CASE WHEN collection_stage IN ('legal','restructured') THEN collection_stage
      WHEN days_late=0 THEN 'current' WHEN days_late<=7 THEN 'reminder'
      WHEN days_late<=30 THEN 'soft_collection' WHEN days_late<=90 THEN 'hard_collection' ELSE 'legal' END,
    last_risk_calculated_at=now(),updated_at=now()
    WHERE id=_credit_id AND tenant_id=_tenant_id;
END;
$$;
REVOKE ALL ON FUNCTION public.reschedule_credit_installment(uuid,uuid,integer,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reschedule_credit_installment(uuid,uuid,integer,date) TO authenticated,service_role;
