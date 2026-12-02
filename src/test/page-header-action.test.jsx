import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PageHeader } from '../components/AppShell.jsx';
import { PageAction } from '../shared/ui/PageAction.jsx';

// Every page's main button sits in the page header, top right: the header's own action and the page's
// buttons rendered through PageAction ("+ Yeni kassa", "+ Yeni faktura", "+ Yeni anbar", "+ Yeni müştəri").
afterEach(cleanup);

it('puts a page action into the header slot, next to the header action', () => {
  const view = render(<>
    <PageHeader meta={{ title: 'Kassa', subtitle: 'Hesablar', action: 'Yeni xərc' }} onAction={() => {}} />
    <main><section data-testid="card"><PageAction><button type="button">+ Yeni kassa</button></PageAction></section></main>
  </>);
  const slot = view.container.querySelector('#page-header-actions');
  expect(within(slot).getByRole('button', { name: '+ Yeni kassa' })).toBeTruthy();
  expect(within(slot).getByRole('button', { name: /Yeni xərc/ })).toBeTruthy();
  expect(within(screen.getByTestId('card')).queryByRole('button')).toBeNull();
});

it('keeps the button where it is written when there is no page header', () => {
  render(<section data-testid="card"><PageAction><button type="button">+ Yeni anbar</button></PageAction></section>);
  expect(within(screen.getByTestId('card')).getByRole('button', { name: '+ Yeni anbar' })).toBeTruthy();
});

it('moves the in-card create buttons of the cashbook, invoices, warehouses and customers into the header', () => {
  const files = {
    'src/modules/finance/CashbookPage.jsx': ['+ Yeni kassa', '+ Yeni xərc'],
    'src/modules/finance/SalesInvoicesPage.jsx': ['+ Yeni faktura'],
    'src/modules/warehouse/StockPage.jsx': ['+ Yeni anbar'],
    'src/modules/crm/CrmCustomersPage.jsx': ['+ Yeni müştəri'],
  };
  for (const [file, labels] of Object.entries(files)) {
    const source = readFileSync(file, 'utf8');
    for (const label of labels) {
      const at = source.indexOf(label);
      expect(source.lastIndexOf('<PageAction>', at), `${file} ${label}`).toBeGreaterThan(source.lastIndexOf('</PageAction>', at));
    }
  }
});
