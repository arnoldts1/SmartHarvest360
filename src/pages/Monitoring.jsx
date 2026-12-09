import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, Radio, Sparkles, Thermometer, Wifi } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { useReadings } from "../hooks/useReadings.js";
import { ConditionBadge, EmptyState, ErrorNotice, LoadingBlock } from "../components/ui.jsx";
import { EnvironmentChart } from "../components/charts.jsx";
import { formatKigaliTime } from "../services/monitoringService.js";
import { evaluateMetric, thresholdFor } from "../services/dataService.js";

const RANGES = {
  "1 hour": 60 * 60000,
  "6 hours": 6 * 60 * 60000,
  "24 hours": 24 * 60 * 60000,
  "7 days": 7 * 24 * 60 * 60000
};

const METRIC_ROWS = [
  { key: "air_temperature_c", label: "Air temperature", unit: "°C" },
  { key: "relative_humidity_percent", label: "Relative humidity", unit: "%" },
  { key: "grain_temperature_c", label: "Grain temperature", unit: "°C" },
  { key: "grain_moisture_percent", label: "Grain moisture", unit: "%" }
];

function formatRange(min, max) {
  if ((min === null || min === undefined) && (max === null || max === undefined)) return "Not configured";
  const low = min === null || min === undefined ? "—" : Number(min).toFixed(1);
  const high = max === null || max === undefined ? "—" : Number(max).toFixed(1);
  return `${low} – ${high}`;
}

function formatValue(value, unit) {
  if (value === null || value === undefined) return "—";
  return `${Number(value).toFixed(1)} ${unit}`;
}

