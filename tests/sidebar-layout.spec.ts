import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, test } from '@playwright/test';

test('assistant stays above table actions and the dashboard chart at every width', async ({ page }) => {
  const resolveDir = fileURLToPath(new URL('../', import.meta.url));
  const css = await build({ stdin: { contents: '@import "./src/styles.css"; @import "./src/styles/index.css";',
    loader: 'css', resolveDir }, bundle: true, write: false, loader: { '.ttf': 'dataurl' } });
  const app = await build({ stdin: { contents: `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { Topbar } from './src/components/AppShell.jsx';
    import MonthlySalesChart from './src/shared/ui/MonthlySalesChart.tsx';
    import AssistantToggle from './src/modules/assistant/AssistantToggle.jsx';
    const months = Array.from({length:12}, (_, i) => ({
      key: String(i), title: 'Ay ' + i, month: String(i + 1), amount: 100 + i, orders: 1
    }));
    function Fixture() {
      const [open, setOpen] = React.useState(false);
      const [dashboard, setDashboard] = React.useState(false);
      return <>
        <Topbar query="" messages={1} unread={1} canSwitchUser={false}>
          <AssistantToggle open={open} onToggle={()=>setOpen(!open)}/>
        </Topbar>
        <main>
          <button onClick={()=>setDashboard(!dashboard)}>Switch module</button>
          {dashboard ? <div style={{padding:'700px 16px 400px'}}><MonthlySalesChart months={months} currency="AZN" /></div> :
            <table style={{width:'100%'}}><tbody>
              {months.map(({key}) => <tr key={key} style={{height:80}}>
                <td>{key}</td><td style={{textAlign:'right'}}><button onClick={()=>setDashboard(true)}>Aç</button></td>
              </tr>)}
            </tbody></table>}
        </main>
      </>;
    }
    createRoot(document.getElementById('root')).render(<Fixture/>);
  `, loader: 'jsx', resolveDir }, jsx: 'automatic', bundle: true, write: false, outfile: 'toolbar.js',
    define: { 'import.meta.env': '{"VITE_SUPABASE_URL":"https://example.supabase.co","VITE_SUPABASE_PUBLISHABLE_KEY":"layout-test"}' } });
  await page.route('http://toolbar.test/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }));
  await page.goto('http://toolbar.test/');
  await page.addStyleTag({ content: css.outputFiles[0].text });
  for (const file of app.outputFiles) {
    if (file.path.endsWith('.css')) await page.addStyleTag({ content: file.text });
    else await page.addScriptTag({ content: file.text });
  }
  const toggle = page.getByRole('button', { name: /^AI köməkçini/ });
  const toolbarToggle = page.locator('.top-actions').getByRole('button', { name: /^AI köməkçini/ });
  for (const [index, width] of [320, 375, 640, 641, 768, 1024, 1280, 1440, 320].entries()) {
    await page.setViewportSize({ width, height: 800 });
    await expect(toggle).toHaveCount(1);
    await expect(toolbarToggle).toBeVisible();
    await expect(toggle).toBeInViewport({ ratio: 1 });
    const rect = (await toggle.boundingBox())!;
    expect(rect.y + rect.height).toBeLessThanOrEqual((await page.locator('main').boundingBox())!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (index === 0) await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
  await toggle.click();
  const switchModule = page.getByRole('button', { name: 'Switch module' });
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 720 });
    const lastAction = page.getByRole('button', { name: 'Aç', exact: true }).last();
    await lastAction.evaluate(node => node.scrollIntoView({ block: 'end' }));
    await expect(toolbarToggle).toBeInViewport({ ratio: 1 });
    await lastAction.click();
    await page.setViewportSize({ width, height: 850 });
    const month = page.locator('.sales-trend-month.is-current');
    await month.evaluate(node => node.scrollIntoView({ block: 'end' }));
    await expect(page.locator('.top-actions').getByRole('button', { name: /^AI köməkçini/ })).toBeInViewport({ ratio: 1 });
    const rect = (await toggle.boundingBox())!;
    expect(rect.y + rect.height).toBeLessThan((await month.boundingBox())!.y);
    await month.click();
    await expect(month).toHaveClass(/is-picked/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await switchModule.click();
    await expect(toolbarToggle).toBeVisible();
    await expect(lastAction).toBeVisible();
  }
});

for (const { width, open } of [{ width: 1280, open: false }, { width: 375, open: true }]) {
  test(`side menu stays one screen tall over a long page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    const css = await build({ stdin: { contents: '@import "./src/styles.css"; @import "./src/styles/index.css";',
      loader: 'css', resolveDir: fileURLToPath(new URL('../', import.meta.url)) }, bundle: true, write: false, loader: { '.ttf': 'dataurl' } });
    const items = Array.from({ length: 40 }, (_, index) => `<button class="nav-item">Bölmə ${index}</button>`).join('');
    await page.setContent(`<!doctype html><style>${css.outputFiles[0].text}</style><style>body{margin:0}</style>
      <div class="app-shell"><aside class="sidebar ${open ? 'sidebar-open' : ''}"><div class="brand">ERP</div>
      <nav class="nav-list">${items}</nav><button class="nav-item device-sessions-trigger">Aktiv cihazlar</button></aside>
      <main class="main"><div style="height:3000px"></div></main></div>`);
    await page.evaluate(() => window.scrollTo(0, 1500));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1500);

    const box = await page.locator('.sidebar').boundingBox();
    expect(Math.round(box?.y ?? -1)).toBe(0);
    expect(Math.round(box?.height ?? 0)).toBe(600);
    await expect(page.locator('.brand')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.device-sessions-trigger')).toBeInViewport({ ratio: 1 });

    // A menu longer than the screen scrolls inside itself.
    const last = page.locator('.nav-list .nav-item').last();
    await expect(last).not.toBeInViewport();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(1500);
  });
}
