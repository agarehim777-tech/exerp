import { Button, Input, Select, Skeleton, Table } from '../../shared/ui/primitives';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../integrations/supabase/client";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { usePermissions } from "../../shared/hooks/usePermissions.js";
import { navItems } from "../../data.js";
import { permissionForScreen, permissionModuleAliases } from "../../config/permissionModules.js";
import { DB_ROLE_LABELS } from "../../shared/lib/dbRole.ts";
import { normalizeUserModuleAccess } from "../../shared/lib/appDomain.jsx";
import { appConfirm } from "../../shared/ui/dialogService.js";
import { formatDate } from "../../services/date.js";

function inviteLink(token) {
  const url = new URL('accept-invite', new URL(import.meta.env.BASE_URL || '/', window.location.origin));
  url.searchParams.set('token', token);
  return url.href;
}

const ROLES = [
  { key: "owner", locked: true, hint: "Bütün icazələr avtomatik" },
  { key: "admin", hint: "Bütün modullar, istifadəçilər və rollar" },
  { key: "seller", hint: "Satış, müştəri, müqavilə və kreditlə satış. Kassa jurnalını, mühasibatı və maaşları görmür." },
  { key: "cashier", hint: "Kassa, xərc, kredit ödənişi və faktura. Satışı dəyişmir, mühasibatı və maaşları görmür." },
  { key: "storekeeper", hint: "Anbar, sayım və təhvil-təslim. Kassanı, mühasibatı və maaşları görmür." },
  { key: "accountant", hint: "Mühasibat, kassa, vergi, satınalma, əməkhaqqı və hesabatlar. Dövrü yalnız admin bağlayır." },
  { key: "member", hint: "Ümumi rol: satış, anbar, satınalma və HR-də dəyişiklik edir, maaşları görür." },
  { key: "viewer", hint: "Bütün əsas modullara baxır, heç nə dəyişmir." },
].map((role) => ({ locked: false, ...role, label: DB_ROLE_LABELS[role.key] }));

// Menu shortcuts open a tab of another screen and share its permission row.
const MODULES = navItems.filter((n) => n.id !== "platform" && !n.shortcutOf);

// Row-level security and the invite commands answer "new row violates row-level security policy" (42501) or
// "forbidden"; show the reason, not the database text.
function describeAccessError(error) {
  const text = `${error?.message || ""} ${error?.code || ""}`;
  if (error?.code === "42501" || /forbidden|permission_denied|row-level security/i.test(text)) return "Bu əməliyyat üçün icazəniz yoxdur.";
  return error?.message || "Əməliyyat tamamlanmadı.";
}
const roleLabel = (key) => ROLES.find((role) => role.key === key)?.label || key;