function relativeTime(value) {
  if (!value) return "—";
  const minutes = Math.round((Date.now() - Date.parse(value)) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

function deviceStatusTone(status) {
  if (status === "ONLINE") return "good";
  if (status === "ERROR") return "bad";
  return "neutral";
}

export default function Monitoring() {
  const { devices, batches, thresholds, facility, facilityId } = useWorkspace();
  const [deviceId, setDeviceId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [range, setRange] = useState("24 hours");
  const from = useMemo(() => new Date(Date.now() - RANGES[range]).toISOString(), [range]);
  const { readings, latest, loading, error, realtimeState, reload } = useReadings({ facilityId, deviceId, batchId, from, limit: 1200 });

  const selectedDevice = devices.find((item) => item.device_id === deviceId) ?? null;
  const deviceStatus = String(selectedDevice?.device_status ?? (latest ? "ONLINE" : "UNKNOWN")).toUpperCase();
  const cropType = batches.find((batch) => batch.id === latest?.batch_id)?.crop_type ?? batches[0]?.crop_type ?? "Maize";

  return (
    <>
      <section className="page-heading">
        <div>
          <span className="eyebrow">{facility ? facility.name : "Live monitoring"}</span>
          <h1>Live monitoring</h1>
          <p>Real-time environmental conditions reported by your connected devices.</p>
        </div>
        <div className="heading-actions">
          <Link
            className="secondary-button"
            to={`/assistant?range=${range === "1 hour" ? "1h" : range === "7 days" ? "7d" : "24h"}${batchId ? `&batchId=${batchId}` : ""}&prompt=${encodeURIComponent(`Analyse live sensor readings for ${range} and highlight any anomalies or missing data.`)}`}
          >
            <Sparkles size={15} />Analyse with AI
          </Link>
          <label className="range-select">
            <span>Period</span>
            <select value={range} onChange={(event) => setRange(event.target.value)}>
              {Object.keys(RANGES).map((label) => <option key={label}>{label}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="filter-bar" aria-label="Monitoring filters">
        <label>
          Device
          <select value={deviceId} onChange={(event) => setDeviceId(event.target.value)}>
            <option value="">All devices</option>
            {devices.map((item) => <option key={item.id} value={item.device_id}>{item.device_name}</option>)}
          </select>
        </label>
        <label>
          Storage batch
          <select value={batchId} onChange={(event) => setBatchId(event.target.value)}>
            <option value="">All batches</option>
            {batches.map((item) => <option key={item.id} value={item.id}>{item.batch_name}</option>)}
          </select>
        </label>
        <span className={`connection-chip ${realtimeState === "SUBSCRIBED" ? "on" : "off"}`}>
          <i />{realtimeState === "SUBSCRIBED" ? "Live updates on" : `Live updates ${String(realtimeState).toLowerCase()}`}
        </span>
      </section>

      {error && <ErrorNotice message={error} onRetry={reload} title="Could not load monitoring data" />}

      <section className="status-grid">
        <div className="status-card">
          <div className="status-icon"><Wifi size={19} /></div>
          <div>
            <span>Device</span>
            <strong className={deviceStatusTone(deviceStatus)}><i />{deviceStatus}</strong>
            <small>{selectedDevice ? `${selectedDevice.device_name} · ${selectedDevice.device_id}` : `${devices.length} device(s) in this facility`}</small>
          </div>
        </div>
        <div className="status-card">
          <div className="status-icon"><Radio size={19} /></div>
          <div>
            <span>Last communication</span>
            <strong>{relativeTime(latest?.measured_at)}</strong>
            <small>{latest ? formatKigaliTime(latest.measured_at) : "No readings received"}</small>
          </div>
        </div>
        <div className="status-card">
          <div className="status-icon"><Activity size={19} /></div>
          <div>
            <span>Sensor status</span>
            <strong className={latest?.sensor_status === "OK" ? "good" : "neutral"}>{latest?.sensor_status ?? "UNAVAILABLE"}</strong>
            <small>{latest?.wifi_rssi_dbm !== null && latest?.wifi_rssi_dbm !== undefined ? `Wi-Fi signal ${latest.wifi_rssi_dbm} dBm` : "Signal not reported"}</small>
          </div>
        </div>
      </section>

      <section className="metrics-grid four">
        {METRIC_ROWS.map((metric) => {
          const limits = thresholdFor(thresholds, metric.key, cropType);
          const status = evaluateMetric(latest?.[metric.key], limits);
          return (
            <article className="metric-card" key={metric.key}>
              <div className="metric-label"><Thermometer size={16} /><span>{metric.label}</span></div>
              <strong>
                {latest?.[metric.key] === null || latest?.[metric.key] === undefined ? "—" : Number(latest[metric.key]).toFixed(1)}
                {latest?.[metric.key] !== null && latest?.[metric.key] !== undefined && <small>{metric.unit}</small>}
              </strong>
              <ConditionBadge condition={status} />
            </article>
          );
        })}
      </section>

      <EnvironmentChart readings={readings} range={range} title={`Temperature and humidity · ${range}`} loading={loading} showGrain />

      <section className="panel">
        <header className="panel-heading">
          <div><span className="eyebrow">Historical readings</span><h2>Latest measurements</h2></div>
          <span className="table-caption">Africa/Kigali</span>
        </header>
        {loading ? (
          <LoadingBlock rows={4} label="Loading readings" />
        ) : readings.length ? (
          <div className="responsive-table">
            <table>
              <thead>
                <tr><th>Measured at</th><th>Device</th><th>Air temp.</th><th>Humidity</th><th>Grain temp</th><th>Moisture</th><th>Sensor</th></tr>
              </thead>
              <tbody>
                {[...readings].reverse().slice(0, 25).map((row) => (
                  <tr key={row.id}>
                    <td>{formatKigaliTime(row.measured_at)}</td>
                    <td>{devices.find((item) => item.device_id === row.device_id)?.device_name ?? row.device_id}</td>
                    <td>{formatValue(row.air_temperature_c, "°C")}</td>
                    <td>{formatValue(row.relative_humidity_percent, "%")}</td>
                    <td>{formatValue(row.grain_temperature_c, "°C")}</td>
                    <td>{formatValue(row.grain_moisture_percent, "%")}</td>
                    <td><span className={`table-status ${String(row.sensor_status ?? "").toLowerCase()}`}>{row.sensor_status ?? "—"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<Radio size={22} />} title="No readings in this period" description="Choose a longer period or wait for the next device upload." />
        )}
      </section>

      <section className="panel">
        <header className="panel-heading">
          <div><span className="eyebrow">Configured limits · {cropType}</span><h2>Environmental thresholds</h2></div>
        </header>
        <div className="responsive-table">
          <table>
            <thead><tr><th>Measurement</th><th>Warning range</th><th>Critical range</th></tr></thead>
            <tbody>
              {METRIC_ROWS.map((metric) => {
                const limits = thresholdFor(thresholds, metric.key, cropType);
                return (
                  <tr key={metric.key}>
                    <td>{metric.label}</td>
                    <td>{formatRange(limits.warning_min, limits.warning_max)}</td>
                    <td>{formatRange(limits.critical_min, limits.critical_max)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
