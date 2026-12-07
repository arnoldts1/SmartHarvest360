import React, { useEffect, useMemo, useState } from "react";
import { Bell, Building2, Lock, SlidersHorizontal, Users } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { EmptyState, ErrorNotice, Field, LoadingBlock, PageHeading } from "../components/ui.jsx";
import { supabase } from "../services/supabase.js";
import {
  CROP_TYPES,
  METRIC_DEFS,
  NOTIFICATION_CATEGORIES,
  ROLE_LABELS,
  ROLES,
  describeError,
  fetchFacilityMembers,
  fetchNotificationSettings,
  inviteFacilityMember,
  logActivity,
  removeFacilityMember,
  saveNotificationSettings,
  updateFacility,
  updateMemberRole,
  upsertThresholds
} from "../services/dataService.js";

const TABS = [
  { key: "general", label: "General", icon: Building2 },
  { key: "thresholds", label: "Monitoring", icon: SlidersHorizontal },
  { key: "notifications", label: "Notifications", icon: Bell },
  { key: "members", label: "User access", icon: Users },
  { key: "security", label: "Security", icon: Lock }
];

const DEFAULT_NOTIFICATION_ROWS = NOTIFICATION_CATEGORIES.map((category) => ({ category, enabled: true, cooldown_minutes: 60 }));

