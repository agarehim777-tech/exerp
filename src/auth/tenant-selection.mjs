export function resolveTenantSelection(profile, memberships, isPlatformAdmin) {
  const savedId = profile?.active_tenant_id ?? null;
  const activeMembership = savedId
    ? memberships.find(membership => membership.tenant_id === savedId) ?? null
    : null;
  return {
    activeTenantId: activeMembership?.tenant_id ?? (isPlatformAdmin ? savedId : null),
    activeMembership,
  };
}
