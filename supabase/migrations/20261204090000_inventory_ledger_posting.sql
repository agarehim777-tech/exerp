-- Stock brought in outside purchasing reaches the general ledger.
--
-- Manual receipts (Anbar → Mədaxil), the CSV/opening stock import and count corrections moved stock and
-- cost layers but wrote no journal entry, so the balance sheet showed 2050 Mal ehtiyatları at 0 while the
-- Anbar page valued the stock at its cost (live: 25.391,80 ₼). Deliveries already credit 2050 at cost, so
-- the account would have gone negative with the first delivery.
--
-- From now on each such movement posts a balanced entry at its own cost, and the history is posted once
-- here, dated as it happened, except in locked accounting periods. Purchasing (procurement_receipt),
-- production, transfers, deliveries and write-offs already post, or need no entry, and are left alone.
--
--   manual receipt / CSV import -> Dr 2050 Mal ehtiyatları, Cr 3000 Nizamnamə kapitalı (no supplier to owe)
--   count surplus               -> Dr 2050, Cr 4900 Digər gəlirlər
--   count shortage              -> Dr 6300 Mal itkisi, Cr 2050
--
-- Also:
--   * report_risk_rows valued low stock at the sale price; it now uses the average cost (the product's cost
--     price when the balance has none), as the Anbar page and the balance sheet do.
--   * post_credit_payment wrote "<contract> credit payment" as the Kassa note; it now writes
--     "<contract> kredit ödənişi", and earlier notes are renamed.

CREATE OR REPLACE FUNCTION private.stock_movement_gl_lines(m public.stock_movements)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE value numeric := round(abs(coalesce(m.quantity, 0)) * coalesce(m.unit_cost, 0), 2);
BEGIN
  IF value = 0 THEN RETURN '[]'::jsonb; END IF;
  IF m.reference_type IN ('manual_receipt', 'csv_import') AND m.quantity > 0 THEN
    RETURN jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account(m.tenant_id, '2050'), 'debit', value, 'credit', 0, 'memo', 'Mal ehtiyatı'),
      jsonb_build_object('account_id', private.ledger_account(m.tenant_id, '3000'), 'debit', 0, 'credit', value,
        'memo', CASE WHEN m.reference_type = 'csv_import' THEN 'Başlanğıc qalıq' ELSE 'Təchizatçısız mədaxil' END));
  ELSIF m.reference_type = 'manual_adjustment' AND m.quantity > 0 THEN
    RETURN jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account(m.tenant_id, '2050'), 'debit', value, 'credit', 0, 'memo', 'Mal ehtiyatı'),
      jsonb_build_object('account_id', private.ledger_account(m.tenant_id, '4900'), 'debit', 0, 'credit', value, 'memo', 'Sayım artıqlığı'));
  ELSIF m.reference_type = 'manual_adjustment' AND m.quantity < 0 THEN
    RETURN jsonb_build_array(
      jsonb_build_object('account_id', private.ledger_account(m.tenant_id, '6300'), 'debit', value, 'credit', 0, 'memo', 'Sayım əskikliyi'),
      jsonb_build_object('account_id', private.ledger_account(m.tenant_id, '2050'), 'debit', 0, 'credit', value, 'memo', 'Mal ehtiyatı'));
  END IF;
  RETURN '[]'::jsonb;
END;
$$;

CREATE OR REPLACE FUNCTION private.stock_movement_gl_description(m public.stock_movements)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE m.reference_type
    WHEN 'csv_import' THEN 'Anbar qalığının idxalı'
    WHEN 'manual_adjustment' THEN 'Sayım düzəlişi'
    ELSE 'Anbara mədaxil' END
$$;

CREATE OR REPLACE FUNCTION private.post_stock_movement_gl()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.post_ledger_lines(NEW.tenant_id, (coalesce(NEW.created_at, now()) AT TIME ZONE 'Asia/Baku')::date,
    NEW.note, private.stock_movement_gl_description(NEW),
    CASE WHEN NEW.reference_type = 'manual_adjustment' THEN 'stock_adjustment' ELSE 'stock_receipt' END, NEW.id,
    private.stock_movement_gl_lines(NEW));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_stock_movement_gl ON public.stock_movements;
