import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StartCreditModal as PageStartCreditModal } from '../pages/CreditsPage.jsx';
import { QuickCollectModal, StartCreditModal } from '../modules/credits/components/CreditActionModals.jsx';

const item = {
  credit: { id: 'CR-1', customer: 'Aysel', status: 'Aktiv', startedAt: '2026-10-01' },
  plan: { total: 600, balance: 250, monthly: 100.4, months: 6, installments: [] },
  paymentState: { nextInstallment: { amount: 100.4, due: '2026-12-01' } },
};

it('keeps StartCreditModal importable from CreditsPage', () => {
  expect(PageStartCreditModal).toBe(StartCreditModal);
});

// Credit plans end with a cents-exact remainder; rounding to whole manats left qəpik unpaid forever.
it('collects the installment to the qəpik with one receipt per opening and closes', async () => {
  const receive = vi.fn(async () => true);
  const close = vi.fn();
  const { container } = render(<QuickCollectModal item={item} onReceivePayment={receive} onClose={close} />);
  const [principal, penalty] = container.querySelectorAll('input[type="number"]');
  expect(principal).toHaveValue(100.4);
  fireEvent.change(penalty, { target: { value: '4.6' } });
  fireEvent.submit(container.querySelector('form'));
  expect(receive).toHaveBeenCalledWith('CR-1', { principalAmount: 100.4, penaltyAmount: 4.6, receiptNo: expect.stringMatching(/^KRD/) });
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});

// The modal closed at once; after a failed or unclear answer the retry went out under a new key (a second payment).
it('stays open after a failed payment and retries the same amounts with the same receipt key', async () => {
  const receive = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const close = vi.fn();
  const { container } = render(<QuickCollectModal item={item} onReceivePayment={receive} onClose={close} />);
  fireEvent.submit(container.querySelector('form'));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/ikiqat yazılmayacaq/));
  expect(close).not.toHaveBeenCalled();
  fireEvent.submit(container.querySelector('form'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(receive.mock.calls[1][1].receiptNo).toBe(receive.mock.calls[0][1].receiptNo);
});

it('does nothing when both amounts are zero', () => {
  const receive = vi.fn();
  const close = vi.fn();
  const { container } = render(<QuickCollectModal item={item} onReceivePayment={receive} onClose={close} />);
  const [principal] = container.querySelectorAll('input[type="number"]');
  fireEvent.change(principal, { target: { value: '0' } });
  fireEvent.submit(container.querySelector('form'));
  expect(receive).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByText(/Aysel/)).toBeInTheDocument();
});
