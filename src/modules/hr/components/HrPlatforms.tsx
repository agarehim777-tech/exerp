// HR platforma bölmələri: əməkdaş 360 profili, köhnə məzuniyyət sorğuları və işə qəbul.
// İş vaxtı, məzuniyyət və əmək haqqı HrOperationsPanel-dədir (employee_events); profil də həmin qeydlərdən oxuyur.
// HR məntiqi shared/lib/hrDomain.ts-dədir; appDomainHr.jsx bu komponentləri köhnə idxallar üçün yenidən ixrac edir.
import { CalendarClock, Check, FileText, LayoutDashboard, Pencil, Plus, Trash2, Users, Wallet, type LucideIcon } from "lucide-react";
import { useState } from "react";
import {
  AvatarLine,
  EmptyState,
  SimpleTable as DataTable,
  StatusBadge,
  TwoLine,
} from "../../../shared/ui/primitives.tsx";
import { money, percent } from "../../../services/format.js";
import { getHrDocumentRows } from "../../../shared/lib/hrDomain.ts";

type Row = Record<string, any>;

export function HrEmployeePlatform({ records, selectedRecord, onSelect, onEdit, onDelete, onUpdateDocuments }: {
  records: Row[];
  selectedRecord?: Row | null;
  onSelect: (employeeKey: string) => void;
  onEdit: (record: Row) => void;
  onDelete: (record: Row) => void;
  onUpdateDocuments?: (employeeKey: string, documentsComplete: number) => void;
}) {
  const [profileView, setProfileView] = useState("Ümumi");
  if (!selectedRecord) return <EmptyState kind={records.length ? "empty" : "filtered"} title={records.length ? "Əməkdaş seçilməyib" : "Filtrə uyğun əməkdaş tapılmadı"} />;

  const documentRows = selectedRecord.documentRows || getHrDocumentRows(selectedRecord);
  // Closed or paid months carry the recorded net amount; an open month has none yet.
  const payrollClosed = selectedRecord.payrollStatus === "Ödənildi" || selectedRecord.payrollStatus === "Bağlanıb, ödənilməyib";
  const profileViews: { label: string; icon: LucideIcon; count?: number }[] = [
    { label: "Ümumi", icon: LayoutDashboard },
    { label: "İş və məzuniyyət", icon: CalendarClock },
    { label: "Əmək haqqı", icon: Wallet },
    { label: "Sənədlər", icon: FileText, count: selectedRecord.missingDocumentCount },
  ];

  return (
    <section className="hr-employee-platform">
      <div className="hr-people-list">
        <div className="hr-people-list-head">
          <div><strong>Əməkdaşlar</strong><span>{records.length} nəticə</span></div>
          <Users size={16} />
        </div>
        {records.map((record) => (
          <button
            key={record.employeeKey}
            className={`hr-person-row ${selectedRecord.employeeKey === record.employeeKey ? "active" : ""}`}
            onClick={() => onSelect(record.employeeKey)}
          >
            <AvatarLine initials={record.initials} title={record.name} subtitle={`${record.department} · ${record.position}`} />
            <div className="hr-person-status-stack">
              <StatusBadge status={record.hrStatus} />
              <StatusBadge status={record.documentStatus} />
            </div>
          </button>
        ))}
      </div>

      <div className="hr-profile-360" data-testid="hr-employee-360">
        <div className="hr-profile-head">
          <div className="avatar large">{selectedRecord.initials}</div>
          <div>
            <span>{selectedRecord.level}</span>
            <h3>{selectedRecord.name}</h3>
            <p>{selectedRecord.position} · {selectedRecord.department}</p>
          </div>
          <div className="hr-profile-actions">
            <StatusBadge status={selectedRecord.hrStatus} />
            <button className="icon-btn hr-profile-edit" title="Əməkdaşı redaktə et" aria-label={`${selectedRecord.name} əməkdaşını redaktə et`} onClick={() => onEdit(selectedRecord)}><Pencil size={16} /></button>
            <button className="icon-btn hr-row-delete hr-profile-delete" title="Əməkdaşı sil" aria-label={`${selectedRecord.name} əməkdaşını sil`} onClick={() => onDelete(selectedRecord)}><Trash2 size={16} /></button>
          </div>
        </div>
        <nav className="hr-profile-tabs" aria-label="Əməkdaş profil bölmələri">
          {profileViews.map(({ label, icon: Icon, count }) => (
            <button key={label} className={profileView === label ? "active" : ""} onClick={() => setProfileView(label)}>
              <Icon size={16} /><span>{label}</span>{count! > 0 && <b>{count}</b>}
            </button>
          ))}
        </nav>

        {profileView === "Ümumi" && <div className="hr-profile-view">
          <div className="hr-profile-grid compact">
            <TwoLine title="Rəhbər" subtitle={selectedRecord.managerName || "Birbaşa rəhbərlik"} />
            <TwoLine title="İşə qəbul" subtitle={selectedRecord.hireDate} />
            <TwoLine title="Növbəti review" subtitle={selectedRecord.nextReview} />
            <TwoLine title="Sənəd uyğunluğu" subtitle={percent(selectedRecord.documentsComplete)} />
          </div>
          <div className="hr-profile-snapshot">
            <div><span>Davamiyyət (bu ay)</span><strong>{percent(selectedRecord.attendanceRate)}</strong><small>{selectedRecord.workMode} · {selectedRecord.shift}</small></div>
            <div><span>Məzuniyyət</span><strong>{selectedRecord.leaveBalance} gün qalıq</strong><small>{selectedRecord.usedLeave} gün istifadə · {selectedRecord.pendingLeaveDays} gün təsdiqdə</small></div>
            <div><span>Əmək haqqı</span><strong>{selectedRecord.payrollStatus}</strong><small>{payrollClosed ? `${money(selectedRecord.netSalary)} net əmək haqqı` : "Bu ay hələ bağlanmayıb"}</small></div>
          </div>
          <div className="hr-skill-strip">
            {(selectedRecord.skills.length ? selectedRecord.skills : ["Profil bacarıqları əlavə edilməyib"]).map((skill: string) => <span key={skill}>{skill}</span>)}
          </div>
        </div>
        }

        {profileView === "İş və məzuniyyət" && <div className="hr-profile-view">
          <div className="hr-profile-grid compact">
            <TwoLine title="İş rejimi" subtitle={`${selectedRecord.workMode} · ${selectedRecord.shift}`} />
            <TwoLine title="Davamiyyət (bu ay)" subtitle={percent(selectedRecord.attendanceRate)} />
            <TwoLine title="Məzuniyyət balansı" subtitle={`${selectedRecord.leaveBalance} gün`} />
            <TwoLine title="Növbəti review" subtitle={selectedRecord.nextReview} />
          </div>
          <div className="hr-profile-focus-card"><CalendarClock size={20} /><div><span>Məzuniyyət vəziyyəti</span><strong>{selectedRecord.leaveBalance} gün qalıq</strong><small>{selectedRecord.usedLeave} gün istifadə olunub, {selectedRecord.pendingLeaveDays} gün təsdiq gözləyir</small></div></div>
        </div>}

        {profileView === "Əmək haqqı" && <div className="hr-profile-view">
          <div className="hr-profile-grid compact">
            <TwoLine title="Net əmək haqqı" subtitle={payrollClosed ? money(selectedRecord.netSalary) : "Hələ bağlanmayıb"} />
            <TwoLine title="Aylıq maaş (brutto)" subtitle={money(selectedRecord.salary)} />
            <TwoLine title="Əmək haqqı dövrü" subtitle={selectedRecord.payrollPeriod} />
            <TwoLine title="Ödənilmə tarixi" subtitle={selectedRecord.payrollPaidAt || "Ödənilməyib"} />
          </div>
          <div className="hr-profile-focus-card"><Wallet size={20} /><div><span>Ödəniş statusu</span><strong>{selectedRecord.payrollStatus}</strong><small>{selectedRecord.payrollPeriod} dövrü üzrə</small></div></div>
        </div>}

        {profileView === "Sənədlər" && <div className="hr-profile-view">
          <div className="hr-document-summary"><div><span>Sənəd uyğunluğu</span><strong>{percent(selectedRecord.documentsComplete)}</strong></div><StatusBadge status={selectedRecord.documentStatus} /></div>
          <div className="hr-document-grid">
          {documentRows.map((document: Row) => (
            <div key={document.key} className={document.complete ? "complete" : "attention"}>
              <span>
                {document.title}
                <small>{document.progress}%</small>
              </span>
              <StatusBadge status={document.status} />
            </div>
          ))}
          </div>
          {selectedRecord.missingDocumentCount > 0 && onUpdateDocuments && (
          <button className="secondary-btn hr-document-complete" data-testid="hr-document-complete" onClick={() => onUpdateDocuments(selectedRecord.employeeKey, 100)}>
            <Check size={16} />
            Sənədləri tamamla
          </button>
          )}
        </div>}
      </div>
    </section>
  );
}

