import { useState } from 'react';
import { Link2, RefreshCw, Save } from 'lucide-react';
import { Button, Select } from '../../shared/ui/primitives';
import { saveProjectAssignment, type ProjectKind } from './projectRepository';
import { useProjectCatalog } from './useProjectCatalog';

export function ProjectAssignment({ tenantId, kind, recordId, projectId, onSaved }: {
  tenantId: string; kind: ProjectKind; recordId: string; projectId: string | null;
  onSaved: (project: string | null) => void;
}) {
  const catalog = useProjectCatalog(tenantId);
  const [choice, setChoice] = useState(projectId || '');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const changed = choice !== (projectId || '');
  const missingCurrent = projectId && !catalog.projects.some(project => project.id === projectId);
  async function save() {
    if (busy || !changed || catalog.loading || catalog.error) return;
    setBusy(true); setNotice(''); setFailed(false);
    try {
      const saved = await saveProjectAssignment(tenantId, kind, recordId, choice || null, projectId);
      onSaved(saved);
      setNotice('Layihə əlaqəsi saxlanıldı.');
    } catch (error) {
      setFailed(true);
      setNotice(String((error as { message?: string })?.message).includes('project_assignment_stale')
        ? 'Əlaqə başqa istifadəçi tərəfindən dəyişdirilib. Səhifəni yeniləyin.'
        : 'Layihə əlaqəsi saxlanmadı. İcazəni və layihəni yoxlayın.');
    } finally { setBusy(false); }
  }
  return <section className="ui-form-surface">
    <div className="ui-table-actions">
      <label className="ui-field">
        <span><Link2 size={14} aria-hidden="true" /> Layihə</span>
        <Select value={choice} disabled={busy || catalog.loading || catalog.error}
          onChange={event => { setChoice(event.target.value); setNotice(''); }}>
          <option value="">Layihəyə bağlı deyil</option>
          {missingCurrent && <option value={projectId}>Cari layihə</option>}
          {catalog.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
        </Select>
      </label>
      <Button type="button" variant="secondary" disabled={!changed || busy || catalog.loading || catalog.error}
        onClick={save}><Save size={16} /> Saxla</Button>
      {catalog.error && <Button type="button" variant="secondary" onClick={catalog.refresh}><RefreshCw size={16} /> Yenilə</Button>}
    </div>
    {catalog.loading && <p role="status">Layihələr yüklənir…</p>}
    {catalog.error && <p role="alert">Layihə siyahısı yüklənmədi.</p>}
    {notice && <p role={failed ? 'alert' : 'status'}>{notice}</p>}
  </section>;
}
