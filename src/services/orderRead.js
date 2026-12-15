import { supabase } from '../integrations/supabase/client';

async function readPages(query, limit, isCurrent) {
  const rows = [];
  while (isCurrent() && rows.length < limit) {
    const end = Math.min(rows.length + 499, limit - 1);
    const requested = end - rows.length + 1;
    const { data, count, error } = await query().range(rows.length, end);
    if (!isCurrent()) return null;
    if (error) throw error;
    rows.push(...(data || []));
    if (!data?.length || (Number.isInteger(count) ? rows.length >= count : data.length < requested)) break;
  }
  return isCurrent() ? rows : null;
}

const ORDER_COLUMNS = '*, customer:customers(id,name), items:order_items(*), reservations:stock_reservations(warehouse_id,status)';

export function readOrderPage(tenantId, limit, isCurrent) {
  return readPages(() => supabase.from('orders')
    .select(ORDER_COLUMNS, { count: 'exact' })
    .eq('tenant_id', tenantId).neq('status', 'cancelled')
    .order('order_date', { ascending: false }).order('created_at', { ascending: false }).order('id'), limit, isCurrent);
}

export async function readOrderById(tenantId, orderId, isCurrent) {
  const { data, error } = await supabase.from('orders')
    .select(ORDER_COLUMNS)
    .eq('tenant_id', tenantId).eq('id', orderId).maybeSingle();
  if (!isCurrent()) return null;
  if (error) throw error;
  return data;
}

// Characters that would break a PostgREST or()/ilike filter are dropped from the typed search text.
export const orderSearchText = (value) => String(value || '').replace(/[%*,()"'\\]/g, ' ').replace(/\s+/g, ' ').trim();

// Satışlar searched only the newest 200 loaded sales, and cancelled sales were never loaded. With a search text, a date
// or the cancelled filter the page asks the database: number or customer name, order date range, status scope.
export async function searchOrders(tenantId, { q = '', from = '', to = '', status = 'active', limit = 200 } = {}, isCurrent) {
  const text = orderSearchText(q);
  let customerIds = [];
  if (text) {
    const { data, error } = await supabase.from('customers').select('id')
      .eq('tenant_id', tenantId).ilike('name', `%${text}%`).limit(200);
    if (!isCurrent()) return null;
    if (error) throw error;
    customerIds = (data || []).map((row) => row.id);
  }
  return readPages(() => {
    let query = supabase.from('orders').select(ORDER_COLUMNS, { count: 'exact' }).eq('tenant_id', tenantId);
    if (status === 'cancelled') query = query.eq('status', 'cancelled');
    else if (status !== 'all') query = query.neq('status', 'cancelled');
    if (from) query = query.gte('order_date', from);
    if (to) query = query.lte('order_date', to);
    if (text) {
      query = customerIds.length
        ? query.or(`order_no.ilike.*${text}*,customer_id.in.(${customerIds.join(',')})`)
        : query.ilike('order_no', `%${text}%`);
    }
    return query.order('order_date', { ascending: false }).order('created_at', { ascending: false }).order('id');
  }, limit, isCurrent);
}

// Credits brought over from another system (import_opening_balances) have no sale order, so the order read
// above never reaches them; they are read on their own and shown next to the sale credits.
export function readOpeningCredits(tenantId, isCurrent) {
  return readPages(() => supabase.from('credit_contracts')
    .select('id,customer_id,contract_no,principal,initial_payment,required_initial,term_months,start_date,status,created_at,customer:customers(id,name,fin),installments:credit_installments(id,installment_no,due_date,principal_due,principal_paid,penalty_due,penalty_paid,status),payments:credit_payments(id,paid_at,amount,principal_amount,penalty_amount,reversed_at)', { count: 'exact' })
    .eq('tenant_id', tenantId).is('order_id', null).neq('status', 'cancelled')
    .order('created_at', { ascending: false }).order('id'), Infinity, isCurrent);
}

export async function readOrderRelations(tenantId, orderIds, isCurrent) {
  if (!orderIds.length) return { credits: [], bonuses: [], deliveries: [], deliveryError: null };
  const query = (table, columns) => supabase.from(table).select(columns, { count: 'exact' })
    .eq('tenant_id', tenantId).in('order_id', orderIds);
  const credits = await readPages(() => query('credit_contracts',
    'id,order_id,contract_no,principal,initial_payment,required_initial,term_months,start_date,status,created_at,installments:credit_installments(id,installment_no,due_date,principal_due,principal_paid,penalty_due,penalty_paid,status),payments:credit_payments(id,paid_at,amount,principal_amount,penalty_amount,reversed_at)').order('id'), Infinity, isCurrent);
  if (!isCurrent()) return null;
  const bonuses = await readPages(() => query('order_bonus_assignments',
    'id,order_id,seller_name,rate,position,effective_from,effective_to')
    .is('effective_to', null).order('effective_from', { ascending: false }).order('position').order('created_at').order('id'), Infinity, isCurrent);
  if (!isCurrent()) return null;
  // A sales-only role may legitimately lack delivery access. Financial links may not be omitted.
  let deliveries = [], deliveryError = null;
  try { deliveries = await readPages(() => query('deliveries', '*').order('id'), Infinity, isCurrent); }
  catch (error) { deliveryError = error; }
  return isCurrent() ? { credits, bonuses, deliveries, deliveryError } : null;
}