// Leave requests from the older hr_leave_requests list. New requests are made in the Məzuniyyət tab below
// (employee_events); this list stays so earlier requests remain visible and pending ones can still be decided.
export function HrLeavePlatform({ rows, onUpdateStatus }: {
  rows: Row[];
  onUpdateStatus?: (id: string, status: string) => void;
}) {
  if (!rows.length) return null;
  const pending = rows.filter((row) => row.status === "Təsdiq gözləyir");

  return (
    <div className="hr-platform-section" data-testid="hr-legacy-leave">
      <div className="hr-operation-toolbar">
        <span>Əvvəlki siyahıdakı məzuniyyət sorğuları · {pending.length} təsdiq gözləyir. Yeni sorğunu aşağıdakı “Məzuniyyət” bölməsində yaradın.</span>
      </div>
      <DataTable tableClassName="adaptive-table"
        columns={["Əməkdaş", "Tip", "Başlanğıc", "Bitiş", "Gün", "Təsdiqləyən", "Status", ""]}
        rows={rows.map((row) => [
          <TwoLine title={row.employee} subtitle={row.department} />,
          row.type,
          row.from,
          row.to,
          row.days,
          row.approver,
          <StatusBadge status={row.status} />,
          row.status === "Təsdiq gözləyir" && onUpdateStatus ? (
            <div className="hr-leave-actions">
              <button className="text-btn" onClick={() => onUpdateStatus(row.id, "Təsdiq edildi")}>Təsdiq</button>
              <button className="text-btn danger" onClick={() => onUpdateStatus(row.id, "İmtina edildi")}>İmtina</button>
            </div>
          ) : (
            <small>{row.decidedAt || "—"}</small>
          ),
        ])}
      />
    </div>
  );
}

