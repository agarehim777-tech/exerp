import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TenantBootstrap from '../auth/TenantBootstrap.jsx';

const testState = vi.hoisted(() => ({ memberships: [], setActiveTenant: vi.fn() }));
vi.mock('../auth/AuthProvider.jsx', () => ({
  useAuth: () => ({
    user: { email: 'qa@example.invalid' },
    memberships: testState.memberships,
    isPlatformAdmin: false,
    setActiveTenant: testState.setActiveTenant,
    signOut: vi.fn(),
  }),
}));
vi.mock('../integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('../lib/logger', () => ({ logger: { error: vi.fn() } }));

describe('company bootstrap', () => {
  beforeEach(() => {
    testState.memberships = [];
    testState.setActiveTenant.mockReset();
  });

  it('offers assigned companies instead of claiming the user has no company', async () => {
    testState.memberships = [{ tenant_id: 'tenant-a', tenants: { name: 'QA A' } }];
    testState.setActiveTenant.mockResolvedValue(undefined);
    render(<TenantBootstrap />);
    expect(screen.getByRole('heading', { name: 'Şirkəti seçin' })).toBeTruthy();
    expect(screen.queryByText(/heç bir şirkətə təyin edilməyib/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'QA A' }));
    await waitFor(() => expect(testState.setActiveTenant).toHaveBeenCalledWith('tenant-a'));
  });

  it('still shows the pending-assignment state when there are no memberships', () => {
    render(<TenantBootstrap />);
    expect(screen.getByRole('heading', { name: 'Şirkət təyinatı gözlənilir' })).toBeTruthy();
  });
});
