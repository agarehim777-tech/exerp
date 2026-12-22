import { useEffect, useState } from "react";
import { supabase } from "../../integrations/supabase/client";

export function useAssistantAccess(tenantId: string | null, userId: string | undefined, role: string | null, canView: boolean, accessRevision = 0) {
  const scope = tenantId && userId && role && canView ? JSON.stringify([tenantId, userId, role]) : null;
  const [result, setResult] = useState<{ scope: string; allowed: boolean } | null>(null);

  useEffect(() => {
    if (!scope || !tenantId) { setResult(null); return; }
    setResult(previous => previous?.scope === scope ? previous : null);
    let cancelled = false;
    async function checkModules(id: string, key: string) {
      let allowed = false;
      try {
        const { data, error } = await supabase.from("tenant_modules").select("module").eq("tenant_id", id);
        // As in erp-chat, an empty list means the tenant hasn't restricted its modules.
        allowed = !error && !!data && (!data.length || data.some(row => row.module === "assistant"));
      } catch {
        allowed = false;
      }
      if (!cancelled) setResult({ scope: key, allowed });
    }
    void checkModules(tenantId, scope);
    return () => { cancelled = true; };
  }, [scope, tenantId, accessRevision]);

  return {
    pending: !!scope && result?.scope !== scope,
    allowed: !!scope && result?.scope === scope && result.allowed,
    scope,
  };
}
