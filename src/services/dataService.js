import { supabase } from "./supabase.js";

export const ROLES = ["owner", "admin", "manager", "member", "viewer"];
export const ROLE_LABELS = {
  owner: "Owner",
  admin: "Administrator",
  manager: "Manager",
  member: "Member",
  viewer: "Viewer"
};
export const MANAGE_ROLES = ["owner", "admin", "manager"];
export const ADMIN_ROLES = ["owner", "admin"];

export const METRIC_DEFS = [
  { key: "air_temperature_c", label: "Air temperature", short: "Temp", unit: "°C", precision: 1 },
  { key: "relative_humidity_percent", label: "Relative humidity", short: "Humidity", unit: "%", precision: 1 },
  { key: "grain_temperature_c", label: "Grain temperature", short: "Grain temp", unit: "°C", precision: 1 },
  { key: "grain_moisture_percent", label: "Grain moisture", short: "Moisture", unit: "%", precision: 1 }
];

export const CROP_TYPES = ["Maize", "Rice", "Wheat", "Beans", "Sorghum", "Coffee", "Soybean", "Groundnut", "Other"];

// Default, crop-specific thresholds used when a facility has not configured its own.
// These are starting points only: every value can be edited per facility and crop in Settings.
export const DEFAULT_THRESHOLDS = {
  Maize: {
    air_temperature_c: { warning_min: 5, warning_max: 30, critical_min: 0, critical_max: 35 },
    relative_humidity_percent: { warning_min: 30, warning_max: 65, critical_min: 20, critical_max: 75 },
    grain_temperature_c: { warning_max: 25, critical_max: 30 },
    grain_moisture_percent: { warning_max: 13.5, critical_max: 15 }
  },
  Rice: {
    air_temperature_c: { warning_min: 5, warning_max: 30, critical_min: 0, critical_max: 35 },
    relative_humidity_percent: { warning_min: 30, warning_max: 65, critical_min: 20, critical_max: 75 },
    grain_temperature_c: { warning_max: 25, critical_max: 30 },
    grain_moisture_percent: { warning_max: 13.5, critical_max: 14.5 }
  },
  Wheat: {
    air_temperature_c: { warning_min: 5, warning_max: 28, critical_min: 0, critical_max: 32 },
    relative_humidity_percent: { warning_min: 30, warning_max: 60, critical_min: 20, critical_max: 70 },
    grain_temperature_c: { warning_max: 24, critical_max: 28 },
    grain_moisture_percent: { warning_max: 12.5, critical_max: 14 }
  },
  Beans: {
    air_temperature_c: { warning_min: 5, warning_max: 28, critical_min: 0, critical_max: 33 },
    relative_humidity_percent: { warning_min: 30, warning_max: 65, critical_min: 20, critical_max: 75 },
    grain_temperature_c: { warning_max: 24, critical_max: 28 },
    grain_moisture_percent: { warning_max: 13, critical_max: 15 }
  },
  Other: {
    air_temperature_c: { warning_min: 5, warning_max: 30, critical_min: 0, critical_max: 35 },
    relative_humidity_percent: { warning_min: 30, warning_max: 65, critical_min: 20, critical_max: 75 },
    grain_temperature_c: { warning_max: 25, critical_max: 30 },
    grain_moisture_percent: { warning_max: 13.5, critical_max: 15 }
  }
};

export const notificationSeverityTone = { info: "info", warning: "warning", critical: "critical" };
export const NOTIFICATION_CATEGORIES = ["environmental", "connectivity", "system", "activity", "storage"];

const MIGRATION_FILE = "supabase/migrations/newest_base44.sql";

export function describeError(error) {
  const message = error?.message ?? String(error ?? "Unknown error");
  if (/infinite recursion/i.test(message)) {
    return `${message}. The facility-membership policies are recursive. Apply ${MIGRATION_FILE} to install the corrected SECURITY DEFINER helpers.`;
  }
  if (/relation .* does not exist|Could not find the table|schema cache|column .* does not exist|Could not find the .* column/i.test(message)) {
    return `${message}. The database is missing objects this build expects — apply ${MIGRATION_FILE}.`;
  }
  if (/row-level security|permission denied/i.test(message)) {
    return `${message}. Your facility role does not permit this action.`;
  }
  return message;
}

