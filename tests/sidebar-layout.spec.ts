import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, test } from '@playwright/test';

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
