-- A cancelled vendor invoice is final, like a cancelled sales invoice (cancelled_invoice_is_terminal).
--
-- The Satınalma page hides "Uyğunlaşdır", "Düzəliş" and "Ləğv" for a cancelled invoice and its confirm says
-- it is never reopened, but the server let any procurement user set it back to draft/matched/approved (a
-- direct status update, run_three_way_match or save_vendor_invoice) and rewrite its lines, so a cancelled
-- invoice could be reopened and then paid. Only paid invoices were protected (paid_invoice_is_immutable).
--
-- Now an update of a cancelled invoice and any change to its lines raise cancelled_invoice_is_terminal.
-- Deleting a cancelled invoice stays allowed (its lines go with it), and so does the ON DELETE SET NULL of a
-- purchase order line the invoice line pointed to, so editing that purchase order keeps working.

CREATE OR REPLACE FUNCTION private.guard_vendor_invoice_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE expected_net numeric; expected_gross numeric; expected_tax numeric;
BEGIN
  IF TG_OP='UPDATE' AND OLD.status='paid' THEN RAISE EXCEPTION 'paid_invoice_is_immutable'; END IF;
  IF TG_OP='UPDATE' AND OLD.status='cancelled' THEN RAISE EXCEPTION 'cancelled_invoice_is_terminal'; END IF;
  IF NEW.status='paid' THEN
    IF NOT EXISTS(SELECT 1 FROM public.vendor_invoice_payments WHERE invoice_id=NEW.id AND tenant_id=NEW.tenant_id) THEN
      RAISE EXCEPTION 'invoice_payment_requires_server_command';
    END IF;
    SELECT round(sum(qty_invoiced*unit_price),2),round(sum(qty_invoiced*unit_price*(1+tax_rate/100)),2)
      INTO expected_net,expected_gross FROM public.vendor_invoice_lines WHERE invoice_id=NEW.id;
    expected_tax:=expected_gross-expected_net;
    IF EXISTS(SELECT 1 FROM public.vendor_invoice_lines WHERE invoice_id=NEW.id AND tax_rate<>0)
      AND expected_tax>0 AND NOT EXISTS(SELECT 1 FROM public.vendor_invoice_tax_postings p
        JOIN public.journal_entries j ON j.id=p.journal_entry_id AND j.tenant_id=NEW.tenant_id AND j.posted
        WHERE p.tenant_id=NEW.tenant_id AND p.invoice_id=NEW.id AND p.net_amount=expected_net
          AND p.tax_amount=expected_tax AND p.gross_amount=expected_gross AND p.currency=NEW.currency) THEN
      RAISE EXCEPTION 'invoice_vat_posting_required';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION private.guard_paid_invoice_lines()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE parent_status text;
BEGIN
  IF TG_OP<>'INSERT' THEN
    SELECT status::text INTO parent_status FROM public.vendor_invoices WHERE id=OLD.invoice_id FOR UPDATE;
    IF parent_status='paid' THEN RAISE EXCEPTION 'paid_invoice_is_immutable'; END IF;
    -- The only change allowed on a cancelled invoice's line: its purchase order line was deleted (SET NULL).
    IF parent_status='cancelled' AND NOT (TG_OP='UPDATE' AND OLD.po_line_id IS NOT NULL AND NEW.po_line_id IS NULL
        AND NEW.invoice_id=OLD.invoice_id AND NEW.qty_invoiced=OLD.qty_invoiced AND NEW.unit_price=OLD.unit_price
        AND NEW.tax_rate=OLD.tax_rate AND NEW.description IS NOT DISTINCT FROM OLD.description) THEN
      RAISE EXCEPTION 'cancelled_invoice_is_terminal';
    END IF;
  END IF;
  IF TG_OP<>'DELETE' THEN
    SELECT status::text INTO parent_status FROM public.vendor_invoices WHERE id=NEW.invoice_id FOR UPDATE;
    IF parent_status='paid' THEN RAISE EXCEPTION 'paid_invoice_is_immutable'; END IF;
    IF parent_status='cancelled' AND TG_OP='INSERT' THEN RAISE EXCEPTION 'cancelled_invoice_is_terminal'; END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END $function$;

REVOKE ALL ON FUNCTION private.guard_vendor_invoice_payment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_paid_invoice_lines() FROM PUBLIC, anon, authenticated;
