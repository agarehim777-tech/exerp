import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// A realtime channel coming up for the first time does not reload the data the hook has just read; that
// doubled every startup read. A re-subscribe after an error or close, a change event and waking the tab do.
const channels = vi.hoisted(() => []);
vi.mock('../integrations/supabase/client', () => ({
  supabase: {
    channel: () => {
      const channel = { handlers: [], status: null };
      channel.on = (_type, _filter, handler) => { channel.handlers.push(handler); return channel; };
      channel.subscribe = (callback) => { channel.status = callback; return channel; };
      channels.push(channel);
      return channel;
    },
    removeChannel: () => {},
  },
}));
import { useRealtimeResync } from '../shared/hooks/useRealtimeResync.js';

beforeEach(() => { channels.length = 0; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const mount = () => {
  const refetch = vi.fn(async () => {});
  renderHook(() => useRealtimeResync('T1', ['orders'], refetch, { debounceMs: 100 }));
  return { refetch, channel: channels[0] };
};

it('does not reload when the channel first comes up', async () => {
  const { refetch, channel } = mount();
  channel.status('SUBSCRIBED');
  await vi.advanceTimersByTimeAsync(500);
  expect(refetch).not.toHaveBeenCalled();
});

it('reloads after the channel drops and comes back, and on a change', async () => {
  const { refetch, channel } = mount();
  channel.status('SUBSCRIBED');
  channel.status('CLOSED');
  channel.status('SUBSCRIBED');
  await vi.advanceTimersByTimeAsync(500);
  expect(refetch).toHaveBeenCalledTimes(1);
  channel.handlers[0]({ eventType: 'UPDATE' });
  await vi.advanceTimersByTimeAsync(500);
  expect(refetch).toHaveBeenCalledTimes(2);
});
