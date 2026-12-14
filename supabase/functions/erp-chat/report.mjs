const REPORT_MODULES = {
  customers: ['crm'],
  orders: ['sales'],
  turnover: ['sales'],
  topCustomers: ['sales', 'crm'],
  lowStock: ['warehouse'],
};

const HELP = 'Hesabat rejimi (OpenAI tələb olunmur). Dəstəklənən sorğular: müştəri sayı, son sifarişlər, bu ayın dövriyyəsi, son 30 günün AZN üzrə top 5 müştərisi və az qalan məhsullar.';

export function reportIntent(messages) {
  const last = Array.isArray(messages) ? messages.at(-1) : null;
  if (last?.role !== 'user' || !Array.isArray(last.parts)) return null;
  const input = last.parts.filter(part => part?.type === 'text').map(part => part.text).join(' ');
  if (input.length > 250) return null;
  const text = input.replaceAll('İ', 'i').replaceAll('I', 'ı').toLowerCase()
    .trim().replace(/[?!.]+$/u, '').replace(/\s+/gu, ' ').trim();
  if (/^(bu ay(?:ın)? dövriyyəsi|bu ay dövriyyə(?: nə qədərdir)?|dövriyyə)$/u.test(text)) return 'turnover';
  if (/^(son(?: 10)? sifariş(?:lər|i|ləri)(?: (?:ver|göstər))?)$/u.test(text)) return 'orders';
  if (/^(?:cəmi )?neçə müştərimiz var$|^müştəri sayı$/u.test(text)) return 'customers';
  if (/^(az qalan məhsullar(?:ı göstər)?|aşağı stok|minimum stok)$/u.test(text)) return 'lowStock';
  if (/^(top 5 müştəri|ən çox alıb-verən 5 müştəri kimdir|son 30 günün azn üzrə top 5 müştərisi)$/u.test(text)) return 'topCustomers';
  return null;
}

function checked(result) {
  if (result.error) throw result.error;
  return result;
}

function money(value, currency) {
  const code = /^[A-Z]{3}$/.test(currency ?? '') ? currency : 'AZN';
  return `${new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} ${code === 'AZN' ? '₼' : code}`;
}

const plain = value => String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/[\\`*_{}\[\]<>]/g, '\\$&');
const list = (title, lines) => `${title}\n\n${lines.map(line => `- ${line}`).join('\n')}`;

export async function runReport(client, tenantId, userId, messages, now = new Date()) {
  const intent = reportIntent(messages);
  const member = checked(await client.from('tenant_members').select('role')
    .eq('tenant_id', tenantId).eq('user_id', userId).maybeSingle()).data;
  if (!member?.role) return { status: 403, code: 'TENANT_FORBIDDEN', text: 'Bu şirkətə giriş icazəniz yoxdur.' };

  const modules = ['assistant', ...(REPORT_MODULES[intent] ?? [])];
  const [permissionResult, moduleResult] = await Promise.all([
    client.from('role_permissions').select('module').eq('role', member.role).eq('can_view', true).in('module', modules),
    client.from('tenant_modules').select('module').eq('tenant_id', tenantId),
  ]);
  const allowed = new Set(checked(permissionResult).data?.map(row => row.module));
  const enabled = new Set(checked(moduleResult).data?.map(row => row.module));
  if (!modules.every(module => allowed.has(module) && (!enabled.size || enabled.has(module)))) {
    return { status: 403, code: 'REPORT_FORBIDDEN', text: 'Bu hesabla həmin hesabata baxmaq icazəniz yoxdur.' };
  }
  if (!intent) return { status: 200, text: HELP };

  const scoped = (table, columns, options) => client.from(table).select(columns, options).eq('tenant_id', tenantId);
  let text;
  if (intent === 'customers') {
    const { count } = checked(await scoped('customers', 'id', { count: 'exact', head: true }).is('archived_at', null));
    if (typeof count !== 'number') throw new Error('Missing customer count');
    text = `Aktiv müştəri sayı: ${count}.`;
  } else if (intent === 'orders') {
    const { data } = checked(await scoped('orders', 'order_no,order_date,total,currency')
      .neq('status', 'cancelled').order('order_date', { ascending: false }).order('id', { ascending: false }).limit(10));
    text = data?.length ? list('Son 10 sifariş (ləğv edilənlər xaric):', data.map(row =>
      `${plain(row.order_no)} · ${plain(row.order_date)} · ${money(row.total, row.currency)}`)) : 'Sifariş tapılmadı.';
  } else if (intent === 'lowStock') {
    const rows = [];
    const pageSize = 250;
    for (let offset = 0; rows.length < 10; offset += pageSize) {
      const { data, count } = checked(await scoped('stock_balances',
        'warehouse_id,on_hand,reserved,problem_qty,minimum_level,warehouse:warehouses!inner(name),product:products!inner(name,minimum_stock)', { count: 'exact' })
        .eq('product.tenant_id', tenantId).eq('product.is_active', true).eq('warehouse.tenant_id', tenantId)
        .order('warehouse_id').order('product_id').range(offset, offset + pageSize - 1));
      if (typeof count !== 'number' || (!data?.length && offset < count)) throw new Error('Incomplete stock report');
      for (const row of data ?? []) {
        const available = Number(row.on_hand ?? 0) - Number(row.reserved ?? 0) - Number(row.problem_qty ?? 0);
        const minimum = Math.max(Number(row.minimum_level ?? 0), Number(row.product.minimum_stock ?? 0));
        if (available <= minimum) rows.push(`${plain(row.product.name)} · ${plain(row.warehouse.name)}: ${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 4 }).format(available)} (minimum ${minimum})`);
      }
      if (offset + (data?.length ?? 0) >= count) break;
    }
    text = rows.length ? list('Az qalan məhsullar (anbar üzrə, ən çox 10 nəticə):', rows.slice(0, 10)) : 'Minimum səviyyədə və ya ondan aşağı qalıq tapılmadı.';
  } else {
    const baku = now.getTime() + 4 * 3600000;
    const to = new Date(baku).toISOString().slice(0, 10);
    const from = intent === 'turnover' ? `${to.slice(0, 7)}-01` : new Date(baku - 29 * 86400000).toISOString().slice(0, 10);
    const { data } = checked(await client.rpc('sales_dashboard', { _tenant: tenantId, _from: from, _to: to }));
    if (intent === 'turnover') {
      if (!Array.isArray(data?.revenue_by_currency)) throw new Error('Missing currency totals');
      text = data.revenue_by_currency.length ? list(`Satış dövriyyəsi (${from} – ${to}):`, data.revenue_by_currency.map(row => money(row.amount, row.currency)))
        : `Bu ay ləğv edilməmiş satış yoxdur (${from} – ${to}).`;
    } else {
      if (!Array.isArray(data?.top_customers)) throw new Error('Missing customer ranking');
      const leaders = data.top_customers.slice(0, 5);
      // The shared sales RPC joins on customer ID, so recheck the customer tenant before reporting names.
      const names = leaders.length ? checked(await scoped('customers', 'id,name').in('id', leaders.map(row => row.id))).data : [];
      const visible = new Map((names ?? []).map(row => [row.id, row.name]));
      const lines = leaders.filter(row => visible.has(row.id)).map(row => `${plain(visible.get(row.id))} · ${money(row.amount, 'AZN')}`);
      text = lines.length ? list(`Son 30 günün top 5 müştərisi (yalnız AZN, ${from} – ${to}):`, lines)
        : 'Son 30 gündə AZN ilə satış üzrə müştəri tapılmadı.';
    }
  }
  return { status: 200, text: `Hesabat rejimi · ${text}` };
}
