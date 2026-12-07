import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { supabase } from "../services/supabase.js";
import {
  canAdminister,
  canManage,
  describeError,
  fetchBatches,
  fetchDevices,
  fetchFacilities,
  fetchThresholds
} from "../services/dataService.js";

const WorkspaceContext = createContext(null);

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return value;
}

const unreadQuery = (facilityId) =>
  supabase.from("notifications").select("id", { count: "exact", head: true }).eq("facility_id", facilityId).eq("is_read", false);

export function WorkspaceProvider({ session, children }) {
  const userId = session?.user?.id ?? null;
  const [facilities, setFacilities] = useState([]);
  const [facilityId, setFacilityId] = useState("");
  const [role, setRole] = useState(null);
  const [devices, setDevices] = useState([]);
  const [batches, setBatches] = useState([]);
  const [thresholds, setThresholds] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toasts, setToasts] = useState([]);
  const [theme, setTheme] = useState(() => (localStorage.getItem("smartharvest-theme") === "dark" ? "dark" : "light"));

  const pushToast = useCallback((message, tone = "success") => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem("smartharvest-theme", theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#101b15" : "#0b4b35");
  }, [theme]);

  const toggleTheme = useCallback(() => setTheme((current) => (current === "dark" ? "light" : "dark")), []);

  const refreshFacilities = useCallback(async () => {
    if (!supabase || !userId) {
      setLoading(false);
      return [];
    }
    setLoading(true);
    setError("");
    try {
      const items = await fetchFacilities();
      setFacilities(items);
      setFacilityId((current) => {
        const remembered = localStorage.getItem("smartharvest-facility");
        if (current && items.some((item) => item.id === current)) return current;
        if (remembered && items.some((item) => item.id === remembered)) return remembered;
        return items[0]?.id ?? "";
      });
      return items;
    } catch (loadError) {
      setError(describeError(loadError));
      setFacilities([]);
      return [];
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const refreshFacility = useCallback(async () => {
    if (!supabase || !facilityId || !userId) {
      setRole(null);
      setDevices([]);
      setBatches([]);
      setThresholds([]);
      setUnreadCount(0);
      return;
    }
    const [roleResult, deviceResult, batchResult, thresholdResult, notificationResult] = await Promise.allSettled([
      supabase.from("facility_members").select("role").eq("facility_id", facilityId).eq("user_id", userId).maybeSingle(),
      fetchDevices(facilityId),
      fetchBatches(facilityId),
      fetchThresholds(facilityId),
      unreadQuery(facilityId)
    ]);
    setRole(roleResult.status === "fulfilled" ? roleResult.value.data?.role ?? null : null);
    if (deviceResult.status === "fulfilled") setDevices(deviceResult.value);
    if (batchResult.status === "fulfilled") setBatches(batchResult.value);
    if (thresholdResult.status === "fulfilled") setThresholds(thresholdResult.value);
    setUnreadCount(notificationResult.status === "fulfilled" ? notificationResult.value.count ?? 0 : 0);
    const failure = [roleResult, deviceResult, batchResult, thresholdResult, notificationResult].find((entry) => entry.status === "rejected");
    if (failure) setError(describeError(failure.reason));
  }, [facilityId, userId]);

  useEffect(() => {
    void refreshFacilities();
  }, [refreshFacilities]);

  useEffect(() => {
    if (facilityId) localStorage.setItem("smartharvest-facility", facilityId);
    void refreshFacility();
  }, [facilityId, refreshFacility]);

  useEffect(() => {
    if (!supabase || !facilityId) return undefined;
    const channel = supabase
      .channel(`workspace-notifications-${facilityId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `facility_id=eq.${facilityId}` }, () => {
        void refreshFacility();
      })
      .subscribe();
    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [facilityId, refreshFacility]);

  const facility = useMemo(() => facilities.find((item) => item.id === facilityId) ?? null, [facilities, facilityId]);

  const value = useMemo(
    () => ({
      session,
      userId,
      facilities,
      facility,
      facilityId,
      selectFacility: setFacilityId,
      role,
      canManage: canManage(role),
      canAdminister: canAdminister(role),
      devices,
      batches,
      thresholds,
      unreadCount,
      loading,
      error,
      setError,
      refreshFacilities,
      refreshFacility,
      theme,
      toggleTheme,
      toasts,
      pushToast,
      dismissToast
    }),
    [
      session,
      userId,
      facilities,
      facility,
      facilityId,
      role,
      devices,
      batches,
      thresholds,
      unreadCount,
      loading,
      error,
      refreshFacilities,
      refreshFacility,
      theme,
      toggleTheme,
      toasts,
      pushToast,
      dismissToast
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
