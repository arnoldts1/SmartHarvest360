import React, { useEffect, useRef, useState } from "react";
import { Camera, LogOut, Mail, ShieldCheck, UserRound } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { ErrorNotice, Field, LoadingBlock, PageHeading } from "../components/ui.jsx";
import { supabase } from "../services/supabase.js";
import { ROLE_LABELS, describeError, fetchProfile, saveProfile, uploadAvatar } from "../services/dataService.js";
import { formatKigaliTime } from "../services/monitoringService.js";

export default function Profile() {
  const { session, userId, facilities, facilityId, role, pushToast } = useWorkspace();
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({ full_name: "", phone: "" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = React.useRef(null);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    fetchProfile(userId)
      .then((row) => {
        if (cancelled) return;
        setProfile(row);
        setForm({
          full_name: row?.full_name ?? session?.user?.user_metadata?.full_name ?? "",
          phone: row?.phone ?? ""
        });
      })
      .catch((loadError) => {
        if (!cancelled) setError(describeError(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, session]);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await saveProfile(userId, {
        full_name: form.full_name,
        phone: form.phone || null,
        email: session?.user?.email ?? null
      });
      setProfile(saved);
      pushToast("Profile updated.");
    } catch (saveError) {
      setError(describeError(saveError));
    } finally {
      setBusy(false);
    }
  };

  const changeAvatar = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const url = await uploadAvatar(userId, file);
      const saved = await saveProfile(userId, { avatar_url: url });
      setProfile(saved);
      pushToast("Profile picture updated.");
    } catch (uploadError) {
      setError(describeError(uploadError));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const sendReset = async () => {
    if (!supabase || !session?.email) return;
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(session.email, {
      redirectTo: `${window.location.origin}/reset-password`
    });
    if (resetError) pushToast(describeError(resetError), "error");
    else pushToast("Password reset email sent.");
  };

  const changePassword = async () => {
    if (!supabase || !session?.user?.email) return;
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(session.user.email, {
      redirectTo: `${window.location.origin}/reset-password`
    });
    if (resetError) pushToast(describeError(resetError), "error");
    else pushToast("Password reset email sent.");
  };

  const email = session?.user?.email ?? "Account";
  const displayName = form.full_name || email.split("@")[0];
  const initials = displayName.slice(0, 2).toUpperCase();
  const memberFacilities = facilities.filter((item) => item.id === facilityId);

  return (
    <>
      <PageHeading eyebrow="Account" title="Profile" description="Your personal SmartHarvest 360 account details." />
      {error && <ErrorNotice message={error} title="Could not load profile" />}

      {loading ? (
        <LoadingBlock rows={3} label="Loading profile" />
      ) : (
        <div className="detail-grid">
          <section className="panel profile-panel">
            <div className="profile-avatar">
              {profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials}
            </div>
            <h2>{displayName}</h2>
            <p>{email}</p>
            <span className="role-chip">{ROLE_LABELS[String(role ?? "").toLowerCase()] ?? "No facility role"}</span>
            <div className="form-actions">
              <button type="button" className="secondary-button" onClick={() => fileRef.current?.click()} disabled={busy}>Change picture</button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setBusy(true);
                  try {
                    const url = await uploadAvatar(userId, file);
                    const saved = await saveProfile(userId, { avatar_url: url });
                    setProfile(saved);
                    pushToast("Profile picture updated.");
                  } catch (uploadError) {
                    setError(describeError(uploadError));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </div>
            <dl className="detail-list">
              <div><dt>Email</dt><dd>{email}</dd></div>
              <div><dt>Facility role</dt><dd>{ROLE_LABELS[String(role ?? "").toLowerCase()] ?? "No access"}</dd></div>
              <div><dt>Account created</dt><dd>{session?.user?.created_at ? formatKigaliTime(session.user.created_at) : "—"}</dd></div>
              <div><dt>Assigned facilities</dt><dd>{memberFacilities.length ? memberFacilities.map((item) => item.name).join(", ") : "None"}</dd></div>
            </dl>
          </section>

          <div className="detail-main">
            <section className="panel">
              <header className="panel-heading"><div><span className="eyebrow">Personal information</span><h2>Contact details</h2></div></header>
              <form className="form-grid" onSubmit={save}>
                <Field label="Full name"><input value={form.full_name} onChange={(event) => setForm({ ...form, full_name: event.target.value })} /></Field>
                <Field label="Email address"><input value={email} readOnly disabled /></Field>
                <Field label="Phone number"><input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="+250 ..." /></Field>
                <Field label="Role"><input value={ROLE_LABELS[String(role ?? "").toLowerCase()] ?? "No access"} readOnly disabled /></Field>
                <div className="form-actions span-2">
                  <button type="submit" className="primary-button compact" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
                </div>
              </form>
            </section>

            <section className="panel">
              <header className="panel-heading"><div><span className="eyebrow">Security</span><h2>Password and session</h2></div></header>
              <dl className="detail-list">
                <div><dt>Account created</dt><dd>{session?.user?.created_at ? formatKigaliTime(session.user.created_at) : "—"}</dd></div>
                <div><dt>Role at this facility</dt><dd>{ROLE_LABELS[String(role ?? "").toLowerCase()] ?? "No access"}</dd></div>
              </dl>
              <div className="form-actions">
                <button type="button" className="secondary-button" onClick={changePassword} disabled={busy}>Send password reset email</button>
                <button type="button" className="secondary-button" onClick={() => void supabase?.auth.signOut()}>Sign out</button>
              </div>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
