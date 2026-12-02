// @vitest-environment node
import { expect, it } from 'vitest';
import { auditModulePath, createAuditBackend, findNewLinkedCreditSale } from '../../scripts/supabase-audit-backend.mjs';

const tenant = '11111111-1111-4111-8111-111111111111';
const env = { E2E_SUPABASE_PROJECT_REF: 'cvjctwgdyzhijhzhhjqd', VITE_SUPABASE_URL: 'https://cvjctwgdyzhijhzhhjqd.supabase.co',
  E2E_TENANT_ID: tenant, E2E_OTHER_TENANT_ID: '22222222-2222-4222-8222-222222222222',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'test-public-key', E2E_USER_EMAIL: 'test@example.invalid', E2E_USER_PASSWORD: 'test-only' };
const response = (value) => new Response(JSON.stringify(value), { status: 200 });

it('reads durable webhook receipts with their actual primary key rather than a nonexistent id',async () => {
  const urls=[];
  const backend = await createAuditBackend(env,async url => {
    const parsed=new URL(url); urls.push(parsed);
    if (parsed.pathname.includes('/auth/')) return response({ access_token:'test',user:{ id:tenant } });
    if (parsed.pathname.endsWith('/tenant_members')) return response([{ user_id:tenant,role:'admin' }]);
    if (parsed.pathname.endsWith('/erp_runtime_capabilities')) return response({ schema_version:3 });
    if (parsed.pathname.endsWith('/webhook_receipts')) return response([{ dispatch_id:'dispatch-a',payload_hash:'a'.repeat(64) }]);
    return response([]);
  });
  const receipts=await backend.readCanonical('webhook_receipts','*','&dispatch_id=eq.dispatch-a');
  expect(receipts).toHaveLength(1);
  expect(urls.find(url => url.pathname.endsWith('/webhook_receipts')).searchParams.get('order')).toBe('dispatch_id.asc');
});

it('uses exact REST counts and actual row offsets when the server caps a 500-row request at 100',async () => {
  const offsets=[];
  const backend=await createAuditBackend(env,async (url,options) => {
    const parsed=new URL(url);
    if (parsed.pathname.includes('/auth/')) return response({ access_token:'test',user:{ id:tenant } });
    if (parsed.pathname.endsWith('/tenant_members')) return response([{ user_id:tenant,role:'admin' }]);
    if (parsed.pathname.endsWith('/erp_runtime_capabilities')) return response({ schema_version:3 });
    const offset=Number(parsed.searchParams.get('offset')); offsets.push(offset);
    expect(options.headers.prefer).toBe('count=exact');
    const rows=Array.from({ length:Math.min(100,225-offset) },(_,i) => ({ id:offset+i }));
    return new Response(JSON.stringify(rows),{ status:200,headers:{ 'content-range':`${offset}-${offset+rows.length-1}/225` } });
  });
  expect(await backend.readCanonical('products')).toHaveLength(225);
  expect(offsets).toEqual([0,100,200]);
});

