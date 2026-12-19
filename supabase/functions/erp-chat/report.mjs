const REPORT_MODULES = {
  customers: ['crm'],
  orders: ['sales'],
  openOrders: ['sales'],
  turnover: ['sales'],
  todaySales: ['sales'],
  topCustomers: ['sales', 'crm'],
  topProducts: ['sales', 'warehouse'],
  lowStock: ['warehouse'],
  receivables: ['finance'],
  payables: ['finance'],
};

export const REPORT_EXAMPLES = [
  'Bu ay dövriyyə nə qədərdir?',
  'Bu gün nə qədər satış olub?',
  'Ən çox satılan məhsullar',
  'Top 5 müştəri',
  'Kim bizə borcludur?',
  'Təchizatçılara nə qədər borcumuz var?',
  'Açıq sifarişlər',
  'Son sifarişlər',
  'Az qalan məhsullar',
  'Neçə müştərimiz var?',
];

const HELP = `Bu sualı hələ başa düşmürəm. Köməkçi hazır hesabatlardan cavab verir, məsələn:\n\n${REPORT_EXAMPLES.map(line => `- ${line}`).join('\n')}`;

// Recognises a question by its key words, not by one exact sentence. It only reads: anything that asks
// to change data, or asks about a past period the reports do not cover, falls through to the help text.
export function reportIntent(messages) {
  const last = Array.isArray(messages) ? messages.at(-1) : null;
  if (last?.role !== 'user' || !Array.isArray(last.parts)) return null;
  const input = last.parts.filter(part => part?.type === 'text').map(part => part.text).join(' ');
  if (input.length > 250) return null;
  const text = ` ${input.replaceAll('İ', 'i').replaceAll('I', 'ı').toLowerCase()
    .replace(/[?!.,;:()"«»]+/gu, ' ').replace(/\s+/gu, ' ').trim()} `;
  const has = pattern => pattern.test(text);

  if (has(/ (sil|silin|dəyiş|yarat|əlavə et|ləğv et|yenilə|redaktə)/u)) return null;
  if (has(/keçən|ötən|dünən|srağagün|keçmiş|\d{4}|ilin|illik/u)) return null;

  const product = has(/məhsul| mal(?:lar|ları|ı)? |əşya|artikul/u);
  const customer = has(/müştəri|alıcı/u);
  const order = has(/sifariş/u);
  const sales = has(/satış|satıl|satdıq|satmış|satıb/u);
  const most = has(/ən çox|ən yaxşı|ən böyük|ən populyar| top |lider|ilk 5|5 ən/u);

  if (has(/ (bu gün|bugün|bugünkü|bu günkü)/u) && (sales || order || has(/dövriyyə|gəlir/u))) return 'todaySales';
  if (has(/kreditor|təchizatçı|tədarükçü|satıcılara|borcumuz|ödəməliyik/u)) return 'payables';
  if (has(/debitor|borc|ödənilməmiş|ödəməyib|ödəməyən|ödəməmiş|alacaq/u)) return 'receivables';
  if (order && has(/açıq|gözləyən|çatdırılmamış|tamamlanmamış|bitməmiş|icrada/u)) return 'openOrders';
  if (has(/az qal|bitir|bitmək|aşağı stok|minimum|tükən|qalığı az/u) && (product || has(/stok|qalıq/u))) return 'lowStock';
  if (product && (most || sales)) return 'topProducts';
  if (customer && (most || has(/alıb-verən|çox alan|çox alış/u))) return 'topCustomers';
  if (customer && has(/neçə|say|cəmi/u)) return 'customers';
  if (has(/dövriyyə|gəlir|satış həcmi/u) || (sales && has(/bu ay|nə qədər|cəmi/u))) return 'turnover';
  if (order) return 'orders';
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
  } else if (intent === 'receivables' || intent === 'payables') {
    const { data } = checked(await client.rpc('receivable_ledger_snapshot', { _tenant_id: tenantId }));
    if (!Array.isArray(data?.items)) throw new Error('Missing receivable ledger');
    const type = intent === 'receivables' ? 'Debitor' : 'Kreditor';
    const today = new Date(now.getTime() + 4 * 3600000).toISOString().slice(0, 10);
    const items = data.items.filter(item => item?.type === type && Number(item.amount) > 0);
    const totals = new Map();
    const parties = new Map();
    let overdue = 0;
    for (const item of items) {
      const currency = /^[A-Z]{3}$/.test(item.currency ?? '') ? item.currency : 'AZN';
      totals.set(currency, (totals.get(currency) ?? 0) + Number(item.amount));
      const key = `${item.party}\u0000${currency}`;
      parties.set(key, { party: item.party, currency, amount: (parties.get(key)?.amount ?? 0) + Number(item.amount) });
      if (item.due_date && String(item.due_date) < today) overdue += 1;
    }
    if (!items.length) {
      text = intent === 'receivables' ? 'Açıq debitor borcu yoxdur.' : 'Təchizatçılara açıq borc yoxdur.';
    } else {
      const title = intent === 'receivables' ? 'Bizə borclu olanlar' : 'Təchizatçılara borcumuz';
      const top = [...parties.values()].sort((a, b) => b.amount - a.amount).slice(0, 5)
        .map(row => `${plain(row.party)} · ${money(row.amount, row.currency)}`);
      const sum = [...totals].map(([currency, amount]) => money(amount, currency)).join(', ');
      text = list(`${title}: cəmi ${sum} (${items.length} sənəd, ${overdue} vaxtı keçmiş). Ən böyük 5:`, top);
    }
  } else {
    const baku = now.getTime() + 4 * 3600000;
    const to = new Date(baku).toISOString().slice(0, 10);
    const from = intent === 'turnover' ? `${to.slice(0, 7)}-01`
      : intent === 'todaySales' || intent === 'openOrders' ? to
      : new Date(baku - 29 * 86400000).toISOString().slice(0, 10);
    const { data } = checked(await client.rpc('sales_dashboard', { _tenant: tenantId, _from: from, _to: to }));
    if (intent === 'openOrders') {
      if (typeof data?.open_orders !== 'number') throw new Error('Missing open orders');
      text = `Açıq sifarişlər (çatdırılmamış və ləğv edilməmiş): ${data.open_orders}.`;
    } else if (intent === 'todaySales') {
      if (!Array.isArray(data?.revenue_by_currency)) throw new Error('Missing currency totals');
      const count = data.revenue_by_currency.reduce((sum, row) => sum + Number(row.count ?? 0), 0);
      text = data.revenue_by_currency.length ? list(`Bu günün satışı (${to}, ${count} sifariş):`, data.revenue_by_currency.map(row => money(row.amount, row.currency)))
        : `Bu gün ləğv edilməmiş satış yoxdur (${to}).`;
    } else if (intent === 'topProducts') {
      if (!Array.isArray(data?.top_products)) throw new Error('Missing product ranking');
      const leaders = data.top_products.slice(0, 5);
      // As for customers: recheck the product tenant before showing names from the shared RPC.
      const names = leaders.length ? checked(await scoped('products', 'id,name').in('id', leaders.map(row => row.id))).data : [];
      const visible = new Map((names ?? []).map(row => [row.id, row.name]));
      const qty = value => new Intl.NumberFormat('de-DE', { maximumFractionDigits: 4 }).format(Number(value ?? 0));
      const lines = leaders.filter(row => visible.has(row.id)).map(row => `${plain(visible.get(row.id))} · ${qty(row.qty)} ədəd · ${money(row.amount, 'AZN')}`);
      text = lines.length ? list(`Son 30 günün ən çox satılan 5 məhsulu (məbləğə görə, yalnız AZN, ${from} – ${to}):`, lines)
        : 'Son 30 gündə AZN ilə məhsul satışı tapılmadı.';
    } else if (intent === 'turnover') {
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