export function HrRecruitmentPlatform({ rows, onCreate }: { rows: Row[]; onCreate?: () => void }) {
  const activeRows = rows.filter((row) => row.status === "Aktiv vakansiya");

  return (
    <div className="hr-platform-section">
      <div className="hr-operation-toolbar">
        <span>Vakansiya axını və namizəd mərhələləri</span>
        <button className="secondary-btn" onClick={onCreate}><Plus size={16} /> Vakansiya əlavə et</button>
      </div>
      <div className="hr-recruitment-pipeline">
        {rows.map((row) => (
          <div className="hr-recruitment-card" key={`${row.department}-${row.role}`}>
            <div>
              <strong>{row.role}</strong>
              <span>{row.department} · {row.owner}</span>
            </div>
            <div className="hr-recruitment-meta">
              <b>{row.candidates}</b>
              <small>namizəd</small>
            </div>
            <StatusBadge status={row.stage} />
          </div>
        ))}
      </div>
      <DataTable tableClassName="adaptive-table"
        columns={["Rol", "Şöbə", "Namizəd", "Mərhələ", "Məsul", "Hədəf tarix", "Status"]}
        rows={rows.map((row) => [
          <strong>{row.role}</strong>,
          row.department,
          row.candidates,
          row.stage,
          row.owner,
          row.targetDate,
          <StatusBadge status={activeRows.includes(row) ? "Aktiv vakansiya" : row.status} />,
        ])}
      />
    </div>
  );
}
