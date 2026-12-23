import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, test } from '@playwright/test';

for (const width of [1440, 375, 320, 305]) {
  test(`cashbook summaries and navigation remain readable at ${width}px`, async ({ page }) => {
    const resolveDir = fileURLToPath(new URL('../', import.meta.url));
    await page.setViewportSize({ width, height: 1000 });
    const css = await build({ stdin: { contents: '@import "./src/styles.css"; @import "./src/styles/index.css";',
      loader: 'css', resolveDir }, bundle: true, write: false, loader: { '.ttf': 'dataurl' } });
    const app = await build({ stdin: { contents: `
      import React from 'react'; import {createRoot} from 'react-dom/client';
      import {MemoryRouter} from 'react-router-dom';
      import {PageQueryProvider} from './src/shared/hooks/usePageQuery.jsx';
      import CashbookPage from './src/modules/finance/CashbookPage.jsx';
      createRoot(document.querySelector('main')).render(<MemoryRouter><PageQueryProvider scope="test"><CashbookPage /></PageQueryProvider></MemoryRouter>);
    `, loader: 'jsx', resolveDir }, bundle: true, write: false, format: 'iife',
      define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
      plugins: [{ name: 'cashbook-fixture', setup(builder) {
        builder.onResolve({ filter: /(AuthProvider\.jsx|useCashbook\.js|usePermissions\.js|ProjectAssignment)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'js', contents:
          args.path.endsWith('AuthProvider.jsx') ? 'export const useAuth=()=>({activeMembership:{tenant_id:"test",role:"owner"}});' :
          args.path.endsWith('usePermissions.js') ? 'export const usePermissions=()=>({canEdit:()=>false});' :
          args.path.endsWith('ProjectAssignment') ? 'export const ProjectAssignment=()=>null;' :
          `export const newTransactionNo=()=>"fixture"; export const useCashbook=()=>({
            ledgerReady:true, loading:false, error:null, accounts:Array.from({length:195},(_,id)=>({id,name:'Kassa '+id,type:'cash',currency:'AZN'})), transactions:[], expenses:[], expenseCategories:[],
            customers:[], employees:[], balanceOf:()=>0, refresh:()=>{},
            summary:{currencies:[{currency:"AZN",balance:999999999.99,inflow:888888888.88,outflow:777777777.77,pending:125,refundPending:123456.78}]}
          });` }));
      } }] });
    await page.setContent(`<style>${css.outputFiles[0].text}</style><style>body{margin:0}main{padding:16px;min-width:0}</style><main class="main"></main>`);
    await page.addScriptTag({ content: app.outputFiles[0].text });
    await expect(page.getByRole('tab', { name: 'Hesablar', exact: true })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(20);
    await page.getByRole('button', {name:'Növbəti səhifə'}).click();
    await expect(page.getByText('Kassa 20', {exact:true})).toBeVisible();
    await page.getByRole('searchbox').fill('kassa 194');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.getByText('Kassa 194')).toBeVisible();
    await page.getByRole('searchbox').clear();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    expect(await page.locator('.ui-stat-value').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
    await page.getByRole('tab', { name: 'Hesablar', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Əməliyyatlar', exact: true })).toBeFocused();
    await page.screenshot({ path: `test-results/cashbook-${width}.png`, fullPage: true });
  });
}
