import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, BellRing, CheckCheck, Trash2 } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { EmptyState, ErrorNotice, LoadingBlock, PageHeading, SeverityBadge } from "../components/ui.jsx";
import { formatKigaliTime } from "../services/monitoringService.js";
import { deleteNotification, describeError, fetchNotifications, markAllNotificationsRead, markNotificationRead, NOTIFICATION_CATEGORIES } from "../services/dataService.js";

const TABS = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "read", label: "Read" },
  { key: "critical", label: "Critical" },
  { key: "warning", label: "Warnings" }
];

export default function Notifications() {
  const { facilityId, userId, refreshFacility, pushToast } = useWorkspace();
  const [notifications, setNotifications] = useState([]);
  const [tab, setTab] = useState("all");
  const [category, setCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!facilityId) {
      setNotifications([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setNotifications(await fetchNotifications(facilityId, userId, 300));
      setError("");
    } catch (loadError) {
      setError(describeError(loadError));
    } finally {
      setLoading(false);
    }
  }, [facilityId, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = notifications.filter((note) => {
    if (tab === "unread" && note.is_read) return false;
    if (tab === "read" && !note.is_read) return false;
    if ((tab === "critical" || tab === "warning") && note.severity !== tab) return false;
    if (category && note.category !== category) return false;
    return true;
  });

  const markOne = async (note) => {
    if (note.is_read) return;
    try {
      await markNotificationRead(note.id);
      setNotifications((current) => current.map((item) => (item.id === note.id ? { ...item, is_read: true, read_at: new Date().toISOString() } : item)));
      await refreshFacility();
    } catch (markError) {
      pushToast(describeError(markError), "error");
    }
  };

  const markAll = async () => {
    setBusy(true);
    try {
      await markAllNotificationsRead(facilityId);
      setNotifications((current) => current.map((item) => ({ ...item, is_read: true })));
      await refreshFacility();
      pushToast("All notifications marked as read.");
    } catch (markError) {
      pushToast(describeError(markError), "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (note) => {
    setBusy(true);
    try {
      await deleteNotification(note.id);
      setNotifications((current) => current.filter((item) => item.id !== note.id));
      await refreshFacility();
      pushToast("Notification deleted.");
    } catch (deleteError) {
      pushToast(describeError(deleteError), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="System signals"
        title="Notifications"
        description="Environmental alerts, connectivity changes and system messages for this facility."
        actions={<button type="button" className="secondary-button" onClick={markAll} disabled={busy || !notifications.some((note) => !note.is_read)}>Mark all as read</button>}
      />

      {error && <ErrorNotice message={error} onRetry={load} title="Could not load notifications" />}

      <section className="filter-bar">
        <div className="tab-row" role="tablist">
          {TABS.map((item) => (
            <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} className={tab === item.key ? "active" : ""} onClick={() => setTab(item.key)}>{item.label}</button>
          ))}
        </div>
        <label>Category
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All categories</option>
            {NOTIFICATION_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      </section>

      {loading ? (
        <LoadingBlock rows={4} label="Loading notifications" />
      ) : filtered.length ? (
        <div className="notification-list">
          {filtered.map((note) => (
            <article key={note.id} className={note.is_read ? "read" : "unread"}>
              <span className={`notification-icon ${note.severity}`}><Bell size={16} /></span>
              <div className="notification-body">
                <div className="notification-title">
                  <strong>{note.title}</strong>
                  <SeverityBadge severity={note.severity} />
                  {!note.is_read && <span className="unread-dot" aria-label="Unread" />}
                </div>
                {note.description && <p>{note.description}</p>}
                <small>{note.category} · {formatKigaliTime(note.created_at)}{note.device_id ? ` · ${note.device_id}` : ""}</small>
                <div className="row-actions">
                  {note.device_id && <Link className="text-link" to={`/devices/${note.device_id}`}>Open device</Link>}
                  {note.batch_id && <Link className="text-link" to={`/batches/${note.batch_id}`}>Open batch</Link>}
                  {!note.is_read && <button type="button" className="text-link" onClick={() => markOne(note)}>Mark as read</button>}
                  <button type="button" className="text-link danger" onClick={() => remove(note)} disabled={busy}>Delete</button>
                </div>
              </div>
            </article>
          ))}
          </div>
        ) : (
          <EmptyState icon={<Bell size={22} />} title="No notifications" description="Alerts will appear here when thresholds are exceeded or devices change state." />
        )}
    </>
  );
}
