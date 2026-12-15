import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ postCreditPayment: vi.fn(), startCreditContract: vi.fn(), reschedule: vi.fn() }));
vi.mock('../services/coreOperations.js', async (importOriginal) => ({
  ...(await importOriginal()),
  postCreditPayment: mocks.postCreditPayment,
  startCreditContract: mocks.startCreditContract,
  rescheduleCreditInstallment: mocks.reschedule,
}));
vi.mock('../services/cashAccounts.js', () => ({ ensureMainCashAccount: async () => ({ id: 'CASH' }) }));
vi.mock('../integrations/supabase/client', () => ({ supabase: { rpc: vi.fn() } }));

const { describeCreditError } = await import('../shared/lib/creditErrors.js');
const { createCreditActions } = await import('../shared/state/creditActions.js');
const { CreditSchedule } = await import('../modules/credits/components/CreditDetail.tsx');

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('credit server errors', () => {
  it('explains server codes in Azerbaijani and keeps unknown messages', () => {
    expect(describeCreditError(new Error('credit_payment_exceeds_balance'))).toBe('Ödəniş kreditin qalıq borcundan çoxdur.');
    expect(describeCreditError({ message: 'P0001', details: 'credit_installment_closed' })).toBe('Bu ay artıq ödənilib, tarixini dəyişmək olmaz.');
    expect(describeCreditError(new Error('credit_initial_payment_incomplete: 50'))).toBe('İlkin ödəniş tamamlanmayıb. Kredit başladıla bilməz.');
    expect(describeCreditError(new Error('Şəbəkə xətası'))).toBe('Şəbəkə xətası');
    expect(describeCreditError(null)).toBe('Əməliyyat tamamlanmadı.');
  });
});

describe('credit commands', () => {
  const credit = { id: 'CR-1', contractId: 'KR-1', status: 'Aktiv', startedAt: '2026-10-01', balance: 300, total: 600, months: 6, paidMonths: 1 };
  function setup(refreshDbOrders = vi.fn(async () => {})) {
    const notify = vi.fn();
    const actions = createCreditActions({
      activeTenantId: 'T', auditOperation: vi.fn(), creditRecords: [credit], notify, refreshDbOrders, requirePermission: () => true,
    });
    return { actions, notify, refreshDbOrders };
  }

  // A failed reload after a saved payment used to say "qeydə alınmadı", so the cashier took the money again.
  it('reports a saved payment as saved even when the list reload fails', async () => {
    mocks.postCreditPayment.mockResolvedValue({ ok: true });
    const { actions, notify } = setup(vi.fn(async () => { throw new Error('network'); }));
    const saved = await actions.receiveCreditPayment('CR-1', { principalAmount: 100, penaltyAmount: 0, receiptNo: 'KRD-1' });
    expect(saved).toBe(true);
    expect(notify).toHaveBeenCalledWith('Əməliyyat saxlanıldı, amma kredit siyahısı yenilənmədi. Səhifəni yeniləyin.', 'warning');
    expect(notify.mock.calls.some(([text]) => /qeydə alınmadı/.test(text))).toBe(false);
  });

  it('explains a refused payment in Azerbaijani', async () => {
    mocks.postCreditPayment.mockRejectedValue(new Error('credit_payment_exceeds_balance'));
    const { actions, notify } = setup();
    expect(await actions.receiveCreditPayment('CR-1', { principalAmount: 100, penaltyAmount: 0, receiptNo: 'KRD-2' })).toBe(false);
    expect(notify).toHaveBeenCalledWith('Kredit ödənişi qeydə alınmadı: Ödəniş kreditin qalıq borcundan çoxdur.', 'error');
  });

  it('returns false for a refused date change so the field can go back', async () => {
    mocks.reschedule.mockRejectedValue(new Error('credit_due_date_out_of_order'));
    const { actions, notify } = setup();
    expect(await actions.updateCreditPaymentDate('CR-1', 3, '2027-05-01')).toBe(false);
    expect(notify.mock.calls[0][0]).toMatch(/əvvəlki və növbəti ödənişlərin tarixləri arasında/);
  });
});

describe('payment schedule dates', () => {
  const installments = [{ month: 1, amount: 0, due: '2026-11-01' }, { month: 2, amount: 100, due: '2026-12-01' }];

  it('sends one valid date on leaving the field, never partial or empty ones', () => {
    const onUpdate = vi.fn();
    render(<CreditSchedule installments={installments} onUpdatePaymentDate={onUpdate} />);
    const input = screen.getByLabelText('2. ay ödəniş tarixi');
    fireEvent.change(input, { target: { value: '0002-12-01' } });
    fireEvent.change(input, { target: { value: '0202-12-01' } });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(/** @type {HTMLInputElement} */ (input).value).toBe('2026-12-01');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '2026-12-15' } });
    fireEvent.blur(input);
    expect(onUpdate).toHaveBeenCalledOnce();
    expect(onUpdate).toHaveBeenCalledWith(2, '2026-12-15');
  });

  it('puts the saved date back when the server refuses and locks paid months', async () => {
    const onUpdate = vi.fn(async () => false);
    render(<CreditSchedule installments={installments} onUpdatePaymentDate={onUpdate} />);
    expect(screen.getByLabelText('1. ay ödəniş tarixi')).toBeDisabled();
    const input = screen.getByLabelText('2. ay ödəniş tarixi');
    fireEvent.change(input, { target: { value: '2027-02-01' } });
    fireEvent.blur(input);
    await waitFor(() => expect(/** @type {HTMLInputElement} */ (input).value).toBe('2026-12-01'));
  });
});
