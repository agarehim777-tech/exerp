import { useEffect, useState } from "react";
import { readAllRows } from "../../services/readAllRows.js";
import { supabase } from "../../integrations/supabase/client";

export interface DirectoryEmployee { id: string; name: string; department: string; position: string; userId: string | null }

/** Employee names for roles that may not read HR records (salaries); empty while `enabled` is false. */
export function useEmployeeDirectory(tenantId: string | null | undefined, enabled: boolean): DirectoryEmployee[] {
  const [loaded, setLoaded] = useState<{ tenantId: string | null; rows: DirectoryEmployee[] }>({ tenantId: null, rows: [] });
  useEffect(() => {
    if (!tenantId || !enabled) return;
    let current = true;
    void readAllRows(() => supabase.rpc("employee_directory", { _tenant_id: tenantId }).order("id")).then(({ data }) => {
      if (!current) return;
      setLoaded({ tenantId, rows: (data || []).map((row) => ({
        id: row.record_key || row.id, name: row.full_name, department: row.department || "", position: row.position || "", userId: row.user_id,
      })) });
    });
    return () => { current = false; };
  }, [tenantId, enabled]);
  return enabled && loaded.tenantId === tenantId ? loaded.rows : NO_ROWS;
}
const NO_ROWS: DirectoryEmployee[] = [];