export default function Settings() {
  const { session, facility, facilityId, role, canAdminister, canManage, thresholds, refreshFacilities, refreshFacility, pushToast } = useWorkspace();
  const [tab, setTab] = useState("general");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const [general, setGeneral] = useState({ name: "", location: "", description: "", timezone: "Africa/Kigali" });
  const [members, setMembers] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [invite, setInvite] = useState({ email: "", role: "member" });
  const [crop, setCrop] = useState("Maize");
  const [thresholdDraft, setThresholdDraft] = useState({});
  const [notificationRows, setNotificationRows] = useState(
    NOTIFICATION_CATEGORIES.map((category) => ({ category, enabled: true, cooldown_minutes: 60 }))
  );

  useEffect(() => {
    if (!facility) return;
    setGeneral({
      name: facility.name ?? "",
      location: facility.location ?? "",
      description: facility.description ?? "",
      timezone: facility.timezone ?? "Africa/Kigali"
    });
  }, [facility]);

  useEffect(() => {
    if (!facilityId) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    const profileQuery = supabase ? supabase.from("user_profiles").select("id,full_name,email,avatar_url") : Promise.resolve({ data: [] });
    Promise.all([fetchFacilityMembers(facilityId), fetchNotificationSettings(facilityId), profileQuery])
      .then(([memberRows, notificationSettings, profileResult]) => {
        if (cancelled) return;
        setMembers(memberRows);
        setNotificationRows(notificationSettings.length ? notificationSettings : DEFAULT_NOTIFICATION_ROWS);
        const map = {};
        (profileResult.data ?? []).forEach((profile) => { map[profile.id] = profile; });
        setProfiles(map);
      })
      .catch((loadError) => {
        if (!cancelled) setError(describeError(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [facilityId]);

  const thresholdMap = useMemo(() => {
    const map = {};
    METRIC_DEFS.forEach((metric) => {
      const stored = thresholds.find((row) => row.metric === metric.key && (row.crop_type ?? "") === crop);
      const fallback = thresholds.find((row) => row.metric === metric.key && !row.crop_type);
      const source = stored ?? fallback;
      map[metric.key] = {
        warning_min: source?.warning_min ?? "",
        warning_max: source?.warning_max ?? "",
        critical_min: source?.critical_min ?? "",
        critical_max: source?.critical_max ?? ""
      };
    });
    return map;
  }, [thresholds, crop]);

  const currentThresholds = { ...thresholdMap, ...thresholdDraft };

  const setThreshold = (metric, field, value) => {
    setThresholdDraft((current) => ({
      ...current,
      [metric]: { ...(current[metric] ?? thresholdMap[metric]), [field]: value }
    }));
  };

  const saveGeneral = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await updateFacility(facilityId, general);
      await refreshFacilities();
      await logActivity({ facilityId, action: "facility.updated", entityType: "facility", entityId: facilityId, summary: "Facility details updated" });
      pushToast("Facility details saved.");
    } catch (saveError) {
      setError(describeError(saveError));
    } finally {
      setBusy(false);
    }
  };

  const saveThresholds = async () => {
    setBusy(true);
    try {
      const rows = METRIC_DEFS.map((metric) => {
        const values = currentThresholds[metric.key] ?? {};
        return {
          facility_id: facilityId,
          crop_type: crop,
          metric: metric.key,
          warning_min: values.warning_min === "" ? null : Number(values.warning_min),
          warning_max: values.warning_max === "" ? null : Number(values.warning_max),
          critical_min: values.critical_min === "" ? null : Number(values.critical_min),
          critical_max: values.critical_max === "" ? null : Number(values.critical_max)
        };
      });
      await upsertThresholds(rows);
      await refreshFacility();
      setThresholdDraft({});
      await logActivity({ facilityId, action: "thresholds.updated", entityType: "facility", entityId: facilityId, summary: `Monitoring thresholds updated for ${crop}` });
      pushToast("Thresholds saved.");
    } catch (saveError) {
      setError(describeError(saveError));
    } finally {
      setBusy(false);
    }
  };

  const saveNotifications = async () => {
    setBusy(true);
    try {
      await saveNotificationSettings(notificationRows.map((row) => ({ ...row, facility_id: facilityId })));
      pushToast("Notification settings saved.");
    } catch (saveError) {
      setError(describeError(saveError));
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (member, nextRole) => {
    setBusy(true);
    try {
      await updateMemberRole(member.id, nextRole);
      setMembers((current) => current.map((entry) => (entry.id === member.id ? { ...entry, role: nextRole } : entry)));
      await logActivity({ facilityId, action: "member.role", entityType: "member", entityId: member.id, summary: `Member role changed to ${nextRole}` });
      pushToast("Role updated.");
    } catch (roleError) {
      pushToast(describeError(roleError), "error");
    } finally {
      setBusy(false);
    }
  };

  const sendInvite = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await inviteFacilityMember(facilityId, invite.email.trim(), invite.role);
      const rows = await fetchFacilityMembers(facilityId);
      setMembers(rows);
      setInvite({ email: "", role: "member" });
      pushToast("Member added to the facility.");
    } catch (inviteError) {
      setError(describeError(inviteError));
    } finally {
      setBusy(false);
    }
  };

  const dropMember = async (member) => {
    setBusy(true);
    try {
      await removeFacilityMember(member.id);
      setMembers((current) => current.filter((item) => item.id !== member.id));
      pushToast("Member removed.");
    } catch (removeError) {
      pushToast(describeError(removeError), "error");
    } finally {
      setBusy(false);
    }
  };

  const sendPasswordReset = async () => {
    if (!supabase || !session?.email) return;
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(session.email, {
      redirectTo: `${window.location.origin}/reset-password`
    });
    if (resetError) pushToast(describeError(resetError), "error");
    else pushToast("Password reset email sent.");
  };

  return (
    <>
      <PageHeading
        eyebrow="Configuration"
        title="Settings"
        description="Facility details, monitoring thresholds, alerts and access management."
      />

      {error && <ErrorNotice message={error} title="Settings could not be loaded" />}

      <section className="filter-bar tab-bar">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" className={tab === key ? "active" : ""} onClick={() => setTab(key)}>
            <Icon size={15} />{label}
          </button>
        ))}
      </section>

      {loading ? <LoadingBlock rows={4} label="Loading settings" /> : null}

      {!loading && tab === "general" && (
        <section className="panel">
          <header className="panel-heading"><div><span className="eyebrow">Facility</span><h2>General settings</h2></div></header>
          {!canAdminister && <p className="inline-note">Only owners and administrators can change facility details.</p>}
          <form className="form-grid" onSubmit={saveGeneral}>
            <Field label="Facility name"><input value={general.name} disabled={!canAdminister} onChange={(event) => setGeneral({ ...general, name: event.target.value })} required /></Field>
            <Field label="Location"><input value={general.location} onChange={(event) => setGeneral({ ...general, location: event.target.value })} disabled={!canAdminister} /></Field>
            <Field label="Time zone">
              <select value={general.timezone} onChange={(event) => setGeneral({ ...general, timezone: event.target.value })} disabled={!canAdminister}>
                <option value="Africa/Kigali">Africa/Kigali</option>
                <option value="Africa/Nairobi">Africa/Nairobi</option>
                <option value="Africa/Kampala">Africa/Kampala</option>
                <option value="Africa/Dar_es_Salaam">Africa/Dar_es_Salaam</option>
                <option value="UTC">UTC</option>
              </select>
            </Field>
            <Field label="Description" className="span-2">
              <textarea rows={3} value={general.description} onChange={(event) => setGeneral({ ...general, description: event.target.value })} disabled={!canAdminister} />
            </Field>
            <div className="form-actions span-2">
              <button type="submit" className="primary-button compact" disabled={busy || !canAdminister}>{busy ? "Saving…" : "Save facility"}</button>
            </div>
          </form>
        </section>
      )}

      {!loading && tab === "thresholds" && (
        <section className="panel">
          <header className="panel-heading">
            <div><span className="eyebrow">Crop-specific limits</span><h2>Monitoring thresholds</h2></div>
            <label className="inline-select">Crop
              <select value={crop} onChange={(event) => { setCrop(event.target.value); setThresholdDraft({}); }}>
                {CROP_TYPES.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
          </header>
          {!canManage && <p className="inline-note">Only managers, administrators and owners can edit thresholds.</p>}
          <div className="responsive-table">
            <table>
              <thead>
                <tr><th>Measurement</th><th>Warning min</th><th>Warning max</th><th>Critical min</th><th>Critical max</th></tr>
              </thead>
              <tbody>
                {METRIC_DEFS.map((metric) => {
                  const values = currentThresholds[metric.key] ?? {};
                  return (
                    <tr key={metric.key}>
                      <td>{metric.label} <small>{metric.unit}</small></td>
                      {["warning_min", "warning_max", "critical_min", "critical_max"].map((field) => (
                        <td key={field}>
                          <input
                            type="number"
                            step="0.1"
                            className="table-input"
                            value={values[field] ?? ""}
                            disabled={!canManage}
                            onChange={(event) => setThreshold(metric.key, field, event.target.value)}
                            aria-label={`${metric.label} ${field.replace("_", " ")}`}
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="form-actions">
            <button type="button" className="primary-button compact" onClick={saveThresholds} disabled={busy || !canManage}>{busy ? "Saving…" : "Save thresholds"}</button>
          </div>
        </section>
      )}

      {!loading && tab === "notifications" && (
        <section className="panel">
          <header className="panel-heading"><div><span className="eyebrow">Alerting</span><h2>Notification settings</h2></div></header>
          {!canAdminister && <p className="inline-note">Only owners and administrators can change notification settings.</p>}
          <div className="responsive-table">
            <table>
              <thead><tr><th>Category</th><th>Enabled</th><th>Cooldown (minutes)</th></tr></thead>
              <tbody>
                {notificationRows.map((row, index) => (
                  <tr key={row.category}>
                    <td>{row.category}</td>
                    <td>
                      <input
                        type="checkbox"
                        checked={Boolean(row.enabled)}
                        disabled={!canAdminister}
                        onChange={(event) => setNotificationRows((current) => current.map((item, i) => (i === index ? { ...item, enabled: event.target.checked } : item)))}
                        aria-label={`Enable ${row.category} notifications`}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="1"
                        className="table-input"
                        value={row.cooldown_minutes ?? 60}
                        disabled={!canAdminister}
                        onChange={(event) => setNotificationRows((current) => current.map((item, i) => (i === index ? { ...item, cooldown_minutes: Number(event.target.value) } : item)))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="form-actions">
            <button type="button" className="primary-button compact" onClick={saveNotifications} disabled={busy || !canAdminister}>{busy ? "Saving…" : "Save notification settings"}</button>
          </div>
        </section>
      )}

      {!loading && tab === "members" && (
        <section className="panel">
          <header className="panel-heading"><div><span className="eyebrow">Facility team</span><h2>Members and roles</h2></div></header>
          {!canAdminister && <p className="inline-note">Only owners and administrators can manage access.</p>}
          {members.length ? (
            <div className="responsive-table">
              <table>
                <thead><tr><th>Member</th><th>Role</th><th>Actions</th></tr></thead>
                <tbody>
                  {members.map((member) => {
                    const profile = profiles[member.user_id];
                    return (
                      <tr key={member.id}>
                        <td>
                          <strong>{profile?.full_name || member.email || member.user_id}</strong>
                          <small>{profiles[member.user_id]?.email ?? member.user_id}</small>
                        </td>
                        <td>
                          {canAdminister ? (
                            <select value={member.role ?? "member"} onChange={(event) => changeRole(member, event.target.value)} disabled={busy}>
                              {ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                            </select>
                          ) : (
                            ROLE_LABELS[String(member.role ?? "").toLowerCase()] ?? member.role
                          )}
                        </td>
                        <td>
                          {canAdminister && member.user_id !== session.user.id && (
                            <button type="button" className="text-link danger" onClick={() => dropMember(member)} disabled={busy}>Remove</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon={<Users size={18} />} title="No members yet" description="Invite teammates to give them access to this facility." />
            )}
          {canAdminister && (
            <form className="inline-form invite-form" onSubmit={sendInvite}>
              <Field label="Member email"><input type="email" required value={invite.email} onChange={(event) => setInvite({ ...invite, email: event.target.value })} placeholder="teammate@example.com" /></Field>
              <Field label="Role">
                <select value={invite.role} onChange={(event) => setInvite({ ...invite, role: event.target.value })}>
                  {ROLES.filter((item) => item !== "owner").map((item) => <option key={item} value={item}>{ROLE_LABELS[item]}</option>)}
                </select>
              </Field>
              <button type="submit" className="primary-button compact" disabled={busy}>Add member</button>
            </form>
          )}
          <p className="inline-note">Members must already have a SmartHarvest account with this email address.</p>
        </section>
      )}

      {!loading && tab === "security" && (
        <section className="panel">
          <header className="panel-heading"><div><span className="eyebrow">Account</span><h2>Security</h2></div></header>
          <dl className="detail-list">
            <div><dt>Signed in as</dt><dd>{session?.user?.email ?? "—"}</dd></div>
            <div><dt>Facility role</dt><dd>{ROLE_LABELS[String(role ?? "").toLowerCase()] ?? "No access"}</dd></div>
            <div><dt>Last sign-in</dt><dd>{session?.user?.last_sign_in_at ? new Date(session.user.last_sign_in_at).toLocaleString() : "—"}</dd></div>
            <div><dt>Authentication</dt><dd>Supabase Auth · passwords are never stored by this app</dd></div>
          </dl>
          <div className="form-actions">
            <button type="button" className="secondary-button" onClick={sendPasswordReset}>Send password reset email</button>
            <button type="button" className="secondary-button" onClick={() => void supabase?.auth.signOut({ scope: "global" })}>Sign out of all sessions</button>
          </div>
        </section>
      )}
    </>
  );
}