it('narrows fixture reads and paginates composite stock identities with a stable order', async () => {
  const urls = [];
  const backend = await createAuditBackend(env, async url => {
    const parsed = new URL(url); urls.push(parsed);
    const path = parsed.pathname;
    if (path.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
    if (path.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (path.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (path.endsWith('/stock_balances') && parsed.searchParams.get('offset') === '0') return response(Array.from({length:500},(_,i)=>({ warehouse_id: 'warehouse', product_id: String(i), on_hand: 1 })));
    return response([]);
  });
  urls.length = 0;
  await backend.readState({ scope: 'sales', customerId: 'customer', warehouseId: 'warehouse' });
  expect(urls.some(url => /cashbook|snapshot|expense|collection|purchase/.test(url.pathname))).toBe(false);
  for (const url of urls.filter(url => /customers|orders|credit_contracts/.test(url.pathname))) {
    expect(url.searchParams.get(url.pathname.endsWith('/customers') ? 'id' : 'customer_id')).toBe('eq.customer');
    expect(url.searchParams.get('tenant_id')).toBe(`eq.${tenant}`);
  }
  const balances = urls.filter(url => url.pathname.endsWith('/stock_balances'));
  for (const url of urls.filter(url => /credit_installments|credit_payments/.test(url.pathname))) {
    expect(url.searchParams.get('select')).toContain('credit:credit_contracts!inner(customer_id,tenant_id)');
    expect(url.searchParams.get('credit.customer_id')).toBe('eq.customer');
    expect(url.searchParams.get('credit.tenant_id')).toBe(`eq.${tenant}`);
    expect(url.searchParams.get('tenant_id')).toBe(`eq.${tenant}`);
  }
  expect(balances.map(url => url.searchParams.get('offset'))).toEqual(['0','500']);
  expect(balances.every(url => url.searchParams.get('order') === 'warehouse_id.asc,product_id.asc')).toBe(true);
  expect(balances.every(url => url.searchParams.get('warehouse_id') === 'eq.warehouse')).toBe(true);
  urls.length = 0;
  await backend.readCollections(['employees','departments']);
  expect(urls.map(url => url.pathname.split('/').pop())).toEqual(['employees', 'hr_departments']);
  expect(urls.every(url => url.searchParams.get('tenant_id') === `eq.${tenant}`)).toBe(true);
  urls.length = 0;
  await backend.readCollections(['employees'], { name: 'QA & Seller' });
  expect(urls[0].pathname.endsWith('/employees')).toBe(true);
  expect(urls[0].searchParams.get('full_name')).toBe('eq.QA & Seller');
  expect(urls[0].searchParams.get('tenant_id')).toBe(`eq.${tenant}`);
  expect(urls[0].searchParams.get('order')).toBe('sort_position.asc,record_key.asc');
  await expect(backend.readCollections(['employees'], { name: {} })).rejects.toThrow('NAME_INVALID');
  await expect(backend.readCollections(['employees)&tenant_id=eq.foreign'])).rejects.toThrow('COLLECTION');
  await expect(backend.readState({ scope: 'unknown' })).rejects.toThrow('SCOPE');
  urls.length = 0;
  await backend.readState({ scope: 'hr' });
  expect(urls.every(url => /snapshot|employees|hr_|business_contracts|support_tickets|message_threads|_records|notification_send_log|knowledge_base_articles|tax_calendar_entries|api_webhook_logs|audit_events|expenses/.test(url.pathname))).toBe(true);
  expect(urls.some(url => url.pathname.endsWith('/tenant_collection_records'))).toBe(false);
  expect(urls.map(url => url.pathname.split('/').pop())).toEqual(expect.arrayContaining(
    ['employees', 'hr_departments', 'hr_leave_requests', 'hr_vacancies', 'business_contracts', 'support_tickets', 'message_threads']));
  expect(urls.find(url => url.pathname.endsWith('/audit_events')).searchParams.get('module'))
    .toBe('in.(HR,HR/Payroll)');
  expect(urls.every(url => url.searchParams.get('tenant_id') === `eq.${tenant}`)).toBe(true);
});

it('bounds concurrent read requests without skipping failed reads or changing tenant filters', async () => {
  let active = 0;
  let peak = 0;
  const backend = await createAuditBackend(env, async url => {
    active += 1;
    peak = Math.max(peak, active);
    try {
      await new Promise(resolve => setTimeout(resolve, 2));
      const path = new URL(url).pathname;
      if (path.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
      if (path.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
      if (path.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
      if (path.endsWith('/cashbook_ledger_summary')) return response({ accounts: [] });
      return response([]);
    } finally { active -= 1; }
  });
  await Promise.all([backend.readState(), backend.readState()]);
  expect(peak).toBe(4);
  expect(active).toBe(0);
});

it('waits for coherent order, credit and contract links across independent REST snapshots', () => {
  const order = {id:'order',fin:'Q123456',creditId:'credit',contractId:'IN-QA'};
  const state = {orders:[order],credits:[],contracts:[]};
  expect(findNewLinkedCreditSale(state,[],order.fin)).toBeUndefined();
  state.credits.push({id:'credit',orderId:'order'});
  state.contracts.push({id:'IN-QA',orderId:'stale-order',creditId:'credit'});
  expect(findNewLinkedCreditSale(state,[],order.fin)).toBeUndefined();
  state.contracts[0].orderId='order';
  expect(findNewLinkedCreditSale(state,[],order.fin)).toBe(order);
  expect(findNewLinkedCreditSale(state,[order],order.fin)).toBeUndefined();
  expect(findNewLinkedCreditSale(state,[],'OTHER-CUSTOMER')).toBeUndefined();
});

it('uses canonical tenant-scoped rows even when a snapshot contains obsolete business state', async () => {
  const urls = [];
  const backend = await createAuditBackend(env, async (url) => {
    urls.push(url);
    const path = new URL(url).pathname;
    if (path.includes('/auth/')) return response({ access_token: 'test-session', user: { id: tenant } });
    if (path.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (path.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (path.endsWith('/cashbook_ledger_summary')) return response({ accounts: [{ id: tenant, balance: 99 }] });
    if (path.endsWith('/cash_accounts')) return response([{ id: tenant, name: 'QA Cash', opening_balance: 250, balance: 777 }]);
    if (path.endsWith('/tenant_state_snapshots')) return response([{ state: { orders: [{ id: 'deleted-sale' }], products: [{ id: 'stale' }], projectRoiSnapshot: { stale: true } } }]);
    if (path.endsWith('/workflow_records')) return response([{ id: 'workflow', record_no: 'ROI-1', payload: { title: 'Layihə gəlirliliyi', snapshot: { projects: [{ id: 'project' }], summary: { revenue: 1200 } } } }]);
    return response([]);
  });
  const state = await backend.readState();
  expect(state.orders).toEqual([]); expect(state.products).toEqual([]);
  expect(state.financeAccounts[0].currentBalance).toBe(99);
  expect(state.financeAccounts[0]).toMatchObject({ name: 'QA Cash', openingBalance: 250 });
  expect(state.projectRoiSnapshot).toEqual({ projects: [{ id: 'project' }], summary: { revenue: 1200 } });
  expect(state.reportExports[0]).toMatchObject({ id: 'ROI-1', workflowId: 'workflow' });
  for (const url of urls.filter((url) => url.includes('/rest/v1/') && !url.includes('/rpc/'))) {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith('/purchase_order_lines')) {
      expect(parsed.searchParams.get('purchase_orders.tenant_id')).toBe(`eq.${tenant}`);
      expect(parsed.searchParams.get('select')).toContain('purchase_orders!inner(tenant_id)');
      expect(parsed.searchParams.has('tenant_id')).toBe(false);
    } else expect(parsed.searchParams.get('tenant_id')).toBe(`eq.${tenant}`);
  }
});

it('rejects production and elevated audit accounts', async () => {
  await expect(createAuditBackend({ ...env, E2E_SUPABASE_PROJECT_REF: 'tcqdhwtnjrwpfdxoijmv' })).rejects.toThrow('non-production');
  await expect(createAuditBackend(env, async (url) => response(url.includes('/auth/')
    ? { access_token: 'test', user: { id: tenant } } : [{ user_id: tenant, role: 'owner' }]))).rejects.toThrow('restricted');
});

it('scopes a sales fixture without excluding canonical ledger evidence', async () => {
  const urls = [];
  const backend = await createAuditBackend(env, async url => {
    urls.push(new URL(url));
    const path = new URL(url).pathname;
    if (path.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
    if (path.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (path.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (path.endsWith('/cashbook_ledger_summary')) return response({ accounts: [] });
    return response([]);
  });
  await backend.readState({ scope: 'sales-ledger', customerId: 'customer-a', warehouseId: 'warehouse-a' });
  const forTable = table => urls.find(url => url.pathname.endsWith('/' + table));
  expect(forTable('customers').searchParams.get('id')).toBe('eq.customer-a');
  for (const table of ['orders', 'credit_contracts']) {
    expect(forTable(table).searchParams.get('customer_id')).toBe('eq.customer-a');
  }
  for (const table of ['credit_installments', 'credit_payments']) {
    expect(forTable(table).searchParams.get('credit.customer_id')).toBe('eq.customer-a');
    expect(forTable(table).searchParams.get('credit.tenant_id')).toBe(`eq.${tenant}`);
  }
  expect(forTable('stock_balances').searchParams.get('warehouse_id')).toBe('eq.warehouse-a');
  for (const table of ['cashbook_ledger_summary', 'cash_transactions', 'expenses']) expect(forTable(table)).toBeTruthy();
  expect(forTable('cash_transactions').searchParams.get('tenant_id')).toBe(`eq.${tenant}`);
});

it('verifies persisted workflow report exports instead of relying only on the UI snapshot', async () => {
  const backend = await createAuditBackend(env, async url => {
    const path = new URL(url).pathname;
    if (path.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
    if (path.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (path.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (path.endsWith('/cashbook_ledger_summary')) return response({ accounts: [] });
    if (path.endsWith('/tenant_state_snapshots')) return response([{ state: {} }]);
    // Report exports kept in the app moved to report_export_records (20261127090000).
    if (path.endsWith('/report_export_records')) return response([
      { tenant_id: tenant, record_key: 'report', sort_position: 0, metadata: { id: 'report', score: 0 } },
      { tenant_id: tenant, record_key: 'historic', sort_position: 1, metadata: { id: 'historic' } }]);
    if (path.endsWith('/workflow_records')) {
      expect(new URL(url).searchParams.get('module')).toBe('eq.reports');
      expect(new URL(url).searchParams.get('record_type')).toBe('eq.report_export');
      return response([{ id: 'workflow', record_no: 'report', payload: { score: 75, snapshot: { rows: 5 } } }]);
    }
    return response([]);
  });
  const state = await backend.readState();
  expect(state.reportExports).toEqual([{ id: 'report', workflowId: 'workflow', score: 75, snapshot: { rows: 5 } }, { id: 'historic' }]);
});

it('uses stable routes and reports removed modules instead of navigating by DOM index', () => {
  expect(auditModulePath(9)).toBe('/kredit');
  expect(auditModulePath(14)).toBe('/hr/emekdaslar');
  expect(auditModulePath(13)).toBe('/istehsal');
  expect(() => auditModulePath(8)).toThrow('tax');
});

it('reads a credit fixture ledger without fetching unrelated customers, products or cash receipts', async () => {
  const urls = [];
  const backend = await createAuditBackend(env, async url => {
    const parsed = new URL(url); urls.push(parsed);
    if (parsed.pathname.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
    if (parsed.pathname.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (parsed.pathname.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (parsed.pathname.endsWith('/cashbook_ledger_summary')) return response({ accounts: [] });
    return response([]);
  });
  urls.length = 0;
  await backend.readState({ scope: 'credit-ledger', customerId: 'customer', warehouseId: 'warehouse', productId: 'product' });
  expect(urls.some(url => /snapshot|collection|expense|audit_events|purchase/.test(url.pathname))).toBe(false);
  expect(urls.find(url => url.pathname.endsWith('/cash_transactions')).searchParams.get('customer_id')).toBe('eq.customer');
  expect(urls.find(url => url.pathname.endsWith('/products')).searchParams.get('id')).toBe('eq.product');
  expect(urls.find(url => url.pathname.endsWith('/stock_balances')).searchParams.get('product_id')).toBe('eq.product');
  expect(urls.find(url => url.pathname.endsWith('/stock_balances')).searchParams.get('warehouse_id')).toBe('eq.warehouse');
  expect(urls.some(url => url.pathname.endsWith('/cashbook_ledger_summary'))).toBe(true);
  expect(urls.filter(url => !url.pathname.includes('/rpc/')).every(url => url.searchParams.get('tenant_id') === `eq.${tenant}`)).toBe(true);
});

it('reads only the selected finance account and keeps the balance authoritative', async () => {
  const urls = [];
  const backend = await createAuditBackend(env, async url => {
    const parsed = new URL(url); urls.push(parsed);
    if (parsed.pathname.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
    if (parsed.pathname.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (parsed.pathname.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (parsed.pathname.endsWith('/cashbook_ledger_summary')) return response({ accounts: [{ id: 'account', balance: 150 }, { id: 'other', balance: 900 }] });
    if (parsed.pathname.endsWith('/cash_accounts')) return response([{ id: 'account', opening_balance: 600, balance: 999 }]);
    return response([]);
  });
  urls.length = 0;
  const state = await backend.readState({ scope: 'finance', accountId: 'account' });
  expect(state.financeAccounts).toHaveLength(1);
  expect(state.financeAccounts[0]).toMatchObject({ id: 'account', currentBalance: 150, openingBalance: 600 });
  expect(urls.map(url => url.pathname.split('/').at(-1)).sort()).toEqual(['cash_accounts', 'cash_transactions', 'cashbook_ledger_summary', 'expenses']);
  for (const url of urls.filter(url => !url.pathname.includes('/rpc/'))) {
    expect(url.searchParams.get('tenant_id')).toBe(`eq.${tenant}`);
    expect(url.searchParams.get(url.pathname.endsWith('/cash_accounts') ? 'id' : 'account_id')).toBe('eq.account');
  }
});

it('checks persisted report exports and report audit events without unrelated business tables', async () => {
  const urls = [];
  const backend = await createAuditBackend(env, async url => {
    const parsed = new URL(url); urls.push(parsed);
    if (parsed.pathname.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
    if (parsed.pathname.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (parsed.pathname.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (parsed.pathname.endsWith('/workflow_records')) return response([{ id: 'workflow', record_no: 'report', payload: { snapshot: { moduleRows: [1] } } }]);
    if (parsed.pathname.endsWith('/audit_events')) return response([{ module: 'Hesabat', action: 'İxrac hazirlandi' }]);
    return response([]);
  });
  urls.length = 0;
  const state = await backend.readState({ scope: 'reports' });
  expect(state.reportExports[0]).toMatchObject({ id: 'report', workflowId: 'workflow', snapshot: { moduleRows: [1] } });
  expect(state.auditLog).toHaveLength(1);
  expect(urls.map(url => url.pathname.split('/').at(-1)).sort()).toEqual(['audit_events', 'report_export_records', 'tenant_state_snapshots', 'workflow_records']);
  expect(urls.every(url => url.searchParams.get('tenant_id') === `eq.${tenant}`)).toBe(true);
  expect(urls.find(url => url.pathname.endsWith('/audit_events')).searchParams.get('module')).toBe('eq.Hesabat');
});

it('retries a stalled or dropped read once but never repeats a write', async () => {
  const calls = { products: 0, command: 0 };
  const backend = await createAuditBackend(env, async (url, options) => {
    const path = new URL(url).pathname;
    if (path.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
    if (path.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (path.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (path.endsWith('/products')) {
      calls.products += 1;
      if (calls.products === 1) throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
      if (calls.products === 2) return new Response('upstream', { status: 504 });
      return response([{ id: 'p1' }]);
    }
    if (path.endsWith('/rpc/post_command')) {
      calls.command += 1;
      expect(options.method).toBe('POST');
      throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    }
    return response([]);
  });
  expect(await backend.readCanonical('products')).toEqual([{ id: 'p1' }]);
  expect(calls.products).toBe(3);
  await expect(backend.command('post_command', {})).rejects.toThrow('aborted due to timeout');
  expect(calls.command).toBe(1);
});

it('retries a read the database cancelled for a statement timeout, but not other server errors', async () => {
  const calls = { products: 0, vendors: 0 };
  const backend = await createAuditBackend(env, async (url) => {
    const path = new URL(url).pathname;
    if (path.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
    if (path.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (path.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (path.endsWith('/products')) {
      calls.products += 1;
      return calls.products === 1
        ? new Response('{"code":"57014","message":"canceling statement due to statement timeout"}', { status: 500 })
        : response([{ id: 'p1' }]);
    }
    if (path.endsWith('/vendors')) {
      calls.vendors += 1;
      return new Response('{"code":"42P01","message":"relation does not exist"}', { status: 500 });
    }
    return response([]);
  });
  expect(await backend.readCanonical('products')).toEqual([{ id: 'p1' }]);
  expect(calls.products).toBe(2);
  await expect(backend.readCanonical('vendors')).rejects.toThrow('42P01');
  expect(calls.vendors).toBe(1);
});

it('preserves the server error status and detail instead of masking it with a fetch API error', async () => {
  await expect(createAuditBackend(env, async () => new Response('invalid_credentials', { status: 401 })))
    .rejects.toThrow('POST auth/v1/token: 401 invalid_credentials');
});

it('reads actual deposit and unreversed principal without subtracting penalties or reversed receipts', async () => {
  const backend = await createAuditBackend(env, async url => {
    const path = new URL(url).pathname;
    if (path.includes('/auth/')) return response({ access_token: 'test', user: { id: tenant } });
    if (path.endsWith('/tenant_members')) return response([{ user_id: tenant, role: 'admin' }]);
    if (path.endsWith('/erp_runtime_capabilities')) return response({ schema_version: 3 });
    if (path.endsWith('/cashbook_ledger_summary')) return response({ accounts: [] });
    if (path.endsWith('/customers')) return response([{ id: 'customer', name: 'QA', tax_id: 'Q123456' }]);
    if (path.endsWith('/business_contracts')) return response([{record_key:'obsolete',order_id:'old-order',metadata:{id:'IN-QA'}}]);
    if (path.endsWith('/orders')) return response([{id:'order',customer_id:'customer',total:1200,items:[],
      reservations:[{warehouse_id:'warehouse',status:'active'}]}]);
    if (path.endsWith('/credit_contracts')) return response([{ id: 'credit', customer_id: 'customer', principal: 1200,
      initial_payment: 200, required_initial: 200, contract_no: 'IN-QA', order_id: 'order' }]);
    if (path.endsWith('/credit_payments')) return response([
      { credit_id: 'credit', principal_amount: 100, penalty_amount: 17 },
      { credit_id: 'credit', principal_amount: 500, reversed_at: '2026-10-01' },
    ]);
    return response([]);
  });
  const state = await backend.readState();
  expect(state.credits[0]).toMatchObject({ balance: 900, initialPaid: 200, fin: 'Q123456', contractId: 'IN-QA' });
  expect(state.contracts[0]).toMatchObject({ fin: 'Q123456', creditId: 'credit', orderId: 'order' });
  expect(state.contracts).toHaveLength(1);
  expect(state.orders[0]).toMatchObject({warehouseId:'warehouse',contractId:'IN-QA',creditId:'credit'});
});
