import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BarChart3, Download, Printer, Sparkles } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { EmptyState, ErrorNotice, LoadingBlock } from "../components/ui.jsx";
import { MetricTrendChart } from "../components/charts.jsx";
import { supabase } from "../services/supabase.js";
import {
  addDaysToKey,
  dateKeyFromPeriod,
  dateKeyInKigali,
  kigaliDateTimeToDate,
  readAverages,
  summarizeAverages,
  weekStartKey
} from "../services/monitoringService.js";
import { describeError, METRIC_DEFS } from "../services/dataService.js";

const valueOf = (summary, metric) => {
  if (!summary) return null;
  if (metric === "air_temperature_c") return summary.averageAirTemperature;
  if (metric === "relative_humidity_percent") return summary.averageHumidity;
  if (metric === "grain_temperature_c") return summary.averageGrainTemperature;
  return summary.averageGrainMoisture;
};

const minOf = (summary, metric) => {
  if (!summary) return null;
  if (metric === "air_temperature_c") return summary.minAirTemperature;
  if (metric === "relative_humidity_percent") return summary.minHumidity;
  if (metric === "grain_temperature_c") return summary.minGrainTemperature;
  return summary.minGrainMoisture;
};

const maxOf = (summary, metric) => {
  if (!summary) return null;
  if (metric === "air_temperature_c") return summary.maxAirTemperature;
  if (metric === "relative_humidity_percent") return summary.maxHumidity;
  if (metric === "grain_temperature_c") return summary.maxGrainTemperature;
  return summary.maxGrainMoisture;
};

