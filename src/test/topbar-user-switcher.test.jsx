import { render, screen, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { Topbar } from '../components/AppShell.jsx';

// The signed-in user's database role decides permissions, so the legacy "active user" picker (a local demo
// feature) is not shown to a signed-in user: picking "Administrator · Super Admin" there changed nothing.
afterEach(cleanup);
const noop = () => {};
const props = { query: '', setQuery: noop, unread: 0, messages: 0, onLogin: noop, onLogout: noop, onMenu: noop,
  onMessages: noop, onNotifications: noop, currentUser: { id: 'u1', name: 'Aysel' },
  activeRole: { name: 'Admin' }, users: [{ id: 'u1', name: 'Administrator', role: 'Super Admin', status: 'Aktiv' }] };

it('shows the signed-in name and database role without the legacy picker', () => {
  render(<Topbar {...props} canSwitchUser={false} />);
  expect(screen.queryByLabelText('Aktiv istifadəçi')).toBeNull();
  expect(screen.getByText('Aysel')).toBeTruthy();
  expect(screen.getByText('Admin')).toBeTruthy();
});

it('keeps the picker only for the local demo without a signed-in user', () => {
  render(<Topbar {...props} />);
  expect(screen.getByLabelText('Aktiv istifadəçi')).toBeTruthy();
  const app = readFileSync('src/App.jsx', 'utf8');
  expect(app).toContain('canSwitchUser={!remoteApiEnabled && !authUser}');
});