export default function RolesPermissionsPage({
  appUsers = [],
  appRoles = [],
  modulePermissionCatalog = [],
  onCreateAppUser,
  onUpdateAppUser,
  onUpdateAppUserStatus,
  onApplyDefaultPermissions,
  onChangeAppUserRole,
  onToggleAppUserModule,
  canOverrideUserPermissions = false,
  requiresPassword = false,
  canManageUsers = false,
}) {
  const { activeMembership, isPlatformAdmin, user: authUser } = useAuth();
  // role_permissions is shared by every company: only a platform admin may change it (set_role_permission).
  const canEditMatrix = Boolean(isPlatformAdmin);
  const { isAdmin, role: currentRole } = usePermissions();
  const tenantId = activeMembership?.tenant_id;
  const [rows, setRows] = useState([]);
  const [members, setMembers] = useState([]);
  const [suspendedMembers, setSuspendedMembers] = useState([]);
  const [supportRestrictions, setSupportRestrictions] = useState(/** @type {Record<string, string> | null} */ (null));
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [loadError, setLoadError] = useState("");
  const [permissionsReady, setPermissionsReady] = useState(false);
  const reloadSeq = useRef(0);
  const loadedTenantRef = useRef(tenantId);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("seller");
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [editingUserId, setEditingUserId] = useState(null);
  const [userDraft, setUserDraft] = useState({ name: "", email: "", password: "", role: appRoles[0]?.name || "Super Admin" });
  const [editDraft, setEditDraft] = useState({ name: "", email: "", role: "", status: "Aktiv" });

  const reload = useCallback(async () => {
    const seq = ++reloadSeq.current;
    const isCurrent = () => seq === reloadSeq.current;
    if (loadedTenantRef.current !== tenantId) {
      // Never leave the previous company's members on screen if this company's read fails.
      loadedTenantRef.current = tenantId;
      setMembers([]);
      setSuspendedMembers([]);
      setInvites([]);
    }
    setLoading(true);
    try {
      const [perms, mems, invs, suspended, restrictions] = await Promise.all([
        supabase.from("role_permissions").select("*"),
        tenantId
          // Members with their name and e-mail come from a server command: profiles are readable only by their
          // own user, and tenant_members has no foreign key to profiles that PostgREST could embed.
          ? supabase.rpc("list_tenant_members", { _tenant_id: tenantId }).then(({ data, error }) => ({
              error,
              data: (data || []).map((row) => ({ id: row.id, user_id: row.user_id, role: row.role,
                profiles: { email: row.email, full_name: row.full_name } })),
            }))
          : Promise.resolve({ data: [] }),
        tenantId
          ? supabase.from("tenant_invites")
              .select("id, tenant_id, email, role, invited_by, accepted_at, expires_at, created_at")
              .eq("tenant_id", tenantId).is("accepted_at", null)
              .order("created_at", { ascending: false })
          : Promise.resolve({ data: [] }),
        tenantId && isAdmin
          ? supabase.rpc("list_suspended_tenant_members", { _tenant_id: tenantId })
          : Promise.resolve({ data: [], error: null }),
        tenantId && isAdmin
          ? supabase.rpc("list_support_access_restrictions", { _tenant_id: tenantId })
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (!isCurrent()) return;
      // A failed read keeps what was last loaded instead of looking like an empty company.
      if (!perms.error) setRows(perms.data || []);
      if (!mems.error) setMembers(mems.data || []);
      if (!invs.error) setInvites(invs.data || []);
      if (!suspended.error) setSuspendedMembers(suspended.data || []);
      setSupportRestrictions(restrictions.error ? null : Object.fromEntries(
        (restrictions.data || []).map(row => [row.user_id, row.access_level]),
      ));
      setPermissionsReady(!perms.error);
      const failed = [perms.error && "icazə matrisi", mems.error && "üzvlər", invs.error && "dəvətlər", suspended.error && "bloklanmış üzvlər", restrictions.error && "fərdi Dəstək icazələri"].filter(Boolean);
      const firstError = perms.error || mems.error || invs.error || suspended.error || restrictions.error;
      setLoadError(failed.length ? `Yüklənmədi: ${failed.join(", ")} — ${firstError.message || "naməlum xəta"}` : "");
    } catch (error) {
      if (!isCurrent()) return;
      setSupportRestrictions(null);
      setPermissionsReady(false);
      setLoadError(`Yüklənmədi: ${error?.message || "naməlum xəta"}`);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [tenantId, isAdmin]);

  useEffect(() => { reload(); }, [reload]);

  const matrix = useMemo(() => {
    const m = {};
    for (const r of rows) {
      m[r.role] = m[r.role] || {};
      m[r.role][r.module] = { view: r.can_view, edit: r.can_edit };
    }
    return m;
  }, [rows]);

  const unifiedUsers = useMemo(() => {
    const normalizedEmail = (value) => String(value || "").trim().toLowerCase();
    const allMembers = [...members, ...suspendedMembers.map((member) => ({
      ...member, suspended: true, profiles: { email: member.email, full_name: member.full_name },
    }))];
    const remoteEmails = new Set(allMembers.map((member) => normalizedEmail(member.profiles?.email)).filter(Boolean));
    const appUsersByEmail = new Map(appUsers.map((user) => [normalizedEmail(user.email), user]));
    const remoteUsers = allMembers.map((member) => ({
      id: `member-${member.id}`,
      memberId: member.id,
      userId: member.user_id,
      name: member.profiles?.full_name || "Ad qeyd edilməyib",
      email: member.profiles?.email || "—",
      role: member.role,
      source: "Supabase üzvü",
      status: member.suspended ? "Bloklanıb" : "Aktiv",
      appUser: appUsersByEmail.get(normalizedEmail(member.profiles?.email)) || null,
    }));
    const invitedEmails = new Set(invites.map((invite) => normalizedEmail(invite.email)));
    const localOnly = appUsers
      .filter((user) => !remoteEmails.has(normalizedEmail(user.email)))
      .map((user) => ({
        id: `app-${user.id}`,
        memberId: null,
        userId: user.id,
        name: user.name || "Ad qeyd edilməyib",
        email: user.email || "—",
        role: user.role || "member",
        source: "Tətbiq profili",
        // A browser-only profile is not an account; it is pending only if an invite was really sent.
        status: user.status === "Bloklanıb"
          ? "Bloklanıb"
          : invitedEmails.has(normalizedEmail(user.email)) ? "Dəvət gözləyir" : "Hesab yoxdur",
        appUser: user,
      }));
    return [...remoteUsers, ...localOnly];
  }, [members, suspendedMembers, appUsers, invites]);

  const selectedUser = unifiedUsers.find((user) => user.id === selectedUserId) || null;
  const selectedAppUser = selectedUser?.appUser || null;
  const selectedRole = appRoles.find((role) => role.name === selectedAppUser?.role);
  const selectedAccess = selectedAppUser
    ? normalizeUserModuleAccess(selectedAppUser, appRoles)
    : [];

  const submitUser = async (event) => {
    event.preventDefault();
    if (!onCreateAppUser) return;
    await onCreateAppUser(userDraft);
    setUserDraft({ name: "", email: "", password: "", role: appRoles[0]?.name || "Super Admin" });
  };

  const openUserEditor = (user) => {
    setEditingUserId(user.id);
    setEditDraft({
      name: user.appUser?.name || user.name || "",
      email: user.appUser?.email || user.email || "",
      role: user.appUser?.role || user.role || appRoles[0]?.name || "",
      status: user.appUser?.status || user.status || "Aktiv",
    });
  };

  const saveUserEditor = async (event) => {
    event.preventDefault();
    const user = unifiedUsers.find((item) => item.id === editingUserId);
    if (!user?.appUser || !onUpdateAppUser) return;
    await onUpdateAppUser(user.appUser.id, editDraft);
    setEditingUserId(null);
  };

  if (!isAdmin) {
    return (
      <div className={"ui-card"}>
        <h2 className="u-margin-0">İcazə yoxdur</h2>
        <p className="u-color-text_muted">Bu səhifə yalnız Sahib və Admin üçündür. Cari rol: <b>{currentRole || "—"}</b></p>
      </div>
    );
  }

  const toggle = async (role, module, field) => {
    if (role === "owner" || !permissionsReady || !canEditMatrix) return;
    setSaving(true); setMsg("");
    // The server checks the shared module (warehouse for "stock"), so that row is changed unless the screen has its own.
    const row = matrix[role]?.[module] ? module : permissionModuleAliases[module] || module;
    const cur = matrix[role]?.[row] || { view: false, edit: false };
    const next = { ...cur, [field]: !cur[field] };
    if (field === "view" && !next.view) next.edit = false;
    if (field === "edit" && next.edit) next.view = true;
    const { error } = await supabase.rpc("set_role_permission", { _role: role, _module: row, _can_view: next.view, _can_edit: next.edit });
    if (error) setMsg("Xəta: " + describeAccessError(error));
    await reload();
    setSaving(false);
  };

  // A role change takes effect at once (an owner can hand over the whole company), so it is confirmed first.
  const changeRole = async (member, newRole) => {
    if (!tenantId || newRole === member.role) return;
    const confirmed = await appConfirm(
      `${member.name || member.email || "İstifadəçi"} üçün rol «${roleLabel(member.role)}» → «${roleLabel(newRole)}» dəyişdirilsin?`
        + (newRole === "owner" ? " Sahib bütün icazələri alır." : ""),
      { danger: newRole === "owner" || member.role === "owner" || member.role === "admin" },
    );
    if (!confirmed || loadedTenantRef.current !== tenantId) return;
    setSaving(true); setMsg("");
    try {
      const { data, error } = await supabase.from("tenant_members").update({ role: newRole })
        .eq("tenant_id", tenantId).eq("id", member.memberId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) setMsg("Rol dəyişdirilmədi. Üzvlüyü və icazələri yoxlayın.");
      await reload();
    } catch (error) {
      setMsg(error?.message === "tenant_last_owner_required"
        ? "Şirkətdə ən azı bir sahib qalmalıdır."
        : "Rol dəyişdirilmədi: " + describeAccessError(error));
    } finally {
      setSaving(false);
    }
  };

  const changeSuspension = async (memberId, name, suspended) => {
    if (!tenantId || saving) return;
    const confirmed = await appConfirm(suspended
      ? `${name} bu şirkətə daxil ola bilməyəcək. Bloklansın?`
      : `${name} üçün bu şirkətə giriş bərpa edilsin?`, { danger: suspended });
    if (!confirmed || loadedTenantRef.current !== tenantId) return;
    setSaving(true); setMsg("");
    try {
      const { error } = await supabase.rpc("set_tenant_membership_suspended", {
        _tenant_id: tenantId, _member_id: memberId, _suspended: suspended,
      });
      if (error) throw error;
      if (loadedTenantRef.current === tenantId) await reload();
    } catch (error) {
      if (loadedTenantRef.current === tenantId) setMsg("Üzvlük dəyişdirilmədi: " + (error?.message || "naməlum xəta"));
    } finally {
      setSaving(false);
    }
  };

  const changeSupportAccess = async (memberId, level) => {
    if (!tenantId || !supportRestrictions || saving || loading) return;
    setSaving(true); setMsg("");
    try {
      const { error } = await supabase.rpc("set_support_access_restriction", {
        _tenant_id: tenantId, _member_id: memberId, _access_level: level,
      });
      if (error) throw error;
      if (loadedTenantRef.current === tenantId) await reload();
    } catch (error) {
      if (loadedTenantRef.current === tenantId) setMsg("Dəstək icazəsi dəyişdirilmədi: " + (error?.message || "naməlum xəta"));
    } finally {
      setSaving(false);
    }
  };

  const sendInvite = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    if (!tenantId) { setMsg("Xəta: aktiv şirkət seçilməyib"); return; }
    setSaving(true); setMsg("");
    const { data, error } = await supabase.rpc("create_tenant_invite", {
      _tenant: tenantId,
      _email: inviteEmail.trim().toLowerCase(),
      _role: inviteRole,
    });
    const row = Array.isArray(data) ? data[0] : data;
    if (error) setMsg("Xəta: " + describeAccessError(error));
    else if (!row?.token) setMsg("Xəta: dəvət yaradıla bilmədi");
    else {
      const link = inviteLink(row.token);
      const copied = await navigator.clipboard?.writeText(link).then(() => true, () => false);
      setMsg(`Dəvət yaradıldı. ${copied ? 'Link kopyalandı' : 'Dəvət linki'}: ${link}`);
      setInviteEmail("");
    }
    await reload();
    setSaving(false);
  };

  const revokeInvite = async (id) => {
    setSaving(true);
    const { error } = await supabase.from("tenant_invites").delete().eq("id", id);
    if (error) setMsg("Xəta: " + describeAccessError(error));
    await reload();
    setSaving(false);
  };

  const copyInviteLink = async (inviteId) => {
    const { data, error } = await supabase.rpc("get_tenant_invite_token", { _invite: inviteId });
    if (error || !data) { setMsg("Xəta: link alına bilmədi"); return; }
    const link = inviteLink(data);
    const copied = await navigator.clipboard?.writeText(link).then(() => true, () => false);
    setMsg((copied ? "Link kopyalandı: " : "Dəvət linki: ") + link);
  };




  return (
    <div className="u-display-grid u-grid-template-columns-minmax_0_1fr u-gap-20px">
      {requiresPassword && <div className={"ui-card"}>
        <div className={"ui-toolbar"}>
          <div>
            <h2 className="u-margin-0 u-margin-bottom-4px">Yeni istifadəçi yarat</h2>
            <p className="u-margin-0 u-color-text_muted u-font-size-13px">
              Anbardar, satıcı, satınalma və maliyyə əməkdaşını yaradıb uyğun sistem rolunu seçin.
            </p>
          </div>
          <Button
            type="button"
            disabled={!canManageUsers || !onApplyDefaultPermissions}
            onClick={async () => (await appConfirm("Bütün istifadəçilərin fərdi icazələri rol üzrə başlanğıc vəziyyətə qaytarılacaq. Davam edilsin?")) && onApplyDefaultPermissions?.()}
            className={"ui-button ui-button-secondary"}
          >
            Başlanğıc icazələri qur
          </Button>
        </div>
        <form onSubmit={submitUser} className={"ui-form-grid"}>
          <label className={"ui-field"}><span>Ad Soyad</span><Input required value={userDraft.name} onChange={(e) => setUserDraft((v) => ({ ...v, name: e.target.value }))} placeholder="Ad Soyad" className={"ui-input"} /></label>
          <label className={"ui-field"}><span>E-poçt</span><Input required type="email" value={userDraft.email} onChange={(e) => setUserDraft((v) => ({ ...v, email: e.target.value }))} placeholder="user@sirket.az" className={"ui-input"} /></label>
          <label className={"ui-field"}><span>İlkin parol</span><Input required minLength={8} type="password" value={userDraft.password} onChange={(e) => setUserDraft((v) => ({ ...v, password: e.target.value }))} placeholder="Minimum 8 simvol" className={"ui-input"} /></label>
          <label className={"ui-field"}><span>Rol</span><Select value={userDraft.role} onChange={(e) => setUserDraft((v) => ({ ...v, role: e.target.value }))} className={"ui-input"}>{appRoles.map((role) => <option key={role.name} value={role.name}>{role.name}</option>)}</Select></label>
          <Button type="submit" disabled={!canManageUsers || saving || !requiresPassword} className={"ui-button ui-button-primary"}>İstifadəçi yarat</Button>
        </form>
      </div>}

      <div className={"ui-stat-grid"}>
        <div className={"ui-stat-card"}>
          <span className={"ui-stat-label"}>İstifadəçilər</span>
          <strong className={"ui-stat-value"}>{unifiedUsers.length}</strong>
        </div>
        <div className={"ui-stat-card"}>
          <span className={"ui-stat-label"}>Rollar</span>
          <strong className={"ui-stat-value"}>{ROLES.length}</strong>
        </div>
        <div className={"ui-stat-card"}>
          <span className={"ui-stat-label"}>Aktiv dəvətlər</span>
          <strong className={"ui-stat-value"}>{invites.length}</strong>
        </div>
        <div className={"ui-stat-card"}>
          <span className={"ui-stat-label"}>Permission qeydləri</span>
          <strong className={"ui-stat-value"}>{rows.length}</strong>
        </div>
      </div>

      <div className={"ui-card"}>
        <div className="u-display-flex u-justify-content-space_between u-align-items-center u-margin-bottom-12px">
          <div>
            <h2 className="u-margin-0">Rollar və İcazələr</h2>
            <p className="u-margin-4px_0_0 u-color-text_muted u-font-size-13px">
              Hər rol üçün modul səviyyəsində Baxış / Redaktə icazələrini idarə et
            </p>
          </div>
          {saving && <span className="u-font-size-12px u-color-warning">Saxlanılır…</span>}
        </div>
        {loadError && (
          <div role="alert" className="u-background-danger_surface u-color-danger u-padding-8px u-border-radius-6px u-font-size-12px u-margin-bottom-10px u-display-flex u-gap-8px u-align-items-center u-justify-content-space_between">
            <span>{loadError}</span>
            <Button type="button" onClick={() => reload()} disabled={loading} className="u-border-1px_solid_danger u-background-transparent u-color-danger u-border-radius-6px u-padding-2px_8px u-cursor-pointer">Yenidən yüklə</Button>
          </div>
        )}
        {msg && <div className="u-background-danger_surface u-color-danger u-padding-8px u-border-radius-6px u-font-size-12px u-margin-bottom-10px">{msg}</div>}
        {!canEditMatrix && <div className="u-font-size-12px u-color-text_muted u-margin-bottom-10px">Rol icazələri bütün şirkətlər üçün eynidir və yalnız platforma administratoru tərəfindən dəyişdirilir. İstifadəçinin rolunu aşağıdakı siyahıdan dəyişə bilərsiniz.</div>}
        {loading ? <Skeleton rows={8} /> : (
          <div className="u-overflow-x-auto">
            <Table className={"ui-table"}>
              <thead>
                <tr>
                  <th className={""}>Modul</th>
                  {ROLES.map((r) => (
                    <th key={r.key} className={""} colSpan={2}>
                      {r.label}
                      {r.locked && <span className={"ui-badge ui-badge-success"}>kilidli</span>}
                    </th>
                  ))}
                </tr>
                <tr>
                  <th className={["",'ui-surface-subtle'].filter(Boolean).join(' ')}></th>
                  {ROLES.map((r) => (
                    <>
                      <th key={r.key + "v"} className={""}>Baxış</th>
                      <th key={r.key + "e"} className={""}>Redaktə</th>
                    </>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MODULES.map((mod) => (
                  <tr key={mod.id}>
                    <td className={["",'ui-emphasis'].filter(Boolean).join(' ')}>{mod.label}</td>
                    {ROLES.map((r) => {
                      const cell = permissionForScreen(matrix[r.key], mod.id) || { view: r.key === "owner", edit: r.key === "owner" };
                      const locked = r.locked;
                      return (
                        <>
                          <td key={r.key + mod.id + "v"} className={""}>
                            <Input type="checkbox" checked={!!cell.view || locked} aria-label={`${r.label}, ${mod.label}, baxış`} disabled={locked || saving || !permissionsReady || !canEditMatrix}
                              onChange={() => toggle(r.key, mod.id, "view")} />
                          </td>
                          <td key={r.key + mod.id + "e"} className={""}>
                            <Input type="checkbox" checked={!!cell.edit || locked} aria-label={`${r.label}, ${mod.label}, redaktə`} disabled={locked || saving || !permissionsReady || !canEditMatrix}
                              onChange={() => toggle(r.key, mod.id, "edit")} />
                          </td>
                        </>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </div>

      <div className={"ui-card"}>
        <h2 className="u-margin-0 u-margin-bottom-4px">İstifadəçilər</h2>
        <p className="u-margin-0_0_12px u-color-text_muted u-font-size-13px">
          Cari şirkət: <b>{activeMembership?.tenants?.name || "—"}</b> · Tətbiq profilləri və Supabase üzvləri vahid siyahıda göstərilir.
        </p>
        <Table className={"ui-table"}>
          <thead>
            <tr>
              <th className={""}>İstifadəçi</th>
              <th className={""}>E-poçt</th>
              <th className={""}>Rol</th>
              <th className={""}>Mənbə</th>
              <th className={""}>Status</th>
              <th className={""}>Əməliyyat</th>
            </tr>
          </thead>
          <tbody>
            {unifiedUsers.length === 0 && (
              <tr><td className={""} colSpan={6}><i className="u-color-text_muted">İstifadəçi yoxdur</i></td></tr>
            )}
            {unifiedUsers.map((user) => (
              <tr key={user.id}>
                <td className={["",'ui-align-left','ui-emphasis'].filter(Boolean).join(' ')}>{user.name}</td>
                <td className={["",'ui-align-left'].filter(Boolean).join(' ')}>{user.email}</td>
                <td className={""}>
                  {user.memberId ? (
                    <Select
                      value={user.role}
                      disabled={saving || user.status === "Bloklanıb" || user.userId === (authUser?.id || activeMembership?.user_id) || (user.role === "owner" && currentRole !== "owner")}
                      onChange={(event) => changeRole(user, event.target.value)}
                      className={"ui-input"}
                    >
                      {ROLES.filter((role) => role.key !== "owner" || currentRole === "owner" || user.role === "owner").map((role) => <option key={role.key} value={role.key}>{role.label}</option>)}
                    </Select>
                  ) : (
                    <Select
                      value={user.role}
                      disabled={saving || !onChangeAppUserRole}
                      onChange={(event) => onChangeAppUserRole?.(user.userId, event.target.value)}
                      className={"ui-input"}
                    >
                      {appRoles.map((role) => <option key={role.name} value={role.name}>{role.name}</option>)}
                    </Select>
                  )}
                </td>
                <td className={""}>{user.source}</td>
                <td className={""}><span className={user.status === "Aktiv" ? "ui-badge ui-badge-success" : "ui-badge ui-badge-warning"}>{user.status}</span></td>
                <td className={""}><div className={"ui-table-actions"}>
                  {user.memberId && user.status === "Aktiv" && !["owner", "admin"].includes(user.role) && (
                    <label className="ui-field">
                      <span>Dəstək icazəsi</span>
                      <Select aria-label={`Dəstək icazəsi: ${user.name}`}
                        value={supportRestrictions?.[user.userId] ?? (supportRestrictions ? "role_default" : "")}
                        disabled={saving || loading || !supportRestrictions}
                        onChange={(event) => changeSupportAccess(user.memberId, event.target.value)}>
                        {!supportRestrictions && <option value="">Yüklənməyib</option>}
                        <option value="role_default">Rol üzrə</option>
                        <option value="read_only">Yalnız baxış</option>
                        <option value="denied">Giriş yoxdur</option>
                      </Select>
                    </label>
                  )}
                  {user.memberId && user.userId !== (authUser?.id || activeMembership?.user_id)
                    && user.role !== "owner" && (user.role !== "admin" || currentRole === "owner") && (
                    <Button type="button" disabled={saving || loading} variant={user.status === "Bloklanıb" ? "secondary" : "danger"}
                      onClick={() => changeSuspension(user.memberId, user.name, user.status !== "Bloklanıb")}>
                      {user.status === "Bloklanıb" ? "Girişi bərpa et" : "Blokla"}
                    </Button>
                  )}
                  <Button type="button" disabled={Boolean(user.memberId) || !user.appUser || !canManageUsers} onClick={() => openUserEditor(user)} variant="secondary">Redaktə et</Button>
                  <Button
                    type="button"
                    disabled={Boolean(user.memberId) || !user.appUser || user.appUser.role === "Super Admin"}
                    onClick={() => setSelectedUserId((current) => current === user.id ? null : user.id)}
                    className={user.appUser ? "ui-button ui-button-secondary" : "ui-button ui-button-secondary"}
                    title={user.memberId ? "Şirkət üzvünün icazələri server rolundan gəlir" : "Modul icazələrini idarə et"}
                  >
                    {selectedUserId === user.id ? "Bağla" : "İdarə et"}
                  </Button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </Table>

        {selectedUser && (
          <div className={"ui-form-surface"}>
            <div className="u-display-flex u-justify-content-space_between u-gap-16px u-align-items-flex_start u-margin-bottom-12px">
              <div>
                <strong>{selectedUser.name}</strong>
                <div className="u-color-text_muted u-font-size-12px">{selectedUser.email} · {selectedAppUser?.role}</div>
              </div>
              <span className={"ui-badge ui-badge-info ui-badge-plain"}>{selectedAccess.length}/{modulePermissionCatalog.length} aktiv modul</span>
            </div>
            <div className={"ui-form-grid"}>
              {modulePermissionCatalog.map((module) => {
                const checked = selectedAccess.includes(module.id);
                const roleAllows = (selectedRole?.permissions || []).includes(module.permission);
                const editable = Boolean(onToggleAppUserModule) && (roleAllows || canOverrideUserPermissions);
                return (
                  <label key={module.id} className={editable ? "ui-checkbox-label" : "ui-checkbox-label ui-disabled"}>
                    <Input
                      type="checkbox"
                      checked={checked}
                      disabled={!editable || saving}
                      onChange={() => onToggleAppUserModule?.(selectedAppUser.id, module.id)}
                    />
                    <span>{module.label}</span>
                  </label>
                );
              })}
            </div>
            {canOverrideUserPermissions && (
              <p className="u-margin-12px_0_0 u-color-text_muted u-font-size-12px">
                Super Admin rol limitindən kənar fərdi icazəni də aktiv və ya deaktiv edə bilər.
              </p>
            )}
          </div>
        )}

        {editingUserId && (
          <form onSubmit={saveUserEditor} className={"ui-form-surface"}>
            <div className={"ui-toolbar"}><strong>İstifadəçini redaktə et</strong><Button type="button" onClick={() => setEditingUserId(null)} className={"ui-button ui-button-ghost"}>Bağla</Button></div>
            <div className={"ui-form-grid"}>
              <label className={"ui-field"}><span>Ad Soyad</span><Input required value={editDraft.name} onChange={(e) => setEditDraft((v) => ({ ...v, name: e.target.value }))} className={"ui-input"} /></label>
              <label className={"ui-field"}><span>E-poçt</span><Input required type="email" value={editDraft.email} onChange={(e) => setEditDraft((v) => ({ ...v, email: e.target.value }))} className={"ui-input"} /></label>
              <label className={"ui-field"}><span>Rol</span><Select value={editDraft.role} onChange={(e) => setEditDraft((v) => ({ ...v, role: e.target.value }))} className={"ui-input"}>{appRoles.map((role) => <option key={role.name} value={role.name}>{role.name}</option>)}</Select></label>
              <label className={"ui-field"}><span>Status</span><Select value={editDraft.status} onChange={(e) => setEditDraft((v) => ({ ...v, status: e.target.value }))} className={"ui-input"}><option>Aktiv</option><option>Bloklanıb</option></Select></label>
              <Button type="submit" className={"ui-button ui-button-primary"}>Dəyişiklikləri saxla</Button>
            </div>
          </form>
        )}
      </div>

      <div className={"ui-card"}>
        <h2 className="u-margin-0 u-margin-bottom-4px">Üzv dəvətləri</h2>
        <p className="u-margin-0_0_12px u-color-text_muted u-font-size-13px">
          E-poçt daxil edin, sistem dəvət linki yaradacaq — həmin şəxs qeydiyyatdan keçib linkə keçəndə şirkətə əlavə olunacaq
        </p>
        <form onSubmit={sendInvite} className="u-display-grid u-grid-template-columns-1fr_140px_auto u-gap-8px u-margin-bottom-12px">
          <Input aria-label="E-poçt" type="email" required placeholder="user@example.com" value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)} className="u-padding-8px_10px u-border-radius-6px u-border-1px_solid_line_strong" />
          <Select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className={"ui-input"}>
            {ROLES.filter((r) => !r.locked).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </Select>
          <Button type="submit" disabled={saving} className="u-background-text_primary u-color-fbe89a u-border-0 u-padding-8px_16px u-border-radius-8px u-cursor-pointer u-font-weight-600">Dəvət et</Button>
        </form>
        <p className="u-margin-0_0_12px u-color-text_muted u-font-size-13px">{ROLES.find((role) => role.key === inviteRole)?.hint}</p>
        <Table className={"ui-table"}>
          <thead>
            <tr><th className={""}>E-poçt</th><th className={""}>Rol</th><th className={""}>Bitir</th><th className={""}>Link</th><th className={""}></th></tr>
          </thead>
          <tbody>
            {invites.length === 0 && <tr><td className={""} colSpan={5}><i className="u-color-text_muted">Aktiv dəvət yoxdur</i></td></tr>}
            {invites.map((inv) => (
              <tr key={inv.id}>
                <td className={["",'ui-align-left'].filter(Boolean).join(' ')}>{inv.email}</td>
                <td className={""}>{ROLES.find((r) => r.key === inv.role)?.label || inv.role}</td>
                <td className={""}>{formatDate(inv.expires_at)}</td>
                <td className={""}><Button onClick={() => copyInviteLink(inv.id)} className="u-background-warning_surface u-border-0 u-padding-4px_10px u-border-radius-6px u-cursor-pointer u-font-size-12px">Kopyala</Button></td>
                <td className={""}><Button onClick={async () => (await appConfirm("Ləğv edilsin?", { danger: true })) && revokeInvite(inv.id)} variant="danger" size="compact">Ləğv et</Button></td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </div>
  );
}
