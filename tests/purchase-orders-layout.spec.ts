import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, test } from '@playwright/test';

for (const width of [1440, 1280, 1180, 900, 640, 375, 320]) {
  test(`purchase orders fit their panel at ${width}px`, async ({ page }) => {
    page.on('pageerror', error => { throw error; });
    const resolveDir = fileURLToPath(new URL('../', import.meta.url));
    await page.setViewportSize({ width, height: 900 });
    const css = await build({ stdin: { contents: '@import "./src/styles.css"; @import "./src/styles/index.css";',
      loader: 'css', resolveDir }, bundle: true, write: false, loader: { '.ttf': 'dataurl' } });
    const app = await build({ stdin: { contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {DataTable, IconButton, LineDetailTable, Panel, Progress, StatusPill, TwoLine} from './src/modules/procurement/procurementShared.jsx';
      import {Pencil} from 'lucide-react';
      const po = {id:'po-1', number:'PO-2026-000123', status:'partial'};
      const lines = [{id:'l1', product_sku:'SKU-1', description:'Uzun adlı məhsul', qty_ordered:10, unit_price:123456.78}];
      createRoot(document.querySelector('main')).render(<Panel title="Alış sifarişi reyestri"><DataTable
        columns={['PO', 'Təchizatçı', 'Dəyər', 'Ödənilib', 'Qalıq ödəniş', 'Status', 'Mədaxil', 'Əməl']}
        rows={[[
          <button className="procurement-page-styles-link-cell"><TwoLine title={po.number} subtitle={'01.12.2026 → 24.12.2026'.replaceAll(' ', '\\u00a0')} /></button>,
          'Uzun adlı təchizatçı MMC',
          <TwoLine title="1.234.567,89 ₼" subtitle="12 sətir" />,
          <TwoLine title="234.567,89 ₼" subtitle={'Fakturalanıb: 1.234.567,89\\u00a0₼'} />,
          <TwoLine title="1.000.000,00 ₼" subtitle="19% ödənilib" />,
          <StatusPill status={po.status} />,
          <Progress value={40} label="4 / 10 ədəd" />,
          <div className="procurement-page-styles-row-actions">{['Redaktə et', 'Sil', 'Bax', 'Ödəniş', 'Mədaxil', 'Ləğv'].map(label =>
            <IconButton key={label} icon={Pencil} label={label} />)}</div>,
        ]]}
        sourceRows={[po]}
        detail={() => <LineDetailTable lines={lines} acceptedByLine={new Map()} invoicedByLine={new Map()} currency="AZN" />} /></Panel>);
    `, loader: 'jsx', resolveDir }, bundle: true, write: false, jsx: 'automatic', format: 'iife',
      define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{"VITE_SUPABASE_URL":"http://127.0.0.1:54321","VITE_SUPABASE_PUBLISHABLE_KEY":"layout-test"}' } });
    await page.route('http://purchase-orders.test/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
    await page.goto('http://purchase-orders.test/');
    // The side menu is there above 900px, as in the app.
    await page.setContent(`<!doctype html><style>${css.outputFiles[0].text}</style><style>body{margin:0}.fixture{display:flex}.fixture aside{flex:0 0 268px}
      .fixture main{flex:1;min-width:0}@media(max-width:900px){.fixture aside{display:none}}</style>
      <div class="fixture"><aside></aside><main class="main"></main></div>`);
    await page.addScriptTag({ content: app.outputFiles[0].text });

    const wraps = page.locator('.procurement-page-styles-table-wrap');
    await expect(wraps).toHaveCount(2);
    expect(await wraps.evaluateAll(nodes => nodes.map(node => node.scrollWidth - node.clientWidth).filter(extra => extra > 1))).toEqual([]);
    for (const text of ['PO-2026-000123', '1.000.000,00 ₼', '4 / 10 ədəd', 'Uzun adlı məhsul']) await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ləğv' })).toBeInViewport({ ratio: 1 });
    // Without the header row every value carries its own label.
    if (width <= 900) {
      const label = await page.locator('td[data-label="Qalıq ödəniş"]').evaluate(cell => getComputedStyle(cell, '::before').content);
      expect(label).toContain('Qalıq ödəniş');
    }
    await page.screenshot({ path: `test-results/purchase-orders-${width}.png`, fullPage: true });
  });
}
