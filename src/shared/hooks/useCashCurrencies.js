import { useEffect, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';

/**
 * Currencies of the company's active cash accounts, for forms that show a currency only when there is one
 * other than AZN (see currencyChoices).
 * @param {string | null | undefined} tenantId
 * @returns {string[]}
 */
export function useCashCurrencies(tenantId) {
  const [currencies, setCurrencies] = useState(/** @type {string[]} */ ([]));
  useEffect(() => {
    if (!tenantId) { setCurrencies([]); return undefined; }
    let alive = true;
    supabase.from('cash_accounts').select('currency').eq('tenant_id', tenantId).eq('is_active', true)
      .then(({ data, error }) => {
        if (alive && !error) setCurrencies((data || []).map((row) => String(row.currency || 'AZN').toUpperCase()));
      });
    return () => { alive = false; };
  }, [tenantId]);
  return currencies;
}
