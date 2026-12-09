import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, ArrowRight, Bell, CircleGauge, Droplets, Leaf, Package, Plus, Radio, ShieldCheck, Sparkles, Thermometer, Wifi } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { useReadings } from "../hooks/useReadings.js";
import { ConditionBadge, EmptyState, ErrorNotice, LoadingBlock, MetricCard, PageHeading } from "../components/ui.jsx";
import { EnvironmentChart, MetricTrendChart } from "../components/charts.jsx";
import { addDaysToKey, dateKeyFromPeriod, dateKeyInKigali, formatKigaliTime, kigaliDateTimeToDate, readAverages, summarizeAverages } from "../services/monitoringService.js";
import { describeError, evaluateReading, fetchActivity, fetchNotifications } from "../services/dataService.js";
import { supabase } from "../services/supabase.js";

export default function Dashboard() {
  const { facilities, devices, batches, facility, facilityId, thresholds, userId, loading, error } = useWorkspace();
  const todayKey = dateKeyInKigali(new Date());
  const chartFrom = useMemo(() => kigaliDateTimeToDate(addDaysToKey(todayKey, -1)).toISOString(), [todayKey]);
  const chartTo = useMemo(() => kigaliDateTimeToDate(addDaysToKey(todayKey, 1)).toISOString(), [todayKey]);
  const { readings, latest, loading: readingsLoading, error: readingsError, realtimeState, reload } = useReadings({
    facilityId,
    from: chartFrom,
    to: chartTo,
    limit: 800
  });

  const [todayRows, setTodayRows] = useState([]);
  const [trendRows, setTrendRows] = useState([]);
  const [activity, setActivity] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [auxLoading, setAuxLoading] = useState(true);
  const [auxError, setAuxError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!supabase || !facilityId) {
      setAuxLoading(false);
      return undefined;
    }
    let cancelled = false;
    setAuxLoading(true);
    setAuxError("");
    const todayStart = kigaliDateTimeToDate(todayKey).toISOString();
    const tomorrowStart = kigaliDateTimeToDate(addDaysToKey(todayKey, 1)).toISOString();
    const trendStart = kigaliDateTimeToDate(addDaysToKey(todayKey, -13)).toISOString();
    Promise.all([
      readAverages(supabase, { facilityId }, "DAILY", todayStart, tomorrowStart),
      readAverages(supabase, { facilityId }, "DAILY", trendStart, tomorrowStart),
      fetchActivity(facilityId, 8),
      fetchNotifications(facilityId, userId, 5)
    ])
      .then(([today, trend, log, notes]) => {
        if (cancelled) return;
        setTodayRows(today);
        setTrendRows(trend);
        setActivity(log);
        setNotifications(notes);
      })
      .catch((loadError) => {
        if (!cancelled) setAuxError(describeError(loadError));
      })
      .finally(() => {
        if (!cancelled) setAuxLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [facilityId, todayKey, userId, version]);

  const todaySummary = useMemo(() => summarizeAverages(todayRows), [todayRows]);
  const activeBatches = batches.filter((batch) => String(batch.batch_status ?? "").toUpperCase() !== "ARCHIVED");
  const activeStockKg = activeBatches.reduce((sum, batch) => sum + (Number(batch.quantity_kg) || 0), 0);
  const onlineDevices = devices.filter((device) => String(device.device_status ?? "").toUpperCase() === "ONLINE");
  const cropType = batches.find((batch) => batch.id === latest?.batch_id)?.crop_type ?? batches[0]?.crop_type ?? "Maize";
  const condition = evaluateReading(latest, thresholds, cropType);
  const isStale = !latest || Date.now() - Date.parse(latest.measured_at) > 30 * 60000;

  const trendPoints = useMemo(() => {
    const groups = new Map();
    trendRows.forEach((row) => {
      const key = dateKeyFromPeriod(row.period_start);
      groups.set(key, [...(groups.get(key) ?? []), row]);
    });
    return Array.from({ length: 14 }, (_, index) => {
      const key = addDaysToKey(todayKey, index - 13);
      const rows = groups.get(key) ?? [];
      return { key, summary: rows.length ? summarizeAverages(rows) : null };
    });
  }, [trendRows, todayKey]);

  const trendLabels = trendPoints.map((point) => point.key.slice(5));
  const grainAvailable = trendPoints.some((point) => point.summary?.averageGrainTemperature !== null && point.summary?.averageGrainTemperature !== undefined);

  return (
    <>
      <PageHeading
        eyebrow="Storage overview"
        title={facility ? facility.name : "Dashboard"}
        description={facility ? `${facility.location ?? "No location recorded"} · readings in Africa/Kigali time` : "Select or create a facility to begin monitoring."}
        actions={
          <div className="heading-actions">
            <Link className="secondary-button" to="/assistant"><Sparkles size={15} />Ask SmartHarvest AI</Link>
            <Link className="secondary-button" to="/monitoring"><Radio size={15} />Live monitoring</Link>
            <Link className="primary-button compact" to="/devices?new=1"><Plus size={15} />Add device</Link>
          </div>
        }
      />

      <ErrorNotice
        message={error || readingsError || auxError}
        onRetry={() => {
          reload();
          setVersion((value) => value + 1);
        }}
        title="Could not load monitoring data"
      />

      {!facilityId && !loading && (
        <EmptyState
          icon={<Leaf size={26} />}
          title="No facility available yet"
          description="Create a facility from the facility selector in the header to start monitoring storage conditions."
          action={<Link className="primary-button compact" to="/assistant"><Sparkles size={15} />Ask SmartHarvest AI for farming advice</Link>}
        />
      )}

      {!loading && (
        <section className="panel ai-dashboard-card" aria-label="SmartHarvest AI assistant">
          <div className="ai-dashboard-head">
            <div className="ai-dashboard-title">
              <span className="ai-dashboard-icon"><Sparkles size={18} /></span>
              <div>
                <span className="eyebrow">Agricultural intelligence</span>
                <h2>SmartHarvest AI</h2>
                <p>
                  {facility
                    ? `${activeStockKg.toLocaleString()} kg active stock across ${activeBatches.length} batch(es) · ${onlineDevices.length}/${devices.length} device(s) online`
                    : "Ask general maize production, drying, and post-harvest storage questions anytime."}
                </p>
              </div>
            </div>
            <Link className="primary-button compact" to="/assistant">
              <Sparkles size={15} />Open assistant
            </Link>
          </div>
          <div className="ai-prompt-chips">
            <Link className="ai-prompt-chip" to="/assistant?ask=1&prompt=Analyse%20my%20current%20stock.%20How%20much%20maize%20do%20I%20currently%20have%20in%20storage%20and%20which%20batch%20needs%20the%20most%20attention%3F">
              Analyse my current stock
            </Link>
            <Link className="ai-prompt-chip" to="/assistant?ask=1&range=7d&prompt=Analyse%20my%20last%207%20days%20of%20sensor%20readings%20and%20explain%20whether%20storage%20conditions%20are%20becoming%20more%20favourable%20or%20less%20favourable.">
              Analyse last 7 days
            </Link>
            <Link className="ai-prompt-chip" to="/assistant?ask=1&prompt=Which%20batch%20should%20I%20inspect%20first%20and%20which%20batches%20have%20incomplete%20monitoring%20data%3F">
              Which batch needs attention?
            </Link>
            <Link className="ai-prompt-chip" to="/assistant?ask=1&prompt=Should%20I%20review%20my%20maize%20selling%20price%20based%20on%20my%20stock%20duration%20and%20storage%20conditions%3F">
              Review selling price
            </Link>
          </div>
        </section>
      )}

      {loading && <LoadingBlock label="Loading facility data…" rows={4} />}

      {facility && (
        <>
          <section className="status-strip">
            <div className="status-line">
              <span className="eyebrow">Current condition</span>
              <ConditionBadge condition={condition.status} />
              <span className={`live-dot ${realtimeState === "SUBSCRIBED" ? "on" : "off"}`} />
              <small>{realtimeState === "SUBSCRIBED" ? "Live updates connected" : `Live updates ${String(realtimeState).toLowerCase()}`}</small>
            </div>
            <div className="status-line">
              <ShieldCheck size={15} />
              <small>{latest ? `Last sensor reading ${formatKigaliTime(latest.measured_at)}${isStale ? " · stale" : ""}` : "No sensor readings received yet"}</small>
            </div>
          </section>

          <section className="metrics-grid">
            <MetricCard label="Facilities" value={facilities.length} icon={<Leaf size={16} />} />
            <MetricCard label="Monitoring devices" value={devices.length} icon={<Wifi size={16} />} />
            <MetricCard label="Active devices" value={onlineDevices.length} icon={<Activity size={16} />} />
            <MetricCard label="Offline devices" value={devices.length - onlineDevices.length} icon={<Wifi size={16} />} tone={devices.length - onlineDevices.length > 0 ? "warn" : ""} />
            <MetricCard label="Storage batches" value={batches.length} icon={<Package size={16} />} />
            <MetricCard label="Active batches" value={activeBatches.length} icon={<Package size={16} />} />
            <MetricCard label="Average temperature today" value={todaySummary.averageAirTemperature === null ? null : todaySummary.averageAirTemperature.toFixed(1)} unit="°C" icon={<Thermometer size={16} />} />
            <MetricCard label="Average humidity today" value={todaySummary.averageHumidity === null ? null : todaySummary.averageHumidity.toFixed(1)} unit="%" icon={<Droplets size={16} />} />
          </section>

          <section className="gauges-row">
            <div className="current-reading">
              <span className="eyebrow">Current ambient</span>
              <strong>{latest?.air_temperature_c === null || latest?.air_temperature_c === undefined ? "—" : Number(latest.air_temperature_c).toFixed(1)}<small>°C</small></strong>
              <span>Air temperature</span>
            </div>
            <div className="current-reading">
              <span className="eyebrow">Current ambient</span>
              <strong>{latest?.relative_humidity_percent === null || latest?.relative_humidity_percent === undefined ? "—" : Number(latest.relative_humidity_percent).toFixed(1)}<small>%</small></strong>
              <span>Relative humidity</span>
            </div>
            <div className="current-reading">
              <span className="eyebrow">Grain probe</span>
              <strong>{latest?.grain_temperature_c === null || latest?.grain_temperature_c === undefined ? "—" : Number(latest.grain_temperature_c).toFixed(1)}<small>°C</small></strong>
              <span>Grain temperature</span>
            </div>
            <div className="current-reading">
              <span className="eyebrow">Grain probe</span>
              <strong>{latest?.grain_moisture_percent === null || latest?.grain_moisture_percent === undefined ? "—" : Number(latest.grain_moisture_percent).toFixed(1)}<small>%</small></strong>
              <span>Grain moisture</span>
            </div>
          </section>

          <EnvironmentChart readings={readings} range="Last 24 hours" title="Temperature and humidity trends" loading={readingsLoading} showGrain />

          <MetricTrendChart
            title="Daily averages · last 14 days"
            unit="°C / %"
            labels={trendLabels}
            series={[
              { name: "Temperature", tone: "temp", values: trendPoints.map((point) => point.summary?.averageAirTemperature ?? null) },
              { name: "Humidity", tone: "humidity", values: trendPoints.map((point) => point.summary?.averageHumidity ?? null) }
            ]}
          />

          {grainAvailable && (
            <MetricTrendChart
              title="Grain temperature · last 14 days"
              unit="°C"
              labels={trendLabels}
              series={[{ name: "Grain temperature", tone: "grain", values: trendPoints.map((point) => point.summary?.averageGrainTemperature ?? null) }]}
            />
          )}

          <section className="dashboard-insights">
            <article className="panel">
              <header className="panel-heading">
                <div><span className="eyebrow">Audit trail</span><h2>Recent activity</h2></div>
              </header>
              {auxLoading ? (
                <LoadingBlock rows={3} label="Loading activity" />
              ) : activity.length ? (
                <ul className="activity-list">
                  {activity.map((entry) => (
                    <li key={entry.id}>
                      <span className="activity-dot" />
                      <div>
                        <strong>{entry.summary ?? entry.action}</strong>
                        <small>{entry.actor_email ?? "System"} · {formatKigaliTime(entry.created_at)}</small>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<Activity size={18} />} title="No activity recorded yet" description="Device, batch and settings changes will be listed here." />
              )}
            </article>

            <article className="panel">
              <header className="panel-heading">
                <div><span className="eyebrow">Alerts</span><h2>Recent notifications</h2></div>
                <Link className="text-link" to="/notifications">View all <ArrowRight size={15} /></Link>
              </header>
              {auxLoading ? (
                <LoadingBlock rows={3} label="Loading notifications" />
              ) : notifications.length ? (
                <ul className="notification-preview">
                  {notifications.map((note) => (
                    <li key={note.id}>
                      <span className={`severity-dot ${note.severity}`} />
                      <div><strong>{note.title}</strong><small>{formatKigaliTime(note.created_at)}</small></div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<ShieldCheck size={18} />} title="No notifications yet" description="Environmental and connectivity alerts will appear here." />
              )}
            </article>

            <article className="panel">
              <header className="panel-heading">
                <div><span className="eyebrow">Shortcuts</span><h2>Quick actions</h2></div>
              </header>
              <div className="quick-actions">
                <Link to="/assistant"><Sparkles size={16} />Ask SmartHarvest AI</Link>
                <Link to="/devices?new=1"><Wifi size={16} />Add device</Link>
                <Link to="/batches?new=1"><Package size={16} />Create storage batch</Link>
                <Link to="/monitoring"><Radio size={16} />View live monitoring</Link>
                <Link to="/analytics"><CircleGauge size={16} />View analytics</Link>
                <Link to="/notifications"><Bell size={16} />Open notifications</Link>
              </div>
            </article>
          </section>
        </>
      )}
    </>
  );
}
