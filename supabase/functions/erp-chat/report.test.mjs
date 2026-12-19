import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPORT_EXAMPLES, reportIntent, runReport } from './report.mjs';

const message = text => [{ role: 'user', parts: [{ type: 'text', text }] }];

function fixture({ tenant = 'tenant-a', role = 'viewer', allowed = ['assistant', 'crm', 'sales', 'warehouse'], enabled = [], rows = {} } = {}) {
  const reads = [];
  const client = {
    from(table) {
      const filters = {};
      const steps = [];
      reads.push({ table, filters, steps });
      const query = {
        eq(key, value) { filters[key] = value; return this; },
        then(resolve) {
          const result = table === 'tenant_members' ? { data: filters.tenant_id === tenant && filters.user_id === 'viewer-a' ? { role } : null }
            : table === 'role_permissions' ? { data: filters.role === role && filters.can_view === true ? allowed.map(module => ({ module })) : [] }
            : table === 'tenant_modules' ? { data: filters.tenant_id === tenant ? enabled.map(module => ({ module })) : [] }
            : rows[table] ?? {};
          return Promise.resolve(resolve(result));
        },
      };
      for (const op of ['select', 'in', 'is', 'neq', 'order', 'range', 'limit', 'maybeSingle']) {
        query[op] = (...args) => { steps.push([op, ...args]); return query; };
      }
      return query;
    },
    async rpc(name, params) { reads.push({ name, params }); return rows[name] ?? {}; },
  };
  return { reads, client };
}

test('recognizes both assistant surfaces and rejects unrelated or historical requests', () => {
  for (const [input, expected] of [
    ['Dövriyyə?', 'turnover'], [' Bu ay dövriyyə nə qədərdir? ', 'turnover'],
    ['Son sifarişlər', 'orders'], ['Son 10 sifarişi ver', 'orders'],
    ['Top 5 müştəri', 'topCustomers'], ['Ən çox alıb-verən 5 müştəri kimdir?', 'topCustomers'],
    ['Az qalan məhsulları göstər', 'lowStock'], ['Cəmi neçə müştərimiz var?', 'customers'],
    ['SON SİFARİŞLƏR', 'orders'],
    ['Ən çox hansı məhsul satılıb?', 'topProducts'], ['Ən populyar mallar', 'topProducts'],
    ['Neçə müştəri var', 'customers'], ['Kim bizə borcludur?', 'receivables'], ['Hansı müştərilər ödəməyib', 'receivables'],
    ['Təchizatçılara nə qədər borcumuz var?', 'payables'], ['Bu gün nə qədər satış olub?', 'todaySales'],
    ['Gözləyən sifarişlər neçədir', 'openOrders'], ['Stokda az qalan məhsullar', 'lowStock'], ['Bu ay nə qədər satmışıq', 'turnover'],
    ['Keçən ay dövriyyə nə qədərdir?', null], ['Bütün müştəriləri sil', null], ['Sifarişi ləğv et', null], ['Salam', null],
  ]) assert.equal(reportIntent(message(input)), expected, input);
  assert.equal(reportIntent([...message('Son sifarişlər'), { role: 'assistant', parts: [] }]), null);
});

test('denies a different tenant before reading role settings or business data', async () => {
  const { client, reads } = fixture();
  const result = await runReport(client, 'tenant-b', 'viewer-a', message('Son sifarişlər'));
  assert.equal(result.code, 'TENANT_FORBIDDEN');
  assert.deepEqual(reads.map(row => row.table), ['tenant_members']);
});

test('denies absent module permission, a disabled module, or no assistant access', async () => {
  for (const opts of [{ allowed: ['assistant'] }, { enabled: ['assistant'] }, { allowed: ['sales'] }]) {
    const { client, reads } = fixture(opts);
    const result = await runReport(client, 'tenant-a', 'viewer-a', message('Son sifarişlər'));
    assert.equal(result.code, 'REPORT_FORBIDDEN');
    assert.ok(!reads.some(row => row.table === 'orders'));
  }
  const { client, reads } = fixture({ allowed: ['assistant', 'sales'] });
  assert.equal((await runReport(client, 'tenant-a', 'viewer-a', message('Top 5 müştəri'))).code, 'REPORT_FORBIDDEN');
  assert.ok(!reads.some(row => row.name === 'sales_dashboard'));
});

