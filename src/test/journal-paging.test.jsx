import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

// Simulate PostgREST's 1000-row ceiling while traversing more than 1000 journal entries.
const limits = vi.hoisted(() => []);
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 'tenant-a' } }) }));
vi.mock('../integrations/supabase/client', () => ({
  supabase: {
    from: () => {
      const query = {
        select: () => query, eq: () => query, order: () => query,
        range: async (from, to) => { limits.push(to - from + 1); return { data: Array.from({ length: 1250 }, (_, i) => ({ id: `je-${i}` })).slice(from, Math.min(to + 1, from + 1000)), error: null }; },
      };
      return query;
    },
  },
}));

import { useJournalEntries } from '../shared/hooks/useAccounting.js';

it('pages the journal and reports when older entries exist', async () => {
  const { result } = renderHook(() => useJournalEntries());
  await waitFor(() => expect(result.current.entries).toHaveLength(200));
  expect(result.current.hasMore).toBe(true);
  for (const count of [400, 600, 800, 1000, 1200, 1250]) {
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.entries).toHaveLength(count));
  }
  expect(Math.max(...limits)).toBeLessThanOrEqual(200);
  expect(new Set(result.current.entries.map(row => row.id)).size).toBe(1250);
  expect(result.current.hasMore).toBe(false);
});