export default function Analytics() {
  const { facilityId, facility, devices, batches } = useWorkspace();
  const [params] = useSearchParams();
  const todayKey = dateKeyInKigali(new Date());
  const [deviceId, setDeviceId] = useState(params.get("device") ?? "");
  const [batchId, setBatchId] = useState(params.get("batch") ?? "");
  const [from, setFrom] = useState(params.get("from") ?? addDaysToKey(todayKey, -13));
  const [to, setTo] = useState(params.get("to") ?? todayKey);
  const [granularity, setGranularity] = useState("daily");
  const [metric, setMetric] = useState("air_temperature_c");
  const [compare, setCompare] = useState(false);
  const [rows, setRows] = useState([]);
  const [comparison, setComparison] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!supabase || !facilityId) {
      setRows([]);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    const fromIso = kigaliDateTimeToDate(from).toISOString();
    const toIso = kigaliDateTimeToDate(addDaysToKey(to, 1)).toISOString();
    readAverages(supabase, { facilityId, deviceId, batchId }, granularity === "hourly" ? "HOURLY" : "DAILY", fromIso, toIso)
      .then((data) => {
        if (!cancelled) setRows(data);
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
  }, [facilityId, deviceId, batchId, granularity, from, to, version]);

  useEffect(() => {
    if (!compare || !supabase || !facilityId) {
      setComparison([]);
      return undefined;
    }
    let cancelled = false;
    const fromIso = kigaliDateTimeToDate(from).toISOString();
    const toIso = kigaliDateTimeToDate(addDaysToKey(to, 1)).toISOString();
    Promise.all(
      batches.slice(0, 6).map((batch) =>
        readAverages(supabase, { facilityId, batchId: batch.id }, "DAILY", fromIso, toIso).then((data) => ({ batch, data }))
      )
    )
      .then((results) => {
        if (!cancelled) setComparison(results);
      })
      .catch(() => {
        if (!cancelled) setComparison([]);
      });
    return () => {
      cancelled = true;
    };
  }, [compare, facilityId, batches, from, to]);

  const buckets = useMemo(() => {
    const groups = new Map();
    rows.forEach((row) => {
      const day = dateKeyFromPeriod(row.period_start);
      const key = granularity === "weekly" ? weekStartKey(day) : day;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    });
    return [...groups.entries()]
      .map(([key, list]) => ({ key, summary: summarizeAverages(list) }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }, [rows, granularity]);

  const metricDef = METRIC_DEFS.find((item) => item.key === metric);
  const chartLabels = buckets.map((bucket) => bucket.key.slice(5));
  const chartSeries = [{ name: metricDef?.label ?? "Average", tone: "temp", values: buckets.map((bucket) => valueOf(bucket.summary, metric)) }];

  const comparisonLabels = useMemo(() => {
    const keys = new Set();
    comparison.forEach((entry) => entry.data.forEach((row) => keys.add(dateKeyFromPeriod(row.period_start))));
    return [...keys].sort();
  }, [comparison]);

  const comparisonSeries = comparison.map((entry, index) => {
    const tones = ["temp", "humidity", "grain", "moisture", "medium", "medium"];
    return {
      name: entry.batch.batch_name,
      tone: tones[index % tones.length],
      values: comparisonLabels.map((key) => {
        const rowsForDay = entry.data.filter((row) => dateKeyFromPeriod(row.period_start) === key);
        return rowsForDay.length ? valueOf(summarizeAverages(rowsForDay), metric) : null;
      })
    };
  });

  const downloadCsv = () => {
    const header = ["period", "average", "minimum", "max", "readings"];
    const lines = buckets.map((bucket) => [
      bucket.key,
      valueOf(bucket.summary, metric) ?? "",
      minOf(bucket.summary, metric) ?? "",
      maxOf(bucket.summary, metric) ?? "",
      bucket.summary.readingCount
    ]);
    const csv = [header, ...lines].map((line) => line.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `smartharvest-${metric}-${from}-to-${to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <section className="page-heading">
        <div>
          <span className="eyebrow">{facility ? facility.name : "Historical analytics"}</span>
          <h1>Historical analytics</h1>
          <p>Compare recorded conditions across devices, batches and periods.</p>
        </div>
        <div className="heading-actions">
          <Link
            className="secondary-button"
            to={`/assistant?range=30d${batchId ? `&batchId=${batchId}` : ""}&prompt=${encodeURIComponent(`Analyse my storage conditions between ${from} and ${to} and advise on trends and risks.`)}`}
          >
            <Sparkles size={14} />Ask AI about trends
          </Link>
          <button type="button" className="secondary-button" onClick={downloadCsv} disabled={!buckets.length}><Download size={14} />Download CSV</button>
          <button type="button" className="secondary-button" onClick={() => window.print()}><Printer size={15} />Print</button>
        </div>
      </section>

      <section className="filter-bar" aria-label="Analytics filters">
        <label>Device
          <select value={deviceId} onChange={(event) => setDeviceId(event.target.value)}>
            <option value="">All devices</option>
            {devices.map((item) => <option key={item.id} value={item.device_id}>{item.device_name}</option>)}
          </select>
        </label>
        <label>Storage batch
          <select value={batchId} onChange={(event) => setBatchId(event.target.value)}>
            <option value="">All batches</option>
            {batches.map((item) => <option key={item.id} value={item.id}>{item.batch_name}</option>)}
          </select>
        </label>
        <label>From<input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label>
        <label>To<input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} /></label>
        <label>View
          <select value={granularity} onChange={(event) => setGranularity(event.target.value)}>
            <option value="hourly">Hourly averages</option>
            <option value="daily">Daily averages</option>
            <option value="weekly">Weekly averages</option>
          </select>
        </label>
        <label>Measurement
          <select value={metric} onChange={(event) => setMetric(event.target.value)}>
            {METRIC_DEFS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} />
          Compare batches
        </label>
      </section>

      {error && <ErrorNotice message={error} onRetry={() => setVersion((value) => value + 1)} title="Could not load analytics" />}

      {loading ? (
        <LoadingBlock rows={4} label="Loading analytics" />
      ) : (
        <>
          <MetricTrendChart
            title={`${metricDef?.label ?? "Measurement"} · ${granularity} averages`}
            unit={metricDef?.unit ?? ""}
            labels={chartLabels}
            series={chartSeries}
            emptyLabel="No historical data is available for these filters."
          />

          {compare && (
            <MetricTrendChart
              title={`Batch comparison · ${metricDef?.label ?? "Measurement"}`}
              eyebrow="Daily averages per batch"
              unit={metricDef?.unit ?? ""}
              labels={comparisonLabels.map((label) => label.slice(5))}
              series={comparisonSeries}
              emptyLabel="Select a date range with recorded data to compare batches."
            />
          )}

          <section className="panel">
            <header className="panel-heading">
              <div><span className="eyebrow">Recorded aggregates</span><h2>{granularity === "hourly" ? "Hourly" : granularity === "weekly" ? "Weekly" : "Daily"} breakdown</h2></div>
              <span className="table-caption">{rows.length} rows</span>
            </header>
            {buckets.length ? (
              <div className="responsive-table">
                <table>
                  <thead><tr><th>Period</th><th>Average</th><th>Minimum</th><th>Maximum</th><th>Readings</th></tr></thead>
                  <tbody>
                    {buckets.map((bucket) => (
                      <tr key={bucket.key}>
                        <td>{bucket.key}</td>
                        <td>{formatMetric(valueOf(bucket.summary, metric), metricDef?.unit)}</td>
                        <td>{formatMetric(minOf(bucket.summary, metric), metricDef?.unit)}</td>
                        <td>{formatMetric(maxOf(bucket.summary, metric), metricDef?.unit)}</td>
                        <td>{bucket.summary.readingCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={<BarChart3 size={22} />}
                title="No historical data"
                description="There are no readings for the selected filters and period."
              />
            )}
          </section>
        </>
      )}
    </>
  );
}

function formatMetric(value, unit) {
  if (value === null || value === undefined) return "—";
  return `${Number(value).toFixed(1)}${unit ? ` ${unit}` : ""}`;
}