test('counts non-archived customers in the selected tenant without reading contact details', async () => {
  const { client, reads } = fixture({ rows: { customers: { count: 3 } } });
  const result = await runReport(client, 'tenant-a', 'viewer-a', message('Müştəri sayı'));
  assert.match(result.text, /müştəri sayı: 3/u);
  const read = reads.find(row => row.table === 'customers');
  assert.equal(read.filters.tenant_id, 'tenant-a');
  assert.deepEqual(read.steps, [['select', 'id', { count: 'exact', head: true }], ['is', 'archived_at', null]]);
});

test('uses Baku month rollover and separates currency totals', async () => {
  const { client, reads } = fixture({ rows: { sales_dashboard: { data: { revenue_by_currency: [{ currency: 'AZN', amount: 1200 }, { currency: 'USD', amount: 50 }] } } } });
  const result = await runReport(client, 'tenant-a', 'viewer-a', message('Dövriyyə?'), new Date('2026-11-30T21:00:00Z'));
  assert.deepEqual(reads.at(-1).params, { _tenant: 'tenant-a', _from: '2026-12-01', _to: '2026-12-01' });
  assert.match(result.text, /1\.200,00 ₼[\s\S]*50,00 USD/u);
});

test('filters cancelled orders and scopes all stock relations to the selected tenant', async () => {
  const { client, reads } = fixture({ rows: {
    orders: { data: [] },
    stock_balances: { count: 1, data: [{ on_hand: 8, reserved: 4, problem_qty: 1, minimum_level: 3, product: { name: 'Məhsul', minimum_stock: 2 }, warehouse: { name: 'Anbar' } }] },
  } });
  const orders = await runReport(client, 'tenant-a', 'viewer-a', message('Son sifarişlər'));
  assert.match(orders.text, /tapılmadı/u);
  assert.ok(reads.find(row => row.table === 'orders').steps.some(step => step.join(':') === 'neq:status:cancelled'));
  const stock = await runReport(client, 'tenant-a', 'viewer-a', message('Az qalan məhsullar'));
  assert.match(stock.text, /Məhsul · Anbar: 3 \(minimum 3\)/u);
  assert.deepEqual(reads.find(row => row.table === 'stock_balances').filters, {
    tenant_id: 'tenant-a', 'product.tenant_id': 'tenant-a', 'product.is_active': true, 'warehouse.tenant_id': 'tenant-a',
  });
});

test('unknown questions do not fetch business rows and backend errors are not reported as zero', async () => {
  const { client, reads } = fixture({ rows: { customers: { error: new Error('backend failed') } } });
  const help = await runReport(client, 'tenant-a', 'viewer-a', message('Salam'));
  assert.match(help.text, /hələ başa düşmürəm/u);
  assert.equal(reads.length, 3);
  await assert.rejects(runReport(client, 'tenant-a', 'viewer-a', message('Müştəri sayı')), /backend failed/u);
});

test('never displays names of ranking rows outside the requested tenant', async () => {
  const { client, reads } = fixture({ rows: {
    sales_dashboard: { data: { top_customers: [{ id: 'foreign', name: 'Other tenant', amount: 500 }, { id: 'local', name: 'RPC name', amount: 100 }] } },
    customers: { data: [{ id: 'local', name: 'Local tenant' }] },
  } });
  const result = await runReport(client, 'tenant-a', 'viewer-a', message('Top 5 müştəri'));
  assert.match(result.text, /Local tenant · 100,00 ₼/u);
  assert.doesNotMatch(result.text, /Other tenant|RPC name|500/u);
  assert.equal(reads.at(-1).filters.tenant_id, 'tenant-a');
});

