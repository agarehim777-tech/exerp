import { useEffect, useState } from "react";
import {
  BarChart3, Bell, Check, ChevronDown, ChevronRight, LogOut, Menu,
  MessageSquare, Package, Plus, Search, Settings, ShoppingCart, UserCog, Users,
  Wallet, Warehouse, X, ChevronsDownUp } from "lucide-react";
import { navItems } from "../data.js";
import { navIcons } from "../config/navigation-icons.js";
import { useDensity } from "../shared/hooks/useDensity.js";
import { pathForModule } from '../config/routes.js';
import ModuleLink from '../shared/ui/ModuleLink.jsx';
import { SecurityButton } from "../auth/DeviceSessions.jsx";

const GROUP_LABELS = {
  crm: "CRM",
  sales: "Satış",
  supply: "Təchizat & Anbar",
  finance: "Maliyyə",
  ops: "Əməliyyat",
  analytics: "Analitika",
  system: "Sistem",
};

const GROUP_ICONS = {
  crm: Users,
  sales: ShoppingCart,
  supply: Warehouse,
  finance: Wallet,
  ops: Package,
  analytics: BarChart3,
  system: Settings,
};

function SidebarNav({ items, active, onSelect }) {
  const groups = [];
  const seen = new Set();
  for (const item of items) {
    if (item.group) {
      if (!seen.has(item.group)) {
        seen.add(item.group);
        groups.push({ type: "group", id: item.group, children: items.filter((entry) => entry.group === item.group) });
      }
    } else {
      groups.push({ type: "item", item });
    }
  }

  const activeGroup = items.find((item) => item.id === active)?.group;
  const [open, setOpen] = useState(() => ({ [activeGroup]: true }));
  useEffect(() => {
    if (activeGroup) setOpen((current) => ({ ...current, [activeGroup]: true }));
  }, [activeGroup]);

  return (
    <nav className="nav-list">
      {groups.map((entry) => {
        if (entry.type === "item") {
          const Icon = navIcons[entry.item.id] || Settings;
          return (
            <ModuleLink key={entry.item.id} to={pathForModule(entry.item.id)} aria-current={active === entry.item.id ? 'page' : undefined} className={`nav-item ${active === entry.item.id ? "active" : ""}`} onSelect={() => onSelect?.(entry.item.id)}>
              <Icon size={16} />
              <span>{entry.item.label}</span>
            </ModuleLink>
          );
        }

        const isOpen = Boolean(open[entry.id]);
        const GroupIcon = GROUP_ICONS[entry.id] || Users;
        const hasActive = entry.children.some((child) => child.id === active);
        return (
          <div key={entry.id} className={`nav-group ${isOpen ? "open" : ""}`} data-module={entry.id}>
            <button
              type="button"
              className={`nav-item nav-group-head ${hasActive ? "active-group" : ""}`}
              onClick={() => setOpen((current) => ({ ...current, [entry.id]: !current[entry.id] }))}
              aria-expanded={isOpen}
            >
              <GroupIcon size={16} />
              <span className="u-flex-1 u-text-align-left">{GROUP_LABELS[entry.id] || entry.id}</span>
              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {isOpen && (
              <div className="nav-group-children u-display-flex u-flex-direction-column u-gap-2px u-padding-left-18px u-margin-top-2px" >
                {entry.children.map((child) => {
                  const Icon = navIcons[child.id];
                  return (
                    <ModuleLink key={child.id} to={pathForModule(child.id)} aria-current={active === child.id ? 'page' : undefined} className={`nav-item ${active === child.id ? "active" : ""}`} onSelect={() => onSelect?.(child.id)}>
                      {Icon && <Icon size={16} />}
                      <span>{child.label}</span>
                    </ModuleLink>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function Sidebar({ active, items = navItems, currentUser, activeRole, mobileNav, onClose, onSelect, onLogout }) {
  const initials = String(currentUser?.name || "AD").split(" ").map((part) => part[0]).join("").slice(0, 2).toLocaleUpperCase("az-AZ");
  return (
    <>
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">E</div>
          <div><div className="brand-name">Expert ERP</div><div className="brand-subtitle">ERP və CRM platforması</div></div>
          <button className="icon-btn sidebar-close" onClick={onClose} aria-label="Menyunu bağla"><X size={18} /></button>
        </div>
        <SidebarNav items={items} active={active} onSelect={onSelect} />
        <SecurityButton />
        <button type="button" className="sidebar-logout" onClick={onLogout}><LogOut size={16} aria-hidden="true" /><span>Sistemdən çıx</span></button>
        <div className="admin-card">
          <div className="avatar">{initials}</div>
          <div><div className="admin-name">{currentUser?.name || "Administrator"}</div><div className="admin-mail">{activeRole?.name || currentUser?.email}</div></div>
        </div>
      </aside>
      {mobileNav && <button className="scrim" onClick={onClose} aria-label="Menyunu bağla" />}
    </>
  );
}

export function Topbar({ query, setQuery, unread, messages, onMenu, onMessages, onNotifications, currentUser, activeRole, users = [], onLogin, onLogout, canSwitchUser = true, children = null }) {
  const { density, toggleDensity } = useDensity();
  const compact = density === "compact";
  return (
    <header className="topbar">
      <button className="icon-btn mobile-menu" onClick={onMenu} aria-label="Menyunu aç"><Menu size={20} /></button>
      <div className="searchbox">
        <Search size={16} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Müştəri, sifariş, məhsul axtar…" />
        {query && <button className="clear-search" onClick={() => setQuery("")} aria-label="Axtarışı sil"><X size={14} /></button>}
      </div>
      <div className="top-actions">
        {canSwitchUser && (
          <label className="user-switcher">
            <UserCog size={16} />
            <select aria-label="Aktiv istifadəçi" value={currentUser?.id || ""} onChange={(event) => onLogin(event.target.value)}>
              {users.filter((user) => user.status === "Aktiv").map((user) => <option key={user.id} value={user.id}>{user.name} · {user.role}</option>)}
            </select>
          </label>
        )}
        <div className="session-pill"><span>{currentUser?.name}</span><strong>{activeRole?.name}</strong></div>
        <button
          type="button"
          className="density-toggle"
          onClick={toggleDensity}
          aria-pressed={compact}
          title={compact ? "Sıx görünüş: açıq. Rahat görünüşə qayıt" : "Sıx görünüş: cədvəllərdə daha çox sətir"}
        >
          <ChevronsDownUp size={16} aria-hidden="true" /><span>Sıx</span>
        </button>
        <button className="icon-btn badge-host" onClick={onMessages} aria-label="Mesajlar"><MessageSquare size={20} aria-hidden="true" />{messages > 0 && <span className="counter">{messages}</span>}</button>
        <button className="icon-btn badge-host" onClick={onNotifications} aria-label="Bildirişlər"><Bell size={20} aria-hidden="true" />{unread > 0 && <span className="counter danger">{unread}</span>}</button>
        {children}
        <button className="secondary-btn logout-btn" onClick={onLogout}>Çıxış</button>
      </div>
    </header>
  );
}

export function PageHeader({ meta, module, onAction, showAction = true, canAct = true, disabledReason = "" }) {
  if (!meta) return null;
  const actionLabel = meta.action || "";
  return (
    <div className="page-header" data-module={module || undefined}>
      <div><h1>{meta.title}</h1><p>{meta.subtitle}</p></div>
      {/* Every page's main button sits here, top right: the header's own action and, through PageAction,
          the page's (a tab's "+ Yeni kassa", "+ Yeni faktura"). */}
      <div className="page-header-actions" id="page-header-actions">
        {showAction && actionLabel && (
          <button className="primary-btn" onClick={onAction} disabled={!canAct} title={!canAct ? disabledReason : ""}>
            {actionLabel.includes("Yeni") ? <Plus size={16} /> : <Check size={16} />}{actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}
