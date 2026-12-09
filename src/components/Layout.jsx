import React, { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Bell,
  CalendarDays,
  ChevronDown,
  History,
  LayoutDashboard,
  Leaf,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Radio,
  Settings,
  Sparkles,
  Sun,
  UserRound,
  Wifi,
  X
} from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { Brand, Field, Modal } from "./ui.jsx";
import { createFacility, describeError, ROLE_LABELS, normalizeRole } from "../services/dataService.js";
import { supabase } from "../services/supabase.js";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/assistant", label: "SmartHarvest AI", icon: Sparkles },
  { to: "/monitoring", label: "Live monitoring", icon: Radio },
  { to: "/calendar", label: "Historical calendar", icon: CalendarDays },
  { to: "/analytics", label: "Historical analytics", icon: History },
  { to: "/devices", label: "Devices", icon: Wifi },
  { to: "/batches", label: "Storage batches", icon: Package },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/profile", label: "Profile", icon: UserRound }
];

export default function Layout() {
  const navigate = useNavigate();
  const { session, facilities, facility, facilityId, selectFacility, role, unreadCount, refreshFacilities, theme, toggleTheme, pushToast } = useWorkspace();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({ name: "", location: "", description: "", timezone: "Africa/Kigali" });
  const userMenuRef = useRef(null);

  useEffect(() => {
    const onClick = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  const email = session?.user?.email ?? "Account";
  const displayName = session?.user?.user_metadata?.full_name || email.split("@")[0];
  const initials = displayName.slice(0, 2).toUpperCase();
  const roleLabel = role ? ROLE_LABELS[normalizeRole(role)] : "No access";

  const submitFacility = async (event) => {
    event.preventDefault();
    setFormError("");
    setCreating(true);
    try {
      const created = await createFacility(form);
      await refreshFacilities();
      if (created?.id) selectFacility(created.id);
      setCreateOpen(false);
      setForm({ name: "", location: "", description: "", timezone: "Africa/Kigali" });
      pushToast("Facility created.");
    } catch (error) {
      setFormError(describeError(error));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "open" : ""}`}>
        <Brand />
        <button className="close-menu" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18} /></button>
        <div className="sidebar-caption">WORKSPACE</div>
        <nav aria-label="Main navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => (isActive ? "active" : "")} onClick={() => setMenuOpen(false)}>
              <Icon size={18} /><span>{label}</span>
              {label === "Notifications" && unreadCount > 0 && <em className="nav-count">{unreadCount}</em>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer-note"><span className="sidebar-footer-leaf"><Leaf size={14} /></span>Built for storage teams</div>
        <button className="signout" onClick={() => void supabase?.auth.signOut()}><LogOut size={17} />Sign out</button>
      </aside>

      {menuOpen && <button className="menu-backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}

      <main className="main">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open navigation" aria-expanded={menuOpen}><Menu size={20} /></button>

          <div className="facility-picker">
            <span>Facility</span>
            <select
              aria-label="Select facility"
              value={facilityId}
              onChange={(event) => selectFacility(event.target.value)}
              disabled={!facilities.length}
            >
              {!facilities.length && <option value="">No facility</option>}
              {facilities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <button type="button" className="facility-add" onClick={() => setCreateOpen(true)} title="Create a facility" aria-label="Create a facility">
              <Plus size={15} />
            </button>
          </div>

        <div className="top-actions">
          <button type="button" className="ai-topbar-button" onClick={() => navigate("/assistant")} aria-label="Open SmartHarvest AI">
            <Sparkles size={15} />
            <span>Ask AI</span>
          </button>
          <button className="theme-toggle" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button className="notification-button" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} onClick={() => navigate("/notifications")}>
            <Bell size={18} />
            {unreadCount > 0 && <em className="notification-count">{unreadCount > 9 ? "9+" : unreadCount}</em>}
          </button>
          <div className="user-menu" ref={userMenuRef}>
            <button className="profile" onClick={() => setUserMenuOpen((open) => !open)} aria-haspopup="menu" aria-expanded={userMenuOpen}>
              <span>{initials}</span>
              <div><strong>{displayName}</strong><small>{roleLabel}</small></div>
              <ChevronDown size={14} />
            </button>
            {userMenuOpen && (
              <div className="user-dropdown" role="menu">
                <div className="user-dropdown-head">
                  <strong>{displayName}</strong>
                  <span>{email}</span>
                  <em>{roleLabel}</em>
                </div>
                <button type="button" role="menuitem" onClick={() => { setUserMenuOpen(false); navigate("/profile"); }}><UserRound size={15} />Profile</button>
                <button type="button" role="menuitem" onClick={() => { setUserMenuOpen(false); navigate("/settings"); }}><Settings size={15} />Settings</button>
                <button type="button" role="menuitem" onClick={() => { setUserMenuOpen(false); void supabase?.auth.signOut(); }}>
                  <LogOut size={15} />Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <Outlet />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create a facility"
        description="You become the owner of a facility you create."
        footer={
          <>
            <button type="button" className="secondary-button" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</button>
            <button type="submit" form="create-facility-form" className="primary-button compact" disabled={creating}>
              {creating ? "Creating…" : "Create facility"}
            </button>
          </>
        }
      >
        <form id="create-facility-form" className="form-grid" onSubmit={submitFacility}>
          <Field label="Facility name">
            <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required placeholder="e.g. Kigali maize store 1" />
          </Field>
          <Field label="Location">
            <input value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} placeholder="District, sector" />
          </Field>
          <Field label="Time zone">
            <select value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })}>
              <option value="Africa/Kigali">Africa/Kigali</option>
              <option value="Africa/Nairobi">Africa/Nairobi</option>
              <option value="Africa/Kampala">Africa/Kampala</option>
              <option value="Africa/Dar_es_Salaam">Africa/Dar_es_Salaam</option>
              <option value="UTC">UTC</option>
            </select>
          </Field>
          <Field label="Description" className="span-2">
            <textarea rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </Field>
          {formError && <p className="form-error span-2" role="alert">{formError}</p>}
        </form>
      </Modal>
    </main>
    </div>
  );
}
