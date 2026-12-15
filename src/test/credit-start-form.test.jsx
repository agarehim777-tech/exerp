import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import CreditsPage, { StartCreditModal } from '../pages/CreditsPage.jsx';
import { cashAmount } from '../services/format.js';

vi.mock('../modules/credits/CreditInitialPayments.jsx', () => ({ CreditInitialPaymentsHistory: () => null }));
afterEach(cleanup);
const item = paid => ({ credit: { id: 'credit-1', total: 10000, months: 12,
  requiredInitial: 2000, initialPayment: 2000, initialPaid: paid }, plan: { months: 12 } });

it('opens later pages and returns to the first page', () => {
  const credits = Array.from({ length: 12 }, (_, index) => ({
    ...item(0).credit, id: `credit-${index}`, customer: `Alıcı ${index}`, contractId: `IN-${index}`, date: '2026-10-19',
  }));
  const view = render(<CreditsPage {.../** @type {any} */ ({ credits })} />);
  expect(view.getAllByTestId('credit-contract-cell')).toHaveLength(10);
  fireEvent.click(view.getByRole('button', { name: 'Növbəti səhifə' }));
  expect(view.getAllByTestId('credit-contract-cell')).toHaveLength(2);
  expect(view.getByRole('button', { name: 'Növbəti səhifə' })).toBeDisabled();
  fireEvent.click(view.getByRole('button', { name: 'Əvvəlki səhifə' }));
  expect(view.getAllByTestId('credit-contract-cell')).toHaveLength(10);
});

it('uses actual collected deposits in the portfolio summary as well as the credit row', () => {
  const view = render(<CreditsPage credits={[{ ...item(200).credit, customer: 'Test buyer', contractId: 'IN-1', date: '2026-10-19' }]} />);
  const card = view.getByText('Portfel qalığı').closest('.metric-card');
  expect(card.querySelector('strong').textContent).toBe(cashAmount(9800));
  expect(card.textContent).not.toContain(cashAmount(8000));
});

it('lists credits dated in another year by default, such as a December start paid from January', () => {
  const props = /** @type {any} */ ({ credits: [
    { ...item(0).credit, id: 'credit-next', customer: 'Yeni il', contractId: 'IN-NEXT', date: '2099-01-05' },
    { ...item(0).credit, id: 'credit-old', customer: 'Keçən il', contractId: 'IN-OLD', date: '2001-06-01' },
  ] });
  const view = render(<CreditsPage {...props} />);
  const contracts = [...view.container.querySelectorAll('[data-testid="credit-contract-cell"] strong')].map((cell) => cell.textContent);
  expect(contracts).toEqual(expect.arrayContaining(['IN-NEXT', 'IN-OLD']));
  expect(view.getByText('2 kredit')).toBeTruthy();
});

it('keeps a credit visible when activation moves the next payment into the following year', () => {
  const nextYear = new Date().getFullYear() + 1;
  const props = { onClearSelectedCredit: vi.fn(), onCreateCredit: vi.fn(), onOpenSalesOrder: vi.fn(),
    onPayCreditInitial: vi.fn(), onReceivePayment: vi.fn(), onRefresh: vi.fn(), onStartCredit: vi.fn(),
    onUpdatePaymentDate: vi.fn(), selectedCreditId: '', sendCreditSms: vi.fn() };
  const credit = { ...item(2000).credit, customer: 'Year rollover', contractId: 'YEAR-1',
    date: `${nextYear - 1}-12-01`, status: 'Başlanmamış' };
  const view = render(<CreditsPage {...props} credits={[credit]} />);
  expect(view.getByRole('link', { name: 'Kredit kartına bax' })).toBeVisible();
  view.rerender(<CreditsPage {...props} credits={[{ ...credit, status: 'active',
    startDate: `${nextYear - 1}-12-01`, next: `${nextYear}-01-01` }]} />);
  expect(view.getByRole('link', { name: 'Kredit kartına bax' })).toBeVisible();
});

it('exposes credit read failures and retries instead of presenting a successful empty portfolio', () => {
  const refresh = vi.fn();
  const view = render(<CreditsPage credits={[]} error={new Error('Credit query rejected')} onRefresh={refresh} />);
  expect(view.getByRole('alert')).toHaveTextContent('Credit query rejected');
  fireEvent.click(view.getByRole('button', { name: 'Yenidən yüklə' }));
  expect(refresh).toHaveBeenCalledOnce();
  view.rerender(<CreditsPage credits={[]} loading onRefresh={refresh} />);
  expect(view.queryByRole('alert')).toBeNull();
  expect(view.getByRole('status')).toHaveTextContent('Kredit məlumatları yüklənir...');
});

