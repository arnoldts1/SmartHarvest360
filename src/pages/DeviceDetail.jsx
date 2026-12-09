import React, { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Activity, Droplets, Sparkles, Thermometer, Wifi } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { useReadings } from "../hooks/useReadings.js";
import { ConditionBadge, EmptyState, ErrorNotice, MetricCard, PageHeading } from "../components/ui.jsx";
import { EnvironmentChart } from "../components/charts.jsx";
import { addDaysToKey, dateKeyInKigali, formatKigaliTime, kigaliDateTimeToDate } from "../services/monitoringService.js";
import { evaluateMetric, fetchDeviceEvents, thresholdFor } from "../services/dataService.js";

export default function DeviceDetail() {
  const { deviceId: routeId } = useParams();
  const { devices, batches, thresholds, facility } = useWorkspace();
  const device = devices.find((item) => item.device_id === routeId) ?? null;
  const todayKey = dateKeyInKigali(new Date());
  const from = useMemo(() => kigaliDateTimeToDate(addDaysToKey(todayKey, -7)).toISOString(), [todayKey]);
  const { readings, latest, loading, error, realtimeState, reload } = useReadings({ facilityId: device?.facility_id, deviceId: device?.device_id, from, limit: 800 });
  const [events, setEvents] = useState([]);

  useEffect(() => {
    if (!device) return undefined;
    let cancelled = false;
    fetchDeviceEvents(device.device_id, 15)
      .then((data) => { if (!cancelled) setEvents(data); })
      .catch(() => { if (!cancelled) setEvents([]); });
    return () => { cancelled = true; };
  }, [device]);

  if (!device) {
    return (
      <EmptyState
        icon={<Wifi size={24} />}
        title="Device not found"
        description="This device is not registered in the selected facility."
        action={<Link className="secondary-button" to="/devices">Back to devices</Link>}
      />
    );
  }

  const cropType = "Maize";
  const temperatureLimits = thresholdFor([], "air_temperature_c", cropType);

  return (
    <>
      <PageHeading
        eyebrow="Device detail"
        title={device.device_name}
        description={`${device.device_id} · ${device.device_type ?? "ESP32 sensor"}`}
        actions={
          <div className="heading-actions">
            <Link
              className="secondary-button"
              to={`/assistant?range=7d${device.batch_id ? `&batchId=${device.batch_id}` : ""}&prompt=${encodeURIComponent(`Check connectivity, missing readings, and sensor trends for device ${device.device_name} (${device.device_id}) over the last 7 days.`)}`}
            >
              <Sparkles size={15} />Ask AI about device
            </Link>
            <Link className="secondary-button" to="/devices">Back to devices</Link>
          </div>
        }
      />

      {error && <ErrorNotice message={error} onRetry={reload} title="Could not load device readings" />}

      <section className="device-grid">
        <div className="panel">
          <header className="panel-heading">
            <div><span className="eyebrow">Device information</span><h2>Status</h2></div>
            <ConditionBadge condition={String(device.device_status ?? "").toUpperCase() === "ONLINE" ? "normal" : "warning"} label={device.device_status ?? "Unknown"} />
          </header>
          <dl className="detail-list">
            <div><dt>Device ID</dt><dd>{device.device_id}</dd></div>
            <div><dt>Type</dt><dd>{device.device_type ?? "—"}</dd></div>
            <div><dt>Sensor</dt><dd>{device.sensor_type ?? "—"}</dd></div>
            <div><dt>Firmware</dt><dd>{device.firmware_version ?? "—"}</dd></div>
            <div><dt>Storage batch</dt><dd>{device.batch_id ? "Assigned" : "Unassigned"}</dd></div>
            <div><dt>Last communication</dt><dd>{device.last_seen_at ? formatKigaliTime(device.last_seen_at) : "Never"}</dd></div>
            <div><dt>Registered</dt><dd>{device.created_at ? formatKigaliTime(device.created_at) : "—"}</dd></div>
            <div><dt>Active</dt><dd>{device.is_active ? "Yes" : "No"}</dd></div>
          </dl>
        </div>

        <div className="detail-main">
          <ErrorNotice message={error} onRetry={reload} title="Could not load device readings" />
          <section className="metrics-grid four">
            <MetricCard label="Air temperature" value={latest?.air_temperature_c === null || latest?.air_temperature_c === undefined ? null : Number(latest.air_temperature_c).toFixed(1)} unit="°C" icon={<Thermometer size={16} />} />
            <MetricCard label="Relative humidity" value={latest?.relative_humidity_percent === null || latest?.relative_humidity_percent === undefined ? null : Number(latest.relative_humidity_percent).toFixed(1)} unit="%" icon={<Droplets size={16} />} />
            <MetricCard label="Grain temperature" value={latest?.grain_temperature_c === null || latest?.grain_temperature_c === undefined ? null : Number(latest.grain_temperature_c).toFixed(1)} unit="°C" icon={<Thermometer size={16} />} />
            <MetricCard label="Grain moisture" value={latest?.grain_moisture_percent === null || latest?.grain_moisture_percent === undefined ? null : Number(latest.grain_moisture_percent).toFixed(1)} unit="%" icon={<Droplets size={16} />} />
          </section>

          <EnvironmentChart readings={readings} range="Last 7 days" title="Sensor history" loading={loading} showGrain />

          <section className="panel">
            <header className="panel-heading">
              <div><span className="eyebrow">Connectivity</span><h2>Recent activity</h2></div>
              <span className={`connection-chip ${realtimeState === "SUBSCRIBED" ? "on" : "off"}`}><i />{realtimeState === "SUBSCRIBED" ? "Live" : String(realtimeState).toLowerCase()}</span>
            </header>
            {events.length ? (
              <ul className="activity-list">
                {events.map((event) => (
                  <li key={event.id}>
                    <span className="activity-dot" />
                    <div><strong>{event.summary ?? event.action}</strong><small>{formatKigaliTime(event.created_at)}</small></div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<Activity size={18} />} title="No connectivity events recorded" description="Device registrations and status changes appear here." />
            )}
          </section>
        </div>
      </section>
    </>
  );
}
