import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, ArrowRight, Bell, CalendarDays, ChevronLeft, ChevronRight, CircleGauge, Droplets, History, Radio, Thermometer } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { ConditionBadge, EmptyState, ErrorNotice, LoadingBlock, MetricCard } from "../components/ui.jsx";
import { supabase } from "../services/supabase.js";
import {
  addDaysToKey,
  dateKeyFromPeriod,
  dateKeyInKigali,
  formatKigaliMonth,
  formatKigaliTime,
  kigaliDateTimeToDate,
  monthGridDays,
  monthKeyFor,
  readAverages,
  shiftMonth,
  summarizeAverages
} from "../services/monitoringService.js";
import { evaluateMetric, thresholdFor, worstStatus } from "../services/dataService.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function conditionForSummary(summary, thresholds, cropType) {
  if (!summary) return "unknown";
  return worstStatus([
    evaluateMetric(summary.averageAirTemperature, thresholdFor(thresholds, "air_temperature_c", cropType)),
    evaluateMetric(summary.averageHumidity, thresholdFor(thresholds, "relative_humidity_percent", cropType))
  ]);
}

export default function Calendar() {
  const { facilityId, facility, devices, batches, thresholds } = useWorkspace();
  const [monthKey, setMonthKey] = useState(() => monthKeyFor(new Date()));
  const [selectedDate, setSelectedDate] = useState(() => dateKeyInKigali(new Date()));
  const [deviceId, setDeviceId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [rows, setRows] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const today = dateKeyInKigali(new Date());
  const cropType = batches.find((item) => item.id === batchId)?.crop_type ?? batches[0]?.crop_type ?? "Maize";

  useEffect(() => {
    if (!supabase || !facilityId) {
      setRows([]);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    const from = kigaliDateTimeToDate(`${monthKey}-01`).toISOString();
    const to = kigaliDateTimeToDate(`${shiftMonth(monthKey, 1)}-01`).toISOString();
    readAverages(supabase, { facilityId, deviceId, batchId }, "DAILY", from, to)
      .then((data) => {
        if (!cancelled) setRows(data);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError?.message ?? String(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [facilityId, monthKey, deviceId, batchId]);

  useEffect(() => {
    if (!supabase || !facilityId) {
      setAlerts([]);
      return undefined;
    }
    let cancelled = false;
    const from = kigaliDateTimeToDate(selectedDate).toISOString();
    const to = kigaliDateTimeToDate(addDaysToKey(selectedDate, 1)).toISOString();
    supabase
      .from("notifications")
      .select("id,title,severity,category,created_at")
      .eq("facility_id", facilityId)
      .gte("created_at", from)
      .lt("created_at", to)
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (!cancelled) setAlerts(data ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [facilityId, selectedDate]);

  const byDay = useMemo(() => {
    const groups = new Map();
    rows.forEach((row) => {
      const key = dateKeyFromPeriod(row.period_start);
      groups.set(key, [...(groups.get(key) ?? []), row]);
    });
    return new Map([...groups].map(([key, list]) => [key, summarizeAverages(list)]));
  }, [rows]);

  const days = monthGridDays(monthKey);
  const selectedSummary = byDay.get(selectedDate) ?? null;
  const moveMonth = (delta) => {
    const next = shiftMonth(monthKey, delta);
    const [year, month] = next.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const day = Math.min(Number(selectedDate.slice(-2)), daysInMonth);
    setMonthKey(next);
    setSelectedDate(`${next}-${String(day).padStart(2, "0")}`);
  };

  return (
    <>
      <section className="page-heading">
        <div>
          <span className="eyebrow">Africa/Kigali time</span>
          <h1>Historical calendar</h1>
          <p>Explore recorded storage conditions day by day.</p>
        </div>
        <Link className="secondary-button" to={`/analytics?from=${selectedDate}&to=${selectedDate}`}>
          <CircleGauge size={15} />Open analytics
        </Link>
      </section>

      <section className="filter-bar" aria-label="Calendar filters">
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
      </section>

      {error && <ErrorNotice message={error} title="Could not load calendar data" onRetry={() => setMonthKey((current) => current)} />}

      <article className="calendar-card">
        <header className="calendar-header">
          <div><span className="eyebrow">Measured daily aggregates</span><h3>{formatKigaliMonth(`${monthKey}-01`)}</h3></div>
          <div className="calendar-actions">
            <button type="button" aria-label="Previous month" onClick={() => moveMonth(-1)}><ChevronLeft size={17} /></button>
            <button type="button" className="today" onClick={() => { setMonthKey(today.slice(0, 7)); setSelectedDate(today); }}>Today</button>
            <button type="button" aria-label="Next month" onClick={() => moveMonth(1)}><ChevronRight size={17} /></button>
          </div>
        </header>

        <div className="weekday-row">{WEEKDAYS.map((day) => <span key={day}>{day}</span>)}</div>
        <div className="calendar-grid">
          {days.map((day) => {
            const summary = byDay.get(day);
            const condition = summary ? conditionForSummary(summary, thresholds, cropType) : "missing";
            return (
              <button
                key={day}
                type="button"
                className={`calendar-day ${day.slice(0, 7) !== monthKey ? "muted" : ""} ${day === selectedDate ? "selected" : ""} ${day === today ? "today" : ""} ${summary ? `cond-${condition}` : ""}`}
                onClick={() => {
                  setSelectedDate(day);
                  if (day.slice(0, 7) !== monthKey) setMonthKey(day.slice(0, 7));
                }}
                aria-label={`${day}${summary ? `, ${summary.readingCount} readings` : ", no data"}`}
              >
                <span className="day-number">{Number(day.slice(-2))}</span>
                {summary ? (
                  <>
                    <small>{summary.averageAirTemperature === null ? "—" : `${summary.averageAirTemperature.toFixed(1)}°`}</small>
                    <small>{summary.averageHumidity === null ? "—" : `${summary.averageHumidity.toFixed(0)}%`}</small>
                    <em>{summary.readingCount} readings</em>
                  </>
                ) : (
                  <small className="no-data">No data</small>
                )}
              </button>
            );
          })}
        </div>
      </article>

      <section className="daypanel">
        <header>
          <div>
            <span className="eyebrow">Selected day · Africa/Kigali</span>
            <h3>{selectedDate}</h3>
          </div>
          <Link className="text-link" to={`/analytics?from=${selectedDate}&to=${selectedDate}`}>Open analytics <ArrowRight size={15} /></Link>
        </header>
        {loading ? (
          <LoadingBlock rows={3} label="Loading daily summary" />
        ) : selectedSummary ? (
          <>
            <div className="day-summary">
              <MetricCard label="Average temperature" value={selectedSummary.averageAirTemperature?.toFixed(1) ?? null} unit="°C" icon={<Thermometer size={16} />} />
              <MetricCard label="Min / max temperature" value={selectedSummary.minAirTemperature === null ? null : `${selectedSummary.minAirTemperature.toFixed(1)} / ${selectedSummary.maxAirTemperature.toFixed(1)}`} unit="°C" icon={<Thermometer size={16} />} />
              <MetricCard label="Average humidity" value={selectedSummary.averageHumidity?.toFixed(1) ?? null} unit="%" icon={<Droplets size={16} />} />
              <MetricCard label="Min / max humidity" value={selectedSummary.minHumidity === null ? null : `${selectedSummary.minHumidity.toFixed(1)} / ${selectedSummary.maxHumidity.toFixed(1)}`} unit="%" icon={<Droplets size={16} />} />
              <MetricCard label="Grain temperature" value={selectedSummary.averageGrainTemperature === null ? null : selectedSummary.averageGrainTemperature.toFixed(1)} unit="°C" icon={<Thermometer size={16} />} />
              <MetricCard label="Grain moisture" value={selectedSummary.averageGrainMoisture === null ? null : selectedSummary.averageGrainMoisture.toFixed(1)} unit="%" icon={<Droplets size={16} />} />
              <MetricCard label="Recorded readings" value={selectedSummary.readingCount} icon={<Activity size={16} />} />
              <MetricCard label="Alerts that day" value={alerts.length} icon={<Bell size={16} />} />
            </div>
            <div className="day-footer">
              <ConditionBadge condition={conditionForSummary(selectedSummary, thresholds, cropType)} />
              <Link className="text-link" to={`/analytics?from=${selectedDate}&to=${selectedDate}${deviceId ? `&device=${deviceId}` : ""}${batchId ? `&batch=${batchId}` : ""}`}>
                View historical analytics <ArrowRight size={15} />
              </Link>
            </div>
            {alerts.length > 0 && (
              <ul className="alert-day-list">
                {alerts.map((alert) => (
                  <li key={alert.id}><span className={`severity-dot ${alert.severity}`} />{alert.title}<small>{formatKigaliTime(alert.created_at)}</small></li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <EmptyState
            icon={<CalendarDays size={22} />}
            title="No monitoring data on this date"
            description="Pick another day or adjust the device and batch filters."
          />
        )}
      </section>

    </>
  );
}
