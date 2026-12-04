-- One-time reconciliation of 2050 Mal ehtiyatları with the stock on hand.
--
-- 20261204090000 posts manual receipts, the CSV import and count corrections, but the live tenant's stock
-- came from purchasing receipts made before purchasing posted to the ledger and from count corrections
-- saved without a source type. Neither has a journal entry, so the balance sheet still showed 2050 at 0 ₼
-- while the Anbar page valued the stock at 25.391,80 ₼ (on hand × average cost).
--
-- For each tenant, the difference between the stock value and the 2050 balance is posted once, dated
-- today, against 3000 Nizamnamə kapitalı:
--   stock above the ledger -> Dr 2050 / Cr 3000
--   stock below the ledger -> Dr 3000 / Cr 2050
-- A tenant whose current period is locked is skipped and reported. Running it again posts nothing,
-- because the difference is then zero. Stock of archived products counts too: it is still an asset.

DO $$
DECLARE
  t record;
  entry_date date := (now() AT TIME ZONE 'Asia/Baku')::date;
  diff numeric;
  posted_count integer := 0;
  skipped_locked integer := 0;
BEGIN
  FOR t IN
    SELECT tenant_id, round(sum(coalesce(on_hand, 0) * coalesce(avg_cost, 0)), 2) AS stock_value
      FROM public.stock_balances GROUP BY tenant_id
  LOOP
    SELECT round(t.stock_value - coalesce(sum(l.debit - l.credit), 0), 2) INTO diff
      FROM public.journal_lines l
      JOIN public.journal_entries e ON e.id = l.entry_id
      JOIN public.chart_of_accounts a ON a.id = l.account_id
     WHERE e.tenant_id = t.tenant_id AND e.posted AND a.tenant_id = t.tenant_id AND a.code = '2050';
    IF diff = 0 THEN CONTINUE; END IF;
    IF private.accounting_date_locked(t.tenant_id, entry_date) THEN
      skipped_locked := skipped_locked + 1;
      RAISE NOTICE 'inventory reconciliation: tenant % skipped (period locked), difference %', t.tenant_id, diff;
      CONTINUE;
    END IF;
    PERFORM private.post_ledger_lines(t.tenant_id, entry_date, 'Anbar tutuşdurması',
      'Anbar qalığının mühasibatla tutuşdurulması', 'inventory_reconciliation', t.tenant_id,
      jsonb_build_array(
        jsonb_build_object('account_id', private.ledger_account(t.tenant_id, CASE WHEN diff > 0 THEN '2050' ELSE '3000' END),
          'debit', abs(diff), 'credit', 0, 'memo', CASE WHEN diff > 0 THEN 'Mal ehtiyatı' ELSE 'Kapital' END),
        jsonb_build_object('account_id', private.ledger_account(t.tenant_id, CASE WHEN diff > 0 THEN '3000' ELSE '2050' END),
          'debit', 0, 'credit', abs(diff), 'memo', CASE WHEN diff > 0 THEN 'Kapital' ELSE 'Mal ehtiyatı' END)));
    posted_count := posted_count + 1;
  END LOOP;
  RAISE NOTICE 'inventory reconciliation: % tenants posted, % skipped in locked periods', posted_count, skipped_locked;
END $$;
