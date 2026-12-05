import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Coverage for pages that had none: the finance period close and the CRM deal board.
const mocks = vi.hoisted(() => ({
  auth: /** @type {{ activeMembership: { tenant_id: string, role: string } | null, activeTenantId: string | null }} */ ({ activeMembership: { tenant_id: 'T1', role: 'admin' }, activeTenantId: 'T1' }),
  locks: [],
  lock: vi.fn(),
  reopen: vi.fn(),
  pipelines: { activePipeline: null, stagesFor: () => [], seedDefault: vi.fn(async () => {}), pipelines: [] },
  deals: { deals: [], error: null, move: vi.fn(), create: vi.fn() },
}));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => mocks.auth }));
vi.mock('../shared/hooks/usePipelines.js', () => ({ usePipelines: () => mocks.pipelines }));
vi.mock('../shared/hooks/useDeals.js', () => ({ useDeals: () => mocks.deals }));
vi.mock('../shared/hooks/useCustomers.js', () => ({ useCustomers: () => ({ customers: [] }) }));
vi.mock('../shared/hooks/usePermissions.js', () => ({ usePermissions: () => ({ canEdit: () => true }) }));
vi.mock('../services/coreOperations.js', () => ({
  listAccountingPeriodLocks: vi.fn(async () => mocks.locks),
  lockAccountingPeriod: (...args) => mocks.lock(...args),
  reopenAccountingPeriod: (...args) => mocks.reopen(...args),
}));

const { AccountingPeriodPanel } = await import('../modules/finance/components/AccountingPeriodPanel.jsx');
const { default: CrmDealsPage } = await import('../modules/crm/CrmDealsPage.jsx');

beforeEach(() => {
  mocks.auth = { activeMembership: { tenant_id: 'T1', role: 'admin' }, activeTenantId: 'T1' };
  mocks.locks = [];
  mocks.lock = vi.fn(async () => ({}));
  mocks.reopen = vi.fn(async () => ({}));
  mocks.pipelines = { activePipeline: null, stagesFor: () => [], seedDefault: vi.fn(async () => {}), pipelines: [] };
  mocks.deals = { deals: [], error: null, move: vi.fn(), create: vi.fn() };
});
afterEach(cleanup);

describe('finance period close panel', () => {
  it('needs a reason and confirmation, then locks up to the chosen date', async () => {
    const notify = vi.fn();
    render(<AccountingPeriodPanel tenantId="T1" canManage notify={notify}
      expenses={[{ date: '2026-01-05', status: 'Təsdiq gözləyir' }]} />);
    expect(screen.getByText('1 təsdiq gözləyən xərc var')).toBeTruthy();
    const closeButton = /** @type {HTMLButtonElement} */ (screen.getByRole('button', { name: /Bu tarixədək bağla/ }));
    expect(closeButton.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText(/Məsələn/), { target: { value: 'Noyabr bağlanışı' } });
    fireEvent.click(screen.getByRole('checkbox'));
    expect(closeButton.disabled).toBe(false);
    fireEvent.click(closeButton);
    await waitFor(() => expect(mocks.lock).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'T1', periodStart: '1900-01-01', reason: 'Noyabr bağlanışı' })));
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('bağlandı'), 'success');
  });

  it('explains a missing permission instead of the raw database error', async () => {
    mocks.lock = vi.fn(async () => { throw new Error('permission_denied'); });
    render(<AccountingPeriodPanel tenantId="T1" canManage notify={undefined} />);
    fireEvent.change(screen.getByPlaceholderText(/Məsələn/), { target: { value: 'Bağlanış' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Bu tarixədək bağla/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('Bu əməliyyat üçün şirkət administratoru icazəsi tələb olunur.');
  });

  it('keeps the action disabled without finance management rights', () => {
    render(<AccountingPeriodPanel tenantId="T1" canManage={false} notify={undefined} />);
    expect(/** @type {HTMLButtonElement} */ (screen.getByRole('button', { name: /Bu tarixədək bağla/ })).disabled).toBe(true);
    expect(screen.getByText('Bu əməliyyat üçün Maliyyə idarəetməsi icazəsi tələb olunur.')).toBeTruthy();
  });
});

describe('CRM deal board', () => {
  // Stages are no longer created just by opening the page: an editor creates them with the button.
  it('seeds the default pipeline only when an editor asks', async () => {
    mocks.pipelines.seedDefault = vi.fn(async () => {});
    render(<CrmDealsPage />);
    expect(screen.getByText('Satış mərhələləri hələ yaradılmayıb.')).toBeTruthy();
    expect(mocks.pipelines.seedDefault).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Standart satış mərhələlərini yarat' }));
    await waitFor(() => expect(mocks.pipelines.seedDefault).toHaveBeenCalled());
  });

  it('shows stages with their deals and the deal load error', () => {
    mocks.pipelines = {
      activePipeline: { id: 'PL1', name: 'Satış' }, pipelines: [{ id: 'PL1' }], seedDefault: vi.fn(),
      stagesFor: () => [{ id: 'S1', name: 'Yeni', position: 1 }, { id: 'S2', name: 'Qazanıldı', position: 2, is_won: true }],
    };
    mocks.deals = { deals: [{ id: 'D1', title: 'Noutbuk sifarişi', stage_id: 'S1', status: 'open', amount: 1200 }],
      error: new Error('timeout'), move: vi.fn(), create: vi.fn() };
    render(<CrmDealsPage />);
    expect(screen.getByText('Noutbuk sifarişi')).toBeTruthy();
    expect(screen.getByText('Qazanıldı')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Sövdələşmələr yüklənmədi: timeout');
  });
});
