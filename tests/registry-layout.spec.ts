import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, test } from '@playwright/test';

test('header actions, assistant, report chart and integration register fit the available mobile width', async ({ page }) => {
  const resolveDir = fileURLToPath(new URL('../', import.meta.url));
  const css = await build({stdin:{contents:'@import "./src/styles.css"; @import "./src/styles/index.css";',loader:'css',resolveDir},
    bundle:true,write:false,loader:{'.ttf':'dataurl'}});
  await page.setContent(`<!doctype html><main class="main">
    <div class="page-header"><div><h1>Sövdələşmələr</h1></div>
      <div class="page-header-actions"><button class="primary-btn">Yeni sövdələşmə</button></div>
    </div>
    <form class="assistant-page-styles-composer"><input class="assistant-page-styles-input">
      <button class="assistant-page-styles-send">Göndər</button>
    </form>
    <section class="panel"><div class="reports-trend-chart">
      ${['İyl','Avq','Sen','Okt','Noy','Dek'].map(month => `<div class="reports-trend-column">
        <div class="reports-trend-bars"><span class="revenue"></span><span class="expense"></span></div>
        <strong>${month}</strong></div>`).join('')}
    </div></section>
    <div class="stack integration-ledger"><section><div class="table-scroll">
      <table style="min-width: 600px"><tbody><tr><td>HTTP</td></tr></tbody></table>
    </div></section></div>
  </main>`);
  await page.addStyleTag({content:css.outputFiles[0].text});
  for (const width of [305, 320, 375]) {
    await page.setViewportSize({width, height: 640});
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    expect(await page.locator('.reports-trend-chart').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    for (const control of await page.locator('button, input, .table-scroll').all()) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
  }
});

test('registers preserve amounts, status, actions and stock totals on narrow screens', async ({page}) => {
  const resolveDir = fileURLToPath(new URL('../', import.meta.url));
  const css = await build({stdin:{contents:'@import "./src/styles.css"; @import "./src/styles/index.css";',loader:'css',resolveDir},
    bundle:true,write:false,loader:{'.ttf':'dataurl'}});
  const app = await build({stdin:{resolveDir,loader:'jsx',contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import DataTable from './src/shared/ui/DataTable';
    import {WarehouseBalanceTable} from './src/modules/warehouse/components/WarehouseBalances';
    const item = {key:'a',product:'Uzun adlı məhsul',productId:'1',total:14,reserved:4,available:10,
      status:'Normal',salePrice:45678,costPrice:50000,warehouseDistribution:[]};
    createRoot(document.querySelector('main')).render(<>
      <div className="sales-registry"><DataTable tableClassName="adaptive-table"
        columns={[{key:'name',label:'Müştəri'},{key:'total',label:'Ödənilib',mobileHidden:true},{key:'status',label:'Status',mobileHidden:true}]}
        rows={[{name:'Müştəri',total:'123 456,00 ₼',status:'Təsdiqlənib'}]} /></div>
      <WarehouseBalanceTable view="products" rows={[item]} />
    </>);`},bundle:true,write:false,jsx:'automatic',define:{'import.meta.env':'{}'}});
  await page.route('http://registry.test/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><main class="main"></main>'}));
  await page.goto('http://registry.test/');
  await page.addStyleTag({content:css.outputFiles[0].text});
  await page.addScriptTag({content:app.outputFiles[0].text});
  const stock = page.locator('.warehouse-balance-table');
  for (const width of [305, 320, 375, 390, 768, 1280, 1440]) {
    await page.setViewportSize({width,height:900});
    await expect(page.getByText('Təsdiqlənib')).toBeVisible();
    await expect(page.getByText('123 456,00 ₼')).toBeVisible();
    await expect(stock.getByText('Redaktə')).toBeVisible();
    await expect(stock.locator('tfoot [data-label="Satışa uyğun"]')).toBeVisible();
    await expect(stock.locator('tfoot [data-label="Satışa uyğun"]')).toHaveText('10');
    await expect(stock.locator('tbody [data-label="Maya"]')).toBeHidden();
    await expect.poll(()=>stock.evaluate(el=>el.parentElement!.scrollWidth-el.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
    await page.getByRole('button',{name:'Bütün sütunlar'}).click();
    await expect(stock.locator('tbody [data-label="Maya"]')).toBeVisible();
    if(width < 900) expect(await stock.evaluate(el=>el.scrollWidth-el.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await page.getByRole('button',{name:'Əsas sütunlar'}).click();
  }
});
