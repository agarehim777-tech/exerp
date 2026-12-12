import { useEffect, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';

/**
 * The customer's open amount from documents (unpaid sales without a credit contract plus unpaid principal of
 * active credit contracts), with the credit limit and what is left of it (customer_credit_exposure).
 * Returns null while loading, for no customer, or when the read fails: the limit is advisory, so a failed read
 * only hides the figures.
 * @param {string | null | undefined} tenantId
 * @param {string | null | undefined} customerId
 * @param {unknown} [refreshKey] re-read when it changes (for example after the limit is saved)
 * @returns {{ credit_limit: number, exposure: number, available: number | null } | null}
 */
export function useCustomerCreditExposure(tenantId, customerId, refreshKey) {
  const [value, setValue] = useState(/** @type {{ credit_limit: number, exposure: number, available: number | null } | null} */ (null));
  useEffect(() => {
    let active = true;
    setValue(null);
    if (!tenantId || !customerId) return undefined;
    Promise.resolve()
      .then(() => supabase.rpc('customer_credit_exposure', { _tenant_id: tenantId, _customer_id: customerId }))
      .then((result) => {
        const data = /** @type {any} */ (result?.data);
        if (!active || result?.error || !data) return;
        setValue({
          credit_limit: Number(data.credit_limit) || 0,
          exposure: Number(data.exposure) || 0,
          available: data.available === null || data.available === undefined ? null : Number(data.available),
        });
      })
      .catch(() => {});
    return () => { active = false; };
  }, [tenantId, customerId, refreshKey]);
  return value;
}