CREATE TRIGGER trg_post_stock_movement_gl
  AFTER INSERT ON public.stock_movements
  FOR EACH ROW WHEN (NEW.reference_type IN ('manual_receipt', 'csv_import', 'manual_adjustment'))
  EXECUTE FUNCTION private.post_stock_movement_gl();

REVOKE ALL ON FUNCTION private.stock_movement_gl_lines(public.stock_movements) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.stock_movement_gl_description(public.stock_movements) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.post_stock_movement_gl() FROM PUBLIC, anon, authenticated;

-- Low-stock risk rows are valued at cost.
DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('public.report_risk_rows(uuid,integer)'::regprocedure) INTO definition;
  IF position('* coalesce(p.price,0),' IN definition) = 0 THEN
    RAISE EXCEPTION 'report_risk_rows stock valuation not found';
  END IF;
  EXECUTE replace(definition, '* coalesce(p.price,0),', '* coalesce(nullif(sb.avg_cost,0), p.cost_price, 0),');
END $$;

-- Kassa note of a credit instalment payment in Azerbaijani.
DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('public.post_credit_payment(uuid,uuid,text,numeric,numeric,uuid,text,text)'::regprocedure) INTO definition;
  IF position(''' credit payment''' IN definition) = 0 THEN
    RAISE EXCEPTION 'post_credit_payment note not found';
  END IF;
  EXECUTE replace(definition, ''' credit payment''', ''' kredit ödənişi''');
END $$;

-- History: post the movements above once, in the order they happened, outside locked periods,
-- and rename earlier credit payment notes (one row at a time, so a guarded row is left as it was).
DO $$
DECLARE
  movement public.stock_movements%rowtype;
  tx record;
  entry_date date;
  posted_count integer := 0;
  skipped_locked integer := 0;
  renamed integer := 0;
  untyped integer;
BEGIN
  FOR movement IN SELECT * FROM public.stock_movements
      WHERE reference_type IN ('manual_receipt', 'csv_import', 'manual_adjustment') ORDER BY created_at, id LOOP
    IF EXISTS (SELECT 1 FROM public.journal_entries WHERE source_type IN ('stock_receipt', 'stock_adjustment') AND source_id = movement.id) THEN
      CONTINUE;
    END IF;
    entry_date := (coalesce(movement.created_at, now()) AT TIME ZONE 'Asia/Baku')::date;
    IF private.accounting_date_locked(movement.tenant_id, entry_date) THEN skipped_locked := skipped_locked + 1; CONTINUE; END IF;
    IF private.post_ledger_lines(movement.tenant_id, entry_date, movement.note, private.stock_movement_gl_description(movement),
        CASE WHEN movement.reference_type = 'manual_adjustment' THEN 'stock_adjustment' ELSE 'stock_receipt' END, movement.id,
        private.stock_movement_gl_lines(movement)) IS NOT NULL THEN
      posted_count := posted_count + 1;
    END IF;
  END LOOP;

  FOR tx IN SELECT id, description FROM public.cash_transactions
      WHERE category = 'credit_payment' AND description LIKE '% credit payment' LOOP
    BEGIN
      UPDATE public.cash_transactions SET description = left(tx.description, length(tx.description) - length(' credit payment')) || ' kredit ödənişi'
        WHERE id = tx.id;
      renamed := renamed + 1;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;

  SELECT count(*) INTO untyped FROM public.stock_movements WHERE movement_type = 'receipt' AND reference_type IS NULL;
  RAISE NOTICE 'inventory ledger: % entries posted, % skipped in locked periods, % untyped receipts left unposted, % credit payment notes renamed',
    posted_count, skipped_locked, untyped, renamed;
END $$;

NOTIFY pgrst, 'reload schema';