export function isSetupError(error) {
  const message = error?.message ?? "";
  return /infinite recursion|does not exist|schema cache|Could not find/i.test(message);
}

export function normalizeRole(role) {
  const value = String(role ?? "").toLowerCase();
  return ROLES.includes(value) ? value : "viewer";
}

export function canManage(role) {
  return MANAGE_ROLES.includes(normalizeRole(role));
}

export function canAdminister(role) {
  return ADMIN_ROLES.includes(normalizeRole(role));
}

const client = () => {
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase;
};

/* ------------------------------------------------------------------ */
/* Facilities and memberships                                         */
/* ------------------------------------------------------------------ */

export async function fetchFacilities() {
  const { data, error } = await client().from("facilities").select("*").order("name");
  if (error) throw error;
  return data ?? [];
}

export async function fetchFacilityRole(facilityId, userId) {
  if (!facilityId || !userId) return null;
  const { data, error } = await client()
    .from("facility_members")
    .select("role,user_id,facility_id")
    .eq("facility_id", facilityId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data?.role ?? null;
}

export async function fetchFacilityMembers(facilityId) {
  if (!facilityId) return [];
  const { data, error } = await client()
    .from("facility_members")
    .select("*")
    .eq("facility_id", facilityId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function createFacility({ name, location, description, timezone }) {
  const { data, error } = await client().rpc("create_facility", {
    p_name: name,
    p_location: location ?? null,
    p_description: description ?? null,
    p_timezone: timezone || "Africa/Kigali"
  });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

export async function updateFacility(facilityId, patch) {
  const { data, error } = await client().from("facilities").update(patch).eq("id", facilityId).select("*").first();
  if (error) throw error;
  return data;
}

export async function inviteFacilityMember(facilityId, email, role) {
  const { data, error } = await client().rpc("invite_facility_member", {
    p_facility_id: facilityId,
    p_email: email,
    p_role: role
  });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

export async function updateMemberRole(memberId, role) {
  const { error } = await client().from("facility_members").update({ role }).eq("id", memberId);
  if (error) throw error;
}

export async function removeFacilityMember(memberId) {
  const { error } = await client().from("facility_members").delete().eq("id", memberId);
  if (error) throw error;
}

/* ------------------------------------------------------------------ */
/* Devices                                                            */
/* ------------------------------------------------------------------ */

export const DEVICE_COLUMNS =
  "id,device_id,facility_id,batch_id,device_name,device_type,sensor_type,firmware_version,is_active,device_status,last_seen_at,installed_at,notes,created_at,updated_at";

export async function fetchDevices(facilityId) {
  if (!facilityId) return [];
  const { data, error } = await client()
    .from("devices")
    .select(DEVICE_COLUMNS)
    .eq("facility_id", facilityId)
    .order("device_name");
  if (error) throw error;
  return data ?? [];
}

export async function createDevice(input) {
  const { data, error } = await client()
    .from("devices")
    .insert({
      device_id: input.device_id.trim().toLowerCase(),
      facility_id: input.facility_id,
      device_name: input.device_name,
      device_type: input.device_type || "ESP32-S3 + DHT22",
      sensor_type: input.sensor_type || "DHT22",
      batch_id: input.batch_id || null,
      is_active: input.is_active ?? true,
      device_status: input.device_status || "OFFLINE",
      notes: input.notes || null
    })
    .select(DEVICE_COLUMNS)
    .single();
  if (error) throw error;
  return data;
}

export async function updateDevice(id, patch) {
  const { data, error } = await client().from("devices").update(patch).eq("id", id).select(DEVICE_COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function deleteDevice(id) {
  const { error } = await client().from("devices").delete().eq("id", id);
  if (error) throw error;
}

export async function fetchThresholds(facilityId) {
  if (!facilityId) return [];
  const { data, error } = await client()
    .from("monitoring_thresholds")
    .select("*")
    .eq("facility_id", facilityId)
    .order("crop_type", { ascending: true, nullsFirst: true });
  if (error) throw error;
  return data ?? [];
}

export async function fetchDeviceReadings(deviceId, limit = 200) {
  const { data, error } = await client()
    .from("storage_readings")
    .select("id,device_id,facility_id,batch_id,air_temperature_c,relative_humidity_percent,grain_temperature_c,grain_moisture_percent,wifi_rssi_dbm,sensor_status,device_status,measured_at")
    .eq("device_id", deviceId)
    .order("measured_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function fetchDeviceEvents(deviceId, limit = 20) {
  const { data, error } = await client()
    .from("activity_log")
    .select("*")
    .eq("entity_type", "device")
    .eq("entity_id", deviceId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

/* ------------------------------------------------------------------ */
/* Storage batches                                                    */
/* ------------------------------------------------------------------ */

export async function fetchBatches(facilityId) {
  if (!facilityId) return [];
  const { data, error } = await client()
    .from("storage_batches")
    .select("*")
    .eq("facility_id", facilityId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function createBatch(values) {
  const { data, error } = await client()
    .from("storage_batches")
    .insert({
      facility_id: values.facility_id,
      batch_name: values.batch_name,
      batch_code: values.batch_code || null,
      crop_type: values.crop_type,
      crop_variety: values.crop_variety || null,
      quantity_kg: Number(values.quantity_kg),
      storage_start_date: values.storage_start_date || null,
      batch_status: values.batch_status || "ACTIVE",
      notes: values.notes || null
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function updateBatch(id, patch) {
  const { data, error } = await client().from("storage_batches").update(patch).eq("id", id).select("*").single();
  if (error) throw error;
  return data;
}

export async function archiveBatch(id, status = "ARCHIVED") {
  return updateBatch(id, { batch_status: status, completed_at: status === "COMPLETED" ? new Date().toISOString() : null });
}

export async function fetchInspections(batchId) {
  const { data, error } = await client()
    .from("batch_inspections")
    .select("*")
    .eq("batch_id", batchId)
    .order("inspected_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function createInspection(values) {
  const { data, error } = await client()
    .from("batch_inspections")
    .insert({
      batch_id: values.batch_id,
      facility_id: values.facility_id,
      inspected_at: values.inspected_at || new Date().toISOString(),
      inspector_name: values.inspector_name || null,
      note: values.note || null,
      grain_temperature_c: values.grain_temperature_c === "" ? null : Number(values.grain_temperature_c),
      grain_moisture_percent: values.grain_moisture_percent === "" ? null : Number(values.grain_moisture_percent)
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

/* ------------------------------------------------------------------ */
/* Thresholds                                                         */
/* ------------------------------------------------------------------ */

export async function upsertThresholds(rows) {
  if (!rows.length) return [];
  const { data, error } = await client()
    .from("monitoring_thresholds")
    .upsert(rows, { onConflict: "facility_id,metric,crop_type" })
    .select("*");
  if (error) throw error;
  return data ?? [];
}

export function thresholdFor(thresholds, metric, cropType) {
  const rows = (thresholds ?? []).filter((row) => row.metric === metric);
  const crop = (cropType ?? "").toLowerCase();
  const match = rows.find((row) => (row.crop_type ?? "").toLowerCase() === crop && crop);
  const fallback = rows.find((row) => !row.crop_type);
  const stored = match ?? fallback ?? null;
  if (stored) {
    return {
      warning_min: stored.warning_min,
      warning_max: stored.warning_max,
      critical_min: stored.critical_min,
      critical_max: stored.critical_max
    };
  }
  const defaults = DEFAULT_THRESHOLDS[cropType] ?? DEFAULT_THRESHOLDS.Maize;
  return defaults?.[metric] ?? { warning_min: null, warning_max: null, critical_min: null, critical_max: null };
}

export function evaluateMetric(value, limits) {
  if (value === null || value === undefined || Number.isNaN(Number(value)) || !limits) return "unknown";
  const number = Number(value);
  const { critical_min: cMin, critical_max: cMax, warning_min: wMin, warning_max: wMax } = limits;
  if ((cMax !== null && cMax !== undefined && number > cMax) || (cMin !== null && cMin !== undefined && number < cMin)) return "critical";
  if ((wMax !== null && wMax !== undefined && number > wMax) || (wMin !== null && wMin !== undefined && number < wMin)) return "warning";
  return "normal";
}

export function worstStatus(statuses) {
  if (statuses.includes("critical")) return "critical";
  if (statuses.includes("warning")) return "warning";
  if (statuses.every((status) => status === "unknown")) return "unknown";
  return "normal";
}

export function evaluateReading(reading, thresholds, cropType) {
  if (!reading) return { status: "unknown", metrics: {} };
  const metrics = {};
  METRIC_DEFS.forEach((metric) => {
    const value = reading[metric.key];
    metrics[metric.key] = evaluateMetric(value, thresholdFor(thresholds, metric.key, cropType));
  });
  return { status: worstCondition(Object.values(metrics)), metrics };
}

function worstCondition(statuses) {
  if (statuses.includes("critical")) return "critical";
  if (statuses.includes("warning")) return "warning";
  if (statuses.every((status) => status === "unknown")) return "unknown";
  return "normal";
}

/* ------------------------------------------------------------------ */
/* Notifications                                                      */
/* ------------------------------------------------------------------ */

export async function fetchNotifications(facilityId, userId, limit = 200) {
  if (!facilityId) return [];
  const { data, error } = await client()
    .from("notifications")
    .select("*")
    .eq("facility_id", facilityId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).filter((row) => !row.user_id || row.user_id === userId);
}

export async function fetchUnreadNotificationCount(facilityId, userId) {
  if (!facilityId || !userId) return 0;
  const { count, error } = await client()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("facility_id", facilityId)
    .eq("is_read", false)
    .or(`user_id.is.null,user_id.eq.${userId}`);
  if (error) throw error;
  return count ?? 0;
}

export async function markNotificationRead(id) {
  const { error } = await client()
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

export async function markAllNotificationsRead(facilityId) {
  const { error } = await client()
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("facility_id", facilityId)
    .eq("is_read", false);
  if (error) throw error;
}

export async function deleteNotification(notificationId) {
  const { error } = await client().from("notifications").delete().eq("id", notificationId);
  if (error) throw error;
}

export async function fetchNotificationSettings(facilityId) {
  if (!facilityId) return [];
  const { data, error } = await client().from("notification_settings").select("*").eq("facility_id", facilityId);
  if (error) throw error;
  return data ?? [];
}

export async function saveNotificationSettings(rows) {
  const { data, error } = await client()
    .from("notification_settings")
    .upsert(rows, { onConflict: "facility_id,category" })
    .select("*");
  if (error) throw error;
  return data ?? [];
}

/* ------------------------------------------------------------------ */
/* Activity log                                                       */
/* ------------------------------------------------------------------ */

export async function fetchActivity(facilityId, limit = 12) {
  if (!facilityId) return [];
  const { data, error } = await client()
    .from("activity_log")
    .select("*")
    .eq("facility_id", facilityId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function logActivity({ facilityId, action, entityType, entityId, summary }) {
  if (!supabase || !facilityId) return;
  try {
    await supabase.from("activity_log").insert({
      facility_id: facilityId,
      action,
      entity_type: entityType,
      entity_id: entityId ? String(entityId) : null,
      summary
    });
  } catch {
    // Activity logging must never block the primary action.
  }
}

/* ------------------------------------------------------------------ */
/* Profile                                                            */
/* ------------------------------------------------------------------ */

export async function fetchProfile(userId) {
  const { data, error } = await client().from("user_profiles").select("*").eq("id", userId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveProfile(userId, patch) {
  const { data, error } = await client()
    .from("user_profiles")
    .upsert({ id: userId, ...patch, updated_at: new Date().toISOString() })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function uploadAvatar(userId, file) {
  const extension = (file.name.split(".").pop() || "png").toLowerCase();
  const path = `${userId}/avatar-${Date.now()}.${extension}`;
  const { error } = await client().storage.from("avatars").upload(path, file, { upsert: true, cacheControl: "3600" });
  if (error) throw error;
  const { data } = client().storage.from("avatars").getPublicUrl(path);
  return data?.publicUrl ?? null;
}
