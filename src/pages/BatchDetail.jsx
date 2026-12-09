import React, { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Droplets, Package, ShieldCheck, Sparkles, Thermometer, Wifi } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { useReadings } from "../hooks/useReadings.js";
import { EmptyState, ErrorNotice, Field, LoadingBlock, MetricCard, PageHeading } from "../components/ui.jsx";
import { EnvironmentChart, MetricTrendChart } from "../components/charts.jsx";
import {
  addDaysToKey,
  dateKeyFromPeriod,
  dateKeyInKigali,
  formatKigaliTime,
  kigaliDateTimeToDate,
  readAverages,
  summarizeAverages
} from "../services/monitoringService.js";
import { supabase } from "../services/supabase.js";
import { createInspection, describeError, evaluateReading, fetchInspections, logActivity, updateBatch } from "../services/dataService.js";

const STATUS_OPTIONS = ["ACTIVE", "COMPLETED", "PLANNED", "ARCHIVED"];
const todayKey = () => new Date().toISOString().slice(0, 10);

export default function BatchDetail() {
  const { batchId: routeId } = useParams();
  const { facilityId, batches, devices, thresholds, canManage, refreshFacility, pushToast } = useWorkspace();
  const batch = batches.find((item) => item.id === routeId) ?? null;
  const dayKey = todayKey();
  const from = useMemo(() => new Date(Date.now() - 14 * 86400000).toISOString(), []);
  const { readings, latest, loading, error } = useReadings({ facilityId, batchId: routeId, from, limit: 800 });

  const [inspections, setInspections] = useState([]);
  const [dailyRows, setDailyRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [status, setStatus] = useState(batch?.batch_status ?? "ACTIVE");
  const [form, setForm] = useState({ inspected_at: dayKey, inspector_name: "", note: "", grain_temperature_c: "", grain_moisture_percent: "" });

  useEffect(() => {
    if (!batch || !supabase) return undefined;
    let cancelled = false;
    const to = new Date(Date.now() + 86400000).toISOString();
    Promise.all([fetchInspections(batch.id), readAverages(supabase, { facilityId, batchId: batch.id }, "DAILY", from, to)])
      .then(([inspectionRows, averages]) => {
        if (cancelled) return;
        setInspections(inspectionRows);
        setDailyRows(averages);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [batch, facilityId, from]);

  if (!batch) {
    return (
      <EmptyState
        icon={<Package size={24} />}
        title="Batch not found"
        description="This storage batch is not available in the selected facility."
        action={<Link className="secondary-button" to="/batches">Back to batches</Link>}
      />
    );
  }

  const assignedDevices = devices.filter((device) => device.batch_id === batch.id);
  const condition = evaluateReading(latest, thresholds, batch.crop_type);
  const trendPoints = useMemo(() => {
    const groups = new Map();
    dailyRows.forEach((row) => {
      const key = String(row.period_start).slice(0, 10);
      groups.set(key, [...(groups.get(key) ?? []), row]);
    });
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, rows]) => ({ key, summary: summarizeAverages(rows) }));
  }, [dailyRows]);

  const saveStatus = async () => {
    setBusy(true);
    try {
      await updateBatch(batch.id, { batch_status: status, completed_at: status === "COMPLETED" ? new Date().toISOString() : null });
      await logActivity({ facilityId, action: "batch.status", entityType: "batch", entityId: batch.id, summary: `Batch ${batch.batch_name} marked ${status}` });
      await refreshFacility();
      pushToast("Batch status updated.");
    } catch (statusError) {
      pushToast(describeError(statusError), "error");
    } finally {
      setBusy(false);
    }
  };

  const addInspection = async (event) => {
    event.preventDefault();
    setFormError("");
    setBusy(true);
    try {
      await createInspection({
        batch_id: batch.id,
        facility_id: facilityId,
        inspected_at: form.inspected_at ? new Date(`${form.inspected_at}T12:00:00Z`).toISOString() : new Date().toISOString(),
        inspector_name: form.inspector_name,
        note: form.note,
        grain_temperature_c: form.grain_temperature_c,
        grain_moisture_percent: form.grain_moisture_percent
      });
      await logActivity({ facilityId, action: "batch.inspected", entityType: "batch", entityId: batch.id, summary: `Inspection recorded for ${batch.batch_name}` });
      const rows = await fetchInspections(batch.id);
      setInspections(rows);
      setForm({ inspected_at: dayKey, inspector_name: "", note: "", grain_temperature_c: "", grain_moisture_percent: "" });
      pushToast("Inspection recorded.");
    } catch (inspectionError) {
      setFormError(describeError(inspectionError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="Storage batch"
        title={batch.batch_name}
        description={`${batch.crop_type ?? "Crop"}${batch.batch_code ? ` · ${batch.batch_code}` : ""}`}
        actions={
          <div className="heading-actions">
            <Link
              className="secondary-button"
              to={`/assistant?batchId=${batch.id}&prompt=${encodeURIComponent(`Analyse storage conditions, risks, and next actions for batch ${batch.batch_name}.`)}`}
            >
              <Sparkles size={15} />Ask SmartHarvest AI
            </Link>
            <Link className="secondary-button" to="/batches">Back to batches</Link>
          </div>
        }
      />

      {error && <ErrorNotice message={error} title="Could not load batch readings" />}

      <section className="metrics-grid four">
        <MetricCard label="Quantity stored" value={batch.quantity_kg === null || batch.quantity_kg === undefined ? null : Number(batch.quantity_kg).toLocaleString()} unit="kg" icon={<Package size={16} />} />
        <MetricCard label="Assigned devices" value={assignedDevices.length} icon={<Wifi size={16} />} />
        <MetricCard label="Current condition" value={condition.status === "unknown" ? "No data" : condition.status} icon={<ShieldCheck size={16} />} />
        <MetricCard label="Grain moisture" value={latest?.grain_moisture_percent === null || latest?.grain_moisture_percent === undefined ? null : Number(latest.grain_moisture_percent).toFixed(1)} unit="%" icon={<Droplets size={16} />} />
      </section>

      <div className="detail-grid">
        <section className="panel">
          <header className="panel-heading"><div><span className="eyebrow">Overview</span><h2>Batch information</h2></div></header>
          <dl className="detail-list">
            <div><dt>Crop</dt><dd>{batch.crop_type ?? "—"}{batch.crop_variety ? ` · ${batch.crop_variety}` : ""}</dd></div>
            <div><dt>Quantity</dt><dd>{batch.quantity_kg === null || batch.quantity_kg === undefined ? "—" : `${Number(batch.quantity_kg).toLocaleString()} kg`}</dd></div>
            <div><dt>Storage start</dt><dd>{batch.storage_start_date ?? "—"}</dd></div>
            <div><dt>Status</dt><dd>{batch.batch_status ?? "ACTIVE"}</dd></div>
            <div><dt>Monitoring devices</dt><dd>{assignedDevices.length ? assignedDevices.map((device) => device.device_name).join(", ") : "None assigned"}</dd></div>
            <div><dt>Notes</dt><dd>{batch.notes || "—"}</dd></div>
          </dl>
          {canManage && (
            <div className="status-editor">
              <label>Update status
                <select value={status} onChange={(event) => setStatus(event.target.value)}>
                  {STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
              <button type="button" className="primary-button compact" onClick={saveStatus} disabled={busy || status === batch.batch_status}>Save status</button>
            </div>
          )}
        </section>

        <section className="panel">
          <header className="panel-heading"><div><span className="eyebrow">Hardware</span><h2>Monitoring devices</h2></div></header>
          {assignedDevices.length ? (
            <ul className="device-list">
              {assignedDevices.map((device) => (
                <li key={device.id}>
                  <Wifi size={15} />
                  <div><Link to={`/devices/${device.device_id}`}>{device.device_name}</Link><small>{device.device_id}</small></div>
                  <span className={`table-status ${String(device.device_status ?? "").toLowerCase()}`}>{device.device_status ?? "Unknown"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<Wifi size={18} />} title="No devices assigned" description="Assign a device from the Devices page." />
          )}
          {canManage && (
            <div className="status-editor">
              <Field label="Update batch status">
                <select value={status} onChange={(event) => setStatus(event.target.value)}>
                  {STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </Field>
              <button type="button" className="primary-button compact" onClick={saveStatus} disabled={busy || status === batch.batch_status}>Save status</button>
            </div>
          )}
        </section>

        <section className="panel">
          <header className="panel-heading"><div><span className="eyebrow">Record an inspection</span><h2>Storage inspection</h2></div></header>
          <form className="form-grid" onSubmit={addInspection}>
            <Field label="Inspection date"><input type="date" value={form.inspected_at} onChange={(event) => setForm({ ...form, inspected_at: event.target.value })} /></Field>
            <Field label="Inspector"><input value={form.inspector_name} onChange={(event) => setForm({ ...form, inspector_name: event.target.value })} /></Field>
            <Field label="Grain temperature (°C)"><input type="number" step="0.1" value={form.grain_temperature_c} onChange={(event) => setForm({ ...form, grain_temperature_c: event.target.value })} /></Field>
            <Field label="Grain moisture (%)"><input type="number" step="0.1" value={form.grain_moisture_percent} onChange={(event) => setForm({ ...form, grain_moisture_percent: event.target.value })} /></Field>
            <Field label="Note" className="span-2"><textarea rows={2} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></Field>
            {formError && <p className="form-error span-2" role="alert">{formError}</p>}
            <button type="submit" className="primary-button compact" disabled={busy || !canManage}>Record inspection</button>
          </form>
        </section>
      </div>

      <EnvironmentChart readings={readings} range="Last 14 days" title="Temperature and humidity history" loading={loading} showGrain />

      <MetricTrendChart
        title="Daily average temperature"
        unit="°C"
        labels={trendPoints.map((point) => point.key.slice(5))}
        series={[{ name: "Temperature", tone: "temp", values: trendPoints.map((point) => point.summary.averageAirTemperature) }]}
      />

      <section className="panel">
        <header className="panel-heading"><div><span className="eyebrow">Assigned hardware</span><h2>Monitoring devices</h2></div></header>
        {assignedDevices.length ? (
          <ul className="device-chip-list">
            {assignedDevices.map((device) => (
              <li key={device.id}><Link to={`/devices/${device.device_id}`}><Wifi size={14} />{device.device_name}<small>{device.device_status ?? "Unknown"}</small></Link></li>
            ))}
          </ul>
        ) : (
          <p className="muted-text">No monitoring devices are assigned to this batch.</p>
        )}
      </section>

      <section className="panel">
        <header className="panel-heading"><div><span className="eyebrow">Readings</span><h2>Recent sensor history</h2></div></header>
        <EnvironmentChart readings={readings} range="Last 14 days" title="Temperature and humidity" loading={loading} showGrain />
      </section>

      <MetricTrendChart
        title="Daily average temperature"
        unit="°C"
        labels={trendPoints.map((point) => point.key.slice(5))}
        series={[{ name: "Temperature", tone: "temp", values: trendPoints.map((point) => point.summary.averageAirTemperature) }]}
        emptyLabel="No daily aggregates are available for this batch yet."
      />

      <section className="panel">
        <header className="panel-heading"><div><span className="eyebrow">Recorded checks</span><h2>Inspection history</h2></div></header>
        {inspections.length ? (
          <ul className="activity-list">
            {inspections.map((inspection) => (
              <li key={inspection.id}>
                <span className="activity-dot" />
                <div>
                  <strong>{inspection.note || "Inspection recorded"}</strong>
                  <small>
                    {inspection.inspected_at ? String(inspection.inspected_at).slice(0, 10) : ""}
                    {inspection.inspector_name ? ` · ${inspection.inspector_name}` : ""}
                    {inspection.grain_temperature_c ? ` · ${inspection.grain_temperature_c} °C` : ""}
                    {inspection.grain_moisture_percent ? ` · ${inspection.grain_moisture_percent}% moisture` : ""}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<ShieldCheck size={18} />} title="No inspections recorded" description="Add the first storage inspection above." />
        )}
      </section>

      {canManage && (
        <section className="panel status-editor">
          <header className="panel-heading"><div><span className="eyebrow">Batch lifecycle</span><h2>Batch status</h2></div></header>
          <div className="inline-form">
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              {STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            <button type="button" className="primary-button compact" onClick={saveStatus} disabled={busy || status === batch.batch_status}>Update status</button>
          </div>
        </section>
      )}
    </>
  );
}
