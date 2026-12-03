-- A seller bonus is accrued per incoming payment (trg_accrue_sales_bonus). Cancelling or deleting the sale
-- marks its entries 'reversed' (reverse_sales_order, delete_sales_order_safe), but reversing only the payment
-- (reverse_cash_transaction, cancel_sales_invoice) left the bonus accrued: the Bonuslar page kept paying a
-- seller for money that went back. A reversal row now reverses the bonus of the payment it cancels.
-- Bonuses already paid out to the seller stay as they are; settling those is a payroll decision.

CREATE OR REPLACE FUNCTION private.reverse_sales_bonus_for_cash_reversal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.sales_bonus_entries
     SET status = 'reversed', reversed_at = coalesce(reversed_at, now())
   WHERE tenant_id = NEW.tenant_id
     AND cash_transaction_id = NEW.reversal_of
     AND status IN ('accrued', 'approved');
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.reverse_sales_bonus_for_cash_reversal() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_reverse_sales_bonus_for_cash_reversal ON public.cash_transactions;
CREATE TRIGGER trg_reverse_sales_bonus_for_cash_reversal
  AFTER INSERT ON public.cash_transactions
  FOR EACH ROW WHEN (NEW.reversal_of IS NOT NULL)
  EXECUTE FUNCTION private.reverse_sales_bonus_for_cash_reversal();

-- Existing rows: bonuses of payments that were already reversed, and of sales that were already cancelled.
UPDATE public.sales_bonus_entries entry
   SET status = 'reversed', reversed_at = coalesce(entry.reversed_at, now())
 WHERE entry.status IN ('accrued', 'approved')
   AND (EXISTS (SELECT 1 FROM public.cash_transactions reversal
                 WHERE reversal.tenant_id = entry.tenant_id AND reversal.reversal_of = entry.cash_transaction_id)
     OR EXISTS (SELECT 1 FROM public.orders o
                 WHERE o.id = entry.order_id AND o.status::text = 'cancelled'));