it('builds credit records only from database orders (the browser order fallback was removed)', () => {
  const app = readFileSync('src/App.jsx', 'utf8');
  expect(app).toContain('() => [...dbOrders.map(dbOrderToLegacy), ...dbOpeningCredits.map(openingCreditToLegacyOrder)],');
  expect(app).not.toMatch(/ENABLE_LEGACY_WRITES|useLegacyMigrations/);
  // The credits page block is rendered from the finance page group.
  const pages = readFileSync('src/pages/groups/FinancePages.jsx', 'utf8');
  expect(pages).toContain('error={dbOrdersError}');
  expect(pages).toContain('onRefresh={refreshDbOrders}');
});

it('submits activation once and closes only after the server command succeeds', async () => {
  let finish;
  const start = vi.fn(() => new Promise(resolve => { finish = resolve; }));
  const close = vi.fn();
  const view = render(<StartCreditModal item={item(2000)} onStartCredit={start} onClose={close} />);
  const form = view.container.querySelector('form');
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(start).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  expect(view.getByRole('button', { name: 'Başladılır...' })).toBeDisabled();
  expect(view.getByLabelText('Kreditin başlanma tarixi')).toBeDisabled();
  await act(async () => finish(true));
  expect(close).toHaveBeenCalledOnce();
});

it('requires even the last cent before activation, matching the server deposit guard', () => {
  const start = vi.fn();
  const view = render(<StartCreditModal item={item(1999.99)} onStartCredit={start} onClose={vi.fn()} />);
  expect(view.getByLabelText('Qəbul ediləcək məbləğ')).toHaveValue(0.01);
  expect(view.getByRole('button', { name: 'Krediti başlat' })).toBeDisabled();
  fireEvent.submit(view.container.querySelector('form'));
  expect(start).not.toHaveBeenCalled();
  expect(view.getByRole('button', { name: 'Behi kassaya qəbul et' })).not.toBeDisabled();
});

it('accepts decimal deposits once and keeps activation blocked until refreshed server totals arrive', async () => {
  let finish;
  const collect = vi.fn(() => new Promise(resolve => { finish = resolve; }));
  const start = vi.fn();
  const props = { onPayInitial: collect, onStartCredit: start, onClose: vi.fn() };
  const view = render(<StartCreditModal item={item(200)} {...props} />);
  const amount = view.getByLabelText('Qəbul ediləcək məbləğ');
  expect(amount).toHaveValue(1800);
  fireEvent.change(amount, { target: { value: '100.55' } });
  fireEvent.click(view.getByRole('button', { name: 'Behi kassaya qəbul et' }));
  fireEvent.submit(view.container.querySelector('form'));
  expect(collect).toHaveBeenCalledOnce();
  expect(collect).toHaveBeenCalledWith('credit-1', 100.55, expect.any(String));
  expect(start).not.toHaveBeenCalled();
  await act(async () => finish(true));
  expect(view.getByRole('button', { name: 'Krediti başlat' })).toBeDisabled();
  view.rerender(<StartCreditModal item={item(2000)} {...props} />);
  expect(view.getByRole('button', { name: 'Krediti başlat' })).not.toBeDisabled();
  expect(view.queryByLabelText('Qəbul ediləcək məbləğ')).toBeNull();
});

it('reuses the deposit key after a lost response', async () => {
  const collect = vi.fn().mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce(true);
  const view = render(<StartCreditModal item={item(200)} onPayInitial={collect} onStartCredit={vi.fn()} onClose={vi.fn()} />);
  const button = () => view.getByRole('button', { name: 'Behi kassaya qəbul et' });
  fireEvent.click(button());
  await waitFor(() => expect(view.getByRole('alert')).toHaveTextContent('Failed to fetch'));
  fireEvent.click(button());
  await waitFor(() => expect(collect).toHaveBeenCalledTimes(2));
  expect(collect.mock.calls[1]).toEqual(collect.mock.calls[0]);
});

it('retains the selected date and displays a failed activation instead of closing the dialog', async () => {
  const start = vi.fn().mockRejectedValueOnce(new Error('Activation rejected')).mockResolvedValueOnce(false);
  const close = vi.fn();
  const view = render(<StartCreditModal item={item(2000)} onStartCredit={start} onClose={close} />);
  fireEvent.change(view.getByLabelText('Kreditin başlanma tarixi'), { target: { value: '2026-10-08' } });
  fireEvent.submit(view.container.querySelector('form'));
  await waitFor(() => expect(view.getByRole('alert')).toHaveTextContent('Activation rejected'));
  expect(view.getByLabelText('Kreditin başlanma tarixi')).toHaveValue('2026-10-08');
  expect(close).not.toHaveBeenCalled();
  fireEvent.submit(view.container.querySelector('form'));
  await waitFor(() => expect(view.getByRole('alert')).toHaveTextContent('Əməliyyat tamamlanmadı.'));
  expect(close).not.toHaveBeenCalled();
});
