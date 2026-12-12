import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

// The journal page posts, reverses and deletes entries through these calls. Posting and reversing are server
// commands (the server checks balance, accounting edit and the reason); deleting an unposted draft is a server
// command too (direct journal deletes are revoked), the form learns which control accounts it may not use, and a
// server refusal reaches the page instead of being swallowed.
const calls = vi.hoisted(() => ({ rpc: [], deletes: [], rpcError: null }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 'tenant-a' } }) }));
vi.mock('../integrations/supabase/client', () => ({
  supabase: {
    rpc: async (name, args) => {
      if (name === 'manual_journal_control_accounts') return { data: ['ACC-1200', 'ACC-2200'], error: null };
      calls.rpc.push([name, args]);
      return { data: 'new-id', error: calls.rpcError };
    },
    from: () => {
      const filters = [];
      const query = {
        select: () => query, order: () => query,
        eq: (column, value) => { filters.push([column, value]); return query; },
        limit: async () => ({ data: [], error: null }),
        range: async () => ({ data: [], error: null }),
        delete: () => { calls.deletes.push(filters); return query; },
        then: (resolve, reject) => Promise.resolve({ data: null, error: null }).then(resolve, reject),
      };
      return query;
    },
  },
}));

import { useJournalEntries } from '../shared/hooks/useAccounting.js';

beforeEach(() => { calls.rpc = []; calls.deletes = []; calls.rpcError = null; });

const ready = async () => {
  const hook = renderHook(() => useJournalEntries());
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook.result;
};

it('creates, posts and reverses entries through the server commands', async () => {
  const result = await ready();
  const lines = [{ account_id: 'A', debit: 10, credit: 0 }, { account_id: 'B', debit: 0, credit: 10 }];
  await act(() => result.current.createEntry({ entry_date: '2026-11-30', reference: 'MJ-1', description: 'Düzəliş', lines }));
  await act(() => result.current.post('E-1'));
  await act(() => result.current.reverse('E-1', 'Səhv hesab'));
  expect(calls.rpc).toEqual([
    ['create_manual_journal_entry', { _tenant: 'tenant-a', _entry_date: '2026-11-30', _reference: 'MJ-1', _description: 'Düzəliş', _lines: lines }],
    ['post_manual_journal_entry', { _entry: 'E-1' }],
    ['reverse_journal_entry', { _entry: 'E-1', _reason: 'Səhv hesab' }],
  ]);
});

it('deletes a draft through the server command', async () => {
  const result = await ready();
  await act(() => result.current.remove('E-2'));
  expect(calls.rpc).toEqual([['delete_manual_journal_draft', { _entry: 'E-2' }]]);
  expect(calls.deletes).toEqual([]);
});

it('loads the control accounts the form greys out', async () => {
  const result = await ready();
  await waitFor(() => expect(result.current.controlAccountIds).toEqual(['ACC-1200', 'ACC-2200']));
});

it('passes a server refusal on to the page', async () => {
  const result = await ready();
  calls.rpcError = { message: 'journal entry not balanced: debit=50.00 credit=30.00' };
  await expect(result.current.post('E-3')).rejects.toMatchObject({ message: expect.stringMatching(/not balanced/) });
  calls.rpcError = { message: 'Ləğv səbəbini daxil edin' };
  await expect(result.current.reverse('E-3', '')).rejects.toMatchObject({ message: 'Ləğv səbəbini daxil edin' });
});
