import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveTenantSelection } from '../src/auth/tenant-selection.mjs';

const membership = { id: 'member-a', tenant_id: 'tenant-a', role: 'viewer' };

test('uses a saved company only while its membership is valid', () => {
  assert.deepEqual(resolveTenantSelection({ active_tenant_id: 'tenant-a' }, [membership], false), {
    activeTenantId: 'tenant-a', activeMembership: membership,
  });
  assert.deepEqual(resolveTenantSelection({ active_tenant_id: 'tenant-b' }, [membership], false), {
    activeTenantId: null, activeMembership: null,
  });
});

test('does not silently select a company when no choice was saved', () => {
  assert.deepEqual(resolveTenantSelection(null, [membership], false), {
    activeTenantId: null, activeMembership: null,
  });
});

test('preserves the existing platform administrator scope', () => {
  assert.deepEqual(resolveTenantSelection({ active_tenant_id: 'tenant-b' }, [], true), {
    activeTenantId: 'tenant-b', activeMembership: null,
  });
});
