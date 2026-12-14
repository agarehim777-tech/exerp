import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { moduleFromPath, moduleRoutes, pathForModule } from '../config/routes.js';
import { navItems } from '../data.js';
import { pageMeta } from '../config/page-meta.js';
import { navIcons } from '../config/navigation-icons.js';
import { permissionForScreen } from '../config/permissionModules.js';

const src = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('stock count and fixed asset menu shortcuts', () => {
  it('lists both screens in the sidebar next to the page they open', () => {
    const ids = navItems.map((item) => item.id);
    expect(navItems.find((item) => item.id === 'stock-counts')).toMatchObject({ label: 'Anbar sayımı', group: 'supply', shortcutOf: 'stock' });
    expect(navItems.find((item) => item.id === 'fixed-assets')).toMatchObject({ label: 'Əsas vəsaitlər', group: 'finance', shortcutOf: 'accounting' });
    expect(ids.indexOf('stock-counts')).toBe(ids.indexOf('stock') + 1);
    expect(ids.indexOf('fixed-assets')).toBe(ids.indexOf('accounting') + 1);
  });

  it('gives each its own address, title and icon', () => {
    expect(moduleRoutes['stock-counts']).toBe('/anbar/sayim');
    expect(moduleRoutes['fixed-assets']).toBe('/muhasibat/esas-vesaitler');
    expect(moduleFromPath('/anbar/sayim')).toBe('stock-counts');
    expect(moduleFromPath('/muhasibat/esas-vesaitler')).toBe('fixed-assets');
    expect(moduleFromPath('/muhasibat')).toBe('accounting');
    expect(moduleFromPath('/anbar/qaliqlar')).toBe('stock');
    expect(pathForModule('fixed-assets')).toBe('/muhasibat/esas-vesaitler');
    expect(pageMeta['stock-counts'].title).toBe('Anbar sayımı');
    expect(pageMeta['fixed-assets'].title).toBe('Əsas vəsaitlər');
    expect(navIcons['stock-counts']).toBeTruthy();
    expect(navIcons['fixed-assets']).toBeTruthy();
  });

  it('follows the permission of the page it opens', () => {
    const matrix = { warehouse: { view: true, edit: false }, accounting: { view: false } };
    expect(permissionForScreen(matrix, 'stock-counts')).toEqual({ view: true, edit: false });
    expect(permissionForScreen(matrix, 'fixed-assets')).toEqual({ view: false });
    expect(src('../App.jsx')).toMatch(/const screen = item\.shortcutOf \|\| item\.id;[\s\S]*dbCan\(screen, "view"\)[\s\S]*canAccessNavItem\(state\.settings, screen\)/);
    // A shortcut has no permission row of its own in the role matrix.
    expect(src('../modules/settings/RolesPermissionsPage.jsx')).toContain('navItems.filter((n) => n.id !== "platform" && !n.shortcutOf)');
  });

  it('opens the stock page on the count tab and accounting on fixed assets', () => {
    expect(src('../pages/groups/SalesPages.jsx')).toContain('{active === "stock-counts" && <StockPage initialTab="counts"');
    expect(src('../pages/groups/FinancePages.jsx')).toContain('{active === "fixed-assets" && <AccountingPageV2 initialTab="fixed-assets"');
    expect(src('../modules/warehouse/StockPage.jsx')).toContain('useState(initialTab)');
    expect(src('../modules/accounting/AccountingPage.jsx')).toContain('useState(initialTab)');
  });
});
