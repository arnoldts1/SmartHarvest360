import React, { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { WorkspaceProvider, useWorkspace } from "./context/WorkspaceContext.jsx";
import Layout from "./components/Layout.jsx";
import { Brand, ToastViewport } from "./components/ui.jsx";
import { AuthCallback, Login } from "./pages/Auth.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Monitoring from "./pages/Monitoring.jsx";
import Calendar from "./pages/Calendar.jsx";
import Analytics from "./pages/Analytics.jsx";
import Devices from "./pages/Devices.jsx";
import DeviceDetail from "./pages/DeviceDetail.jsx";
import Batches from "./pages/Batches.jsx";
import BatchDetail from "./pages/BatchDetail.jsx";
import Notifications from "./pages/Notifications.jsx";
import Settings from "./pages/Settings.jsx";
import Profile from "./pages/Profile.jsx";
import Assistant from "./pages/Assistant.jsx";
import { supabase } from "./services/supabase.js";
import "./styles.css";

function Toasts() {
  const { toasts, dismissToast } = useWorkspace();
  return <ToastViewport toasts={toasts} onDismiss={dismissToast} />;
}

function AppShell({ session }) {
  return (
    <WorkspaceProvider session={session}>
      <Layout />
      <Toasts />
    </WorkspaceProvider>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [sessionError, setSessionError] = useState("");

  useEffect(() => {
    if (!supabase) {
      setReady(true);
      return undefined;
    }
    let active = true;
    let authEventReceived = false;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      authEventReceived = true;
      if (!active) return;
      setSession(nextSession);
      setSessionError("");
      setReady(true);
    });
    void supabase.auth
      .getSession()
      .then(({ data: sessionData, error }) => {
        if (!active || authEventReceived) return;
        if (error) {
          console.error("Unable to restore the Supabase session:", error.message);
          setSessionError(`Unable to restore your session: ${error.message}`);
        } else {
          setSessionError("");
        }
        setSession(sessionData.session);
        setReady(true);
      })
      .catch((error) => {
        if (!active || authEventReceived) return;
        console.error("Unable to restore the Supabase session:", error);
        setSessionError(error instanceof Error ? `Unable to restore your session: ${error.message}` : "Unable to restore your session.");
        setSession(null);
        setReady(true);
      });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  if (!ready) {
    return <div className="boot-state"><span />Loading SmartHarvest 360…</div>;
  }

  if (!supabase) {
    return (
      <main className="login-page">
        <section className="login-card">
          <h1>Configuration required</h1>
          <p>Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in the environment to connect the application.</p>
        </section>
      </main>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={session ? <Navigate to="/dashboard" replace /> : <Login initialError={sessionError} />} />
        <Route path="/auth/callback" element={<AuthCallback session={session} ready={ready} error={sessionError} />} />
        <Route path="/reset-password" element={<Login resetPassword session={session} initialError={sessionError} />} />
        <Route path="/" element={<Navigate to={session ? "/dashboard" : "/login"} replace />} />
        <Route element={session ? <AppShell session={session} /> : <Navigate to="/login" replace />}>
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="assistant" element={<Assistant />} />
          <Route path="monitoring" element={<Monitoring />} />
          <Route path="calendar" element={<Calendar />} />
          <Route path="history" element={<Navigate to="/calendar" replace />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="devices" element={<Devices />} />
          <Route path="devices/:deviceId" element={<DeviceDetail />} />
          <Route path="batches" element={<Batches />} />
          <Route path="batches/:batchId" element={<BatchDetail />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="settings" element={<Settings />} />
          <Route path="profile" element={<Profile />} />
        </Route>
        <Route path="*" element={<Navigate to={session ? "/dashboard" : "/login"} replace />} />
      </Routes>
    </BrowserRouter>
  );
}