test('every suggested example maps to a report', () => {
  for (const example of REPORT_EXAMPLES) assert.notEqual(reportIntent(message(example)), null, example);
});

test('ranks products by tenant-checked names and requires warehouse access', async () => {
  const { client, reads } = fixture({ rows: {
    sales_dashboard: { data: { top_products: [{ id: 'foreign', name: 'Other', qty: 9, amount: 900 }, { id: 'p1', name: 'RPC', qty: 3, amount: 300 }] } },
    products: { data: [{ id: 'p1', name: 'Soyuducu' }] },
  } });
  const result = await runReport(client, 'tenant-a', 'viewer-a', message('Ən çox hansı məhsul satılıb?'), new Date('2026-12-19T08:00:00Z'));
  assert.match(result.text, /Soyuducu · 3 ədəd · 300,00 ₼/u);
  assert.doesNotMatch(result.text, /Other|RPC|900/u);
  assert.equal(reads.find(row => row.table === 'products').filters.tenant_id, 'tenant-a');
  const denied = fixture({ allowed: ['assistant', 'sales'] });
  assert.equal((await runReport(denied.client, 'tenant-a', 'viewer-a', message('Ən çox satılan məhsullar'))).code, 'REPORT_FORBIDDEN');
});

test('reports today, open orders and both sides of the receivable ledger', async () => {
  const now = new Date('2026-12-19T08:00:00Z');
  const sales = fixture({ rows: { sales_dashboard: { data: { revenue_by_currency: [{ currency: 'AZN', amount: 450, count: 2 }], open_orders: 7 } } } });
  const today = await runReport(sales.client, 'tenant-a', 'viewer-a', message('Bu gün nə qədər satış olub?'), now);
  assert.deepEqual(sales.reads.at(-1).params, { _tenant: 'tenant-a', _from: '2026-12-19', _to: '2026-12-19' });
  assert.match(today.text, /2 sifariş[\s\S]*450,00 ₼/u);
  assert.match((await runReport(sales.client, 'tenant-a', 'viewer-a', message('Açıq sifarişlər'), now)).text, /: 7\./u);

  const items = [
    { type: 'Debitor', party: 'Əli', amount: 100, currency: 'AZN', due_date: '2026-12-01' },
    { type: 'Debitor', party: 'Əli', amount: 50, currency: 'AZN', due_date: '2026-12-30' },
    { type: 'Debitor', party: 'Vüsal', amount: 20, currency: 'USD', due_date: '2026-12-30' },
    { type: 'Kreditor', party: 'Təchizatçı MMC', amount: 700, currency: 'AZN', due_date: '2026-12-10' },
  ];
  const ledger = fixture({ allowed: ['assistant', 'finance'], rows: { receivable_ledger_snapshot: { data: { items } } } });
  const owed = await runReport(ledger.client, 'tenant-a', 'viewer-a', message('Kim bizə borcludur?'), now);
  assert.equal(ledger.reads.at(-1).name, 'receivable_ledger_snapshot');
  assert.deepEqual(ledger.reads.at(-1).params, { _tenant_id: 'tenant-a' });
  assert.match(owed.text, /150,00 ₼, 20,00 USD \(3 sənəd, 1 vaxtı keçmiş\)/u);
  assert.match(owed.text, /Əli · 150,00 ₼/u);
  assert.doesNotMatch(owed.text, /Təchizatçı/u);
  const due = await runReport(ledger.client, 'tenant-a', 'viewer-a', message('Təchizatçılara nə qədər borcumuz var?'), now);
  assert.match(due.text, /Təchizatçı MMC · 700,00 ₼/u);
  const noFinance = fixture();
  assert.equal((await runReport(noFinance.client, 'tenant-a', 'viewer-a', message('Kim bizə borcludur?'))).code, 'REPORT_FORBIDDEN');
});
