import { useCallback, useEffect, useRef } from 'react';

// Tokens are per tenant visit, not per tenant ID: A -> B -> A invalidates A's old requests.
type Scope = { tenantId: string | null | undefined; requests: Map<string | symbol, object> };
// A symbol lane is private to one call, so overlapping history reads never cancel each other.
export function useTenantRequestScope(tenantId: string | null | undefined) {
  const ref = useRef<Scope | null>(null);
  if (!ref.current || ref.current.tenantId !== tenantId) {
    ref.current = { tenantId, requests: new Map() };
  }
  const scope = ref.current;
  useEffect(() => () => { scope.requests.clear(); }, [scope]);
  const begin = useCallback((lane: string | symbol = 'read') => {
    const token = {};
    scope.requests.set(lane, token);
    return () => ref.current === scope && scope.requests.get(lane) === token;
  }, [scope]);
  return { scope, begin };
}
