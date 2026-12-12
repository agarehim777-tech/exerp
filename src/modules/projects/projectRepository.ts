import { supabase } from '../../integrations/supabase/client';
import { readAllRows } from '../../services/readAllRows.js';

export type ProjectKind = 'sale' | 'expense';
export type Project = { id: string; name: string; owner: string | null; start: string | null; end: string | null; budget: number; status: string };
type ProjectRow = { id: string; name: string; start_date: string | null; end_date: string | null; budget: number; status: string; roi_metadata: unknown };

export async function readProjects(tenantId: string): Promise<Project[]> {
  const { data, error } = await readAllRows(() => supabase.from('projects')
    .select('id,name,budget,status,start_date,end_date,roi_metadata', { count: 'exact' })
    .eq('tenant_id', tenantId).order('name').order('id'));
  if (error) throw error;
  return (data as ProjectRow[]).map(row => ({
    id: row.id, name: row.name, start: row.start_date, end: row.end_date, budget: Number(row.budget), status: row.status,
    owner: (row.roi_metadata as { owner?: string } | null)?.owner || null,
  }));
}

export async function saveProjectAssignment(tenantId: string, kind: ProjectKind, id: string, next: string | null, previous: string | null) {
  const { data, error } = await supabase.rpc('assign_erp_project', {
    _tenant_id: tenantId, _kind: kind, _record_id: id, _project_id: next, _expected_project_id: previous,
  });
  if (error) throw error;
  return data;
}

export async function createProject(tenantId: string, userId: string, values: { name: string; budget: string; start: string; end: string }) {
  const name = values.name.trim();
  const budget = Number(values.budget);
  if (!name || !Number.isFinite(budget) || budget < 0 || (values.start && values.end && values.start > values.end)) {
    throw new Error('Layihənin adı, büdcəsi və tarixlərini yoxlayın.');
  }
  const { error } = await supabase.from('projects').insert({
    tenant_id: tenantId, user_id: userId, name, budget,
    start_date: values.start || null, end_date: values.end || null,
  });
  if (error) throw error;
}
