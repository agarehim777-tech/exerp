import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { useTenantRequestScope } from './useTenantRequestScope';

export function usePipelines(tenantId) {
  const { begin } = useTenantRequestScope(tenantId);
  const [pipelines, setPipelines] = useState([]);
  const [stages, setStages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // True once the first read for this tenant has answered: until then "no pipeline" means "not read yet", and the
  // deals page showed "not created" with a create button for a moment on every visit.
  const [loaded, setLoaded] = useState(false);

  useEffect(() => { setPipelines([]); setStages([]); setLoaded(false); }, [tenantId]);
  const fetchAll = useCallback(async () => {
    if (!tenantId) return;
    const isCurrent = begin();
    setLoading(true);
    const [{ data: p, error: pe }, { data: s, error: se }] = await Promise.all([
      supabase.from('crm_pipelines').select('*').eq('tenant_id', tenantId).order('created_at'),
      supabase.from('crm_stages').select('*').eq('tenant_id', tenantId).order('sort_order'),
    ]);
    if (!isCurrent()) return;
    if (pe || se) setError(pe || se);
    else { setError(null); setPipelines(p || []); setStages(s || []); }
    setLoaded(true);
    setLoading(false);
  }, [tenantId, begin]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  useEffect(() => {
    if (!tenantId) return;
    const ch = supabase.channel(`pipelines:${tenantId}:${Math.random().toString(36).slice(2,10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_stages', filter: `tenant_id=eq.${tenantId}` }, fetchAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_pipelines', filter: `tenant_id=eq.${tenantId}` }, fetchAll)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [tenantId, fetchAll]);

  const seedDefault = async () => {
    const { data, error } = await supabase.rpc('seed_default_crm_pipeline', { _tenant: tenantId });
    if (error) throw error;
    await fetchAll();
    return data;
  };

  const activePipeline = pipelines.find(p => p.is_default) || pipelines[0] || null;
  const stagesFor = (pid) => stages.filter(s => s.pipeline_id === pid);

  return { pipelines, stages, activePipeline, stagesFor, loading, loaded, error, refresh: fetchAll, seedDefault };
}
