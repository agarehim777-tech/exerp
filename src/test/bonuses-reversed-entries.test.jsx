import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

// Bonuslar counted entries of cancelled and deleted sales: the server keeps them as 'reversed' for the audit
// trail, the page summed them anyway. When every entry of the ledger is reversed, the page must not fall back
// to the order-based estimate either.
const ledger = vi.hoisted(() => ({ entries: [], rows: [] }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 't1' } }) }));
vi.mock('../shared/hooks/useSalesBonusLedger.js', () => ({ useSalesBonusLedger: () => ledger }));
vi.mock('../pages/BonusAssignmentsPanel.jsx', () => ({ default: () => null }));

const { default: BonusesPage } = await import('../pages/BonusesPage.jsx');

it('skips reversed ledger entries in the hook', () => {
  const source = readFileSync('src/shared/hooks/useSalesBonusLedger.js', 'utf8');
  expect(source).toContain('const rows = useMemo(() => entries.filter((entry) => entry.status !== "reversed").map((entry) => ({');
});

it('shows no bonus when every ledger entry is reversed, instead of the order estimate', () => {
  ledger.entries = [{ id: 'e1', status: 'reversed' }];
  ledger.rows = [];
  const estimate = [{ id: 'x', orderId: 'SF-1', date: new Date().toISOString().slice(0, 10), seller: 'Əliyeva Gülüstan', rate: 2, paid: 500, bonusAmount: 10, customer: 'A' }];
  render(<BonusesPage salesBonuses={estimate} />);
  expect(screen.queryByText('Əliyeva Gülüstan')).toBeNull();
});
