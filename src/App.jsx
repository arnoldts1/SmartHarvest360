import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CircleGauge,
  Cloud,
  Droplets,
  History,
  Leaf,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Radio,
  ShieldCheck,
  Settings,
  Sun,
  Thermometer,
  UserRound,
  Wifi,
  X
} from "lucide-react";
import {
  addDaysToKey,
  dateKeyFromPeriod,
  dateKeyInKigali,
  formatKigaliMonth,
  formatKigaliTime,
  hourInKigali,
  kigaliDateTimeToDate,
  monthGridDays,
  monthKeyFor,
  readAverages,
  shiftMonth,
  summarizeAverages
} from "./services/monitoringService.js";
import "./styles.css";
import { supabase } from "./services/supabase.js";
const rangeMilliseconds = {
  "15 minutes": 15 * 6e4,
  "1 hour": 60 * 6e4,
  "6 hours": 6 * 60 * 6e4,
  "24 hours": 24 * 60 * 6e4
};
const pagesBySlug = {
  dashboard: "Dashboard",
  monitoring: "Live monitoring",
  history: "Historical calendar",
  analytics: "Historical analytics",
  devices: "Devices",
  batches: "Storage batches",
  notifications: "Notifications",
  settings: "Settings",
  profile: "Profile"
};
const slugsByPage = {
  Dashboard: "dashboard",
  "Live monitoring": "monitoring",
  "Historical calendar": "history",
  "Historical analytics": "analytics",
  Devices: "devices",
  "Storage batches": "batches",
  Notifications: "notifications",
  Settings: "settings",
  Profile: "profile"
};
const normalizeReading = (reading) => ({
  ...reading,
  air_temperature_c: reading.air_temperature_c === null ? null : Number(reading.air_temperature_c),
  relative_humidity_percent: reading.relative_humidity_percent === null ? null : Number(reading.relative_humidity_percent),
  wifi_rssi_dbm: reading.wifi_rssi_dbm === null ? null : Number(reading.wifi_rssi_dbm)
});
function Login({ resetPassword = false, session = null, initialError = "" }) {
  const navigate = useNavigate();
  const [view, setView] = useState("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  useEffect(() => {
    if (!resetPassword) setView("sign-in");
  }, [resetPassword]);

  const clearFeedback = () => {
    setError("");
    setNotice("");
  };

  const submit = async (event) => {
    event.preventDefault();
    clearFeedback();
    if (!supabase) {
      setError("Authentication is unavailable. Check the Supabase configuration and try again.");
      return;
    }
    if ((view === "sign-up" || resetPassword) && password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      if (resetPassword) {
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) setError(authError.message);
        else {
          setPassword("");
          setConfirmPassword("");
          setResetComplete(true);
          setNotice("Your password has been updated.");
        }
      } else if (view === "sign-up") {
        const { data, error: authError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` }
        });
        if (authError) setError(authError.message);
        else if (!data.session) setNotice("Check your inbox for a confirmation link to finish creating your account.");
      } else if (view === "forgot") {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`
        });
        if (authError) setError(authError.message);
        else setNotice("If an account exists for that email, a password reset link is on its way.");
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError) setError(authError.message);
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : String(authError));
    } finally {
      setBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    clearFeedback();
    if (!supabase) {
      setError("Authentication is unavailable. Check the Supabase configuration and try again.");
      return;
    }
    setBusy(true);
    try {
      const { data, error: authError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` }
      });
      if (authError) setError(authError.message);
      else if (!data.url) setError("Google sign-in could not be started. Confirm that the Google provider is enabled in Supabase.");
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : String(authError));
    } finally {
      setBusy(false);
    }
  };

  const mode = resetPassword ? "reset" : view;
  const titles = {
    "sign-in": ["Welcome back", "Monitor storage conditions in real time."],
    "sign-up": ["Create your account", "Get started with SmartHarvest 360."],
    forgot: ["Reset your password", "We’ll email you a secure password reset link."],
    reset: ["Choose a new password", "Create a new password for your account."]
  };
  const [title, description] = titles[mode];

  if (resetPassword && !session) {
    return <main className="login-page">
      <section className="login-card">
        <Brand large />
        <h1>Reset link unavailable</h1>
        <p>This password reset link is invalid or has expired. Request a new link to continue.</p>
        {initialError && <div className="form-error" role="alert">{initialError}</div>}
        <button className="primary-button" onClick={() => navigate("/login")}>Back to sign in</button>
      </section>
    </main>;
  }

  if (resetComplete) {
    return <main className="login-page">
      <section className="login-card">
        <Brand large />
        <h1>Password updated</h1>
        <p className="form-success" role="status">{notice}</p>
        <button className="primary-button" onClick={() => navigate("/dashboard", { replace: true })}>Continue to dashboard</button>
      </section>
    </main>;
  }

  return <main className="login-page">
    <section className="login-card">
      <Brand large />
      <h1>{title}</h1>
      <p>{description}</p>
      {!resetPassword && view === "sign-in" && <>
        <button className="google-button" type="button" onClick={signInWithGoogle} disabled={busy}>
          <span className="google-mark" aria-hidden="true">G</span>
          Continue with Google
        </button>
        <div className="auth-divider"><span>or continue with email</span></div>
      </>}
      <form onSubmit={submit}>
        {mode !== "reset" && <label>Email<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>}
        {mode !== "forgot" && <label>Password<input type="password" autoComplete={mode === "reset" ? "new-password" : mode === "sign-up" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>}
        {(mode === "sign-up" || mode === "reset") && <label>Confirm password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></label>}
        {error && <div className="form-error" role="alert">{error}</div>}
        {notice && <div className="form-success" role="status">{notice}</div>}
        <button className="primary-button" disabled={busy}>
          {busy ? "Please wait…" : mode === "sign-up" ? "Create account" : mode === "forgot" ? "Send reset link" : mode === "reset" ? "Update password" : "Sign in"}
        </button>
      </form>
      {!resetPassword && <div className="auth-links">
        {view === "sign-in" && <>
          <button type="button" className="auth-link" onClick={() => { clearFeedback(); setView("forgot"); }}>Forgot password?</button>
          <span>New to SmartHarvest? <button type="button" className="auth-link" onClick={() => { clearFeedback(); setView("sign-up"); }}>Create an account</button></span>
        </>}
        {view !== "sign-in" && <button type="button" className="auth-link" onClick={() => { clearFeedback(); setView("sign-in"); }}>Back to sign in</button>}
      </div>}
      {resetPassword && notice && <button type="button" className="auth-link reset-back-link" onClick={() => navigate("/dashboard", { replace: true })}>Continue to dashboard</button>}
    </section>
  </main>;
}

function AuthCallback({ session, ready, error }) {
  const navigate = useNavigate();
  const [callbackError, setCallbackError] = useState("");

  useEffect(() => {
    if (!ready) return;
    if (session) {
      navigate("/dashboard", { replace: true });
      return;
    }
    const params = new URLSearchParams(window.location.search);
    setCallbackError(params.get("error_description") || error || "We couldn’t complete sign-in. Please try again.");
  }, [error, navigate, ready, session]);

  return <main className="login-page">
    <section className="login-card">
      <Brand large />
      {!ready ? <>
        <h1>Completing sign-in</h1>
        <p>Verifying your SmartHarvest 360 session…</p>
        <div className="auth-loading" role="status"><span />Please wait</div>
      </> : <>
        <h1>Sign-in incomplete</h1>
        <p className="form-error" role="alert">{callbackError}</p>
        <button className="primary-button" onClick={() => navigate("/login", { replace: true })}>Back to sign in</button>
      </>}
    </section>
  </main>;
}
function Brand({ large = false }) {
  return <div className={`brand ${large ? "logo-large" : ""}`}>
    <span className="brand-mark"><img src="/favicon.svg" alt="" /></span>
    <div><strong>SmartHarvest</strong><small>360 · STORAGE INTELLIGENCE</small></div>
  </div>;
}
function PageHeading({ eyebrow, title, description, actions }) {
  return <section className="page-heading">
    <div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1>
      {description && <p>{description}</p>}</div>
    {actions}
  </section>;
}
function Gauge({ type, value, updatedAt }) {
  const min = type === "temperature" ? -10 : 0;
  const max = type === "temperature" ? 50 : 100;
  const fraction = value === null ? 0 : Math.max(0, Math.min(1, (value - min) / (max - min)));
  const unit = type === "temperature" ? "\xB0C" : "%";
  const label = type === "temperature" ? "Air temperature" : "Relative humidity";
  return <article className="gauge-card">
    <div className="gauge-kicker">{label}</div>
    <div className={`gauge ${value === null ? "unavailable" : ""}`} aria-label={`${label}: ${value === null ? "unavailable" : `${value} ${unit}`}`}>
      <svg viewBox="0 0 240 145" role="img" aria-hidden="true">
        {Array.from({ length: 60 }, (_, index) => {
    const angle = 200 - index * (160 / 59);
    const radians = angle * Math.PI / 180;
    const cx = 120 + 92 * Math.cos(radians);
    const cy = 112 + 92 * Math.sin(radians);
    return <circle
      key={index}
      cx={cx}
      cy={cy}
      r={index % 5 === 0 ? 3.1 : 2.1}
      className={index / 59 <= fraction && value !== null ? "dot active" : "dot"}
    />;
  })}
      </svg>
      <div className="gauge-value">{value === null ? "\u2014" : value.toFixed(1)}<span>{value === null ? "" : unit}</span></div>
      <div className="gauge-status"><span />{value === null ? "Unavailable" : "Monitoring"}{updatedAt ? ` \xB7 ${formatKigaliTime(updatedAt)}` : ""}</div>
    </div>
  </article>;
}
function StatusCard({ icon, title, state, detail }) {
  const tone = state === "ONLINE" || state === "OK" ? "good" : state === "ERROR" ? "bad" : "neutral";
  return <div className="status-card">
    <div className="status-icon">{icon}</div>
    <div><span>{title}</span><strong className={tone}><i />{state}</strong><small>{detail}</small></div>
  </div>;
}
function MetricCard({ label, value, unit, icon }) {
  return <article className="metric-card">
    <div className="metric-label">{icon}<span>{label}</span></div>
    <strong>{value === null ? "\u2014" : value}{unit && value !== null && <small>{unit}</small>}</strong>
  </article>;
}
function EnvironmentChart({ readings, range, title = "Sensor history", loading = false }) {
  const width = 900, height = 250, pad = 36;
  const temperatures = readings.map((reading) => reading.air_temperature_c).filter((value) => value !== null);
  const lowTemp = temperatures.length ? Math.floor(Math.min(...temperatures) - 2) : -10;
  const highTemp = temperatures.length ? Math.max(lowTemp + 1, Math.ceil(Math.max(...temperatures) + 2)) : 50;
  const points = (key, low, high) => readings.map((reading, index) => {
    const value = reading[key];
    if (value === null) return null;
    const x = readings.length <= 1 ? pad : pad + index * (width - 2 * pad) / (readings.length - 1);
    const y = height - pad - (value - low) * (height - 2 * pad) / (high - low);
    return `${x},${y}`;
  }).filter(Boolean).join(" ");
  return <article className="chart-card">
    <header><div><span className="eyebrow">Environmental monitoring</span><h3>{title}</h3></div>
      {range === "Live" && <span className="live-pill">LIVE</span>}</header>
    {readings.length ? <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Air temperature and relative humidity chart">
      {[0, 1, 2, 3, 4].map((index) => <line
    key={index}
    x1={pad}
    x2={width - pad}
    y1={pad + index * (height - 2 * pad) / 4}
    y2={pad + index * (height - 2 * pad) / 4}
    className="grid-line"
  />)}
      <polyline points={points("air_temperature_c", lowTemp, highTemp)} className="line temp" />
      <polyline points={points("relative_humidity_percent", 0, 100)} className="line humidity" />
      {readings.map((reading, index) => {
    const x = readings.length <= 1 ? pad : pad + index * (width - 2 * pad) / (readings.length - 1);
    const temp = reading.air_temperature_c;
    const humidity = reading.relative_humidity_percent;
    return <g key={reading.id}>
          {temp !== null && <circle cx={x} cy={height - pad - (temp - lowTemp) * (height - 2 * pad) / (highTemp - lowTemp)} r="3" className="point temp-point">
            <title>{formatKigaliTime(reading.measured_at)} · Temperature {temp.toFixed(1)} °C</title>
          </circle>}
          {humidity !== null && <circle cx={x} cy={height - pad - humidity * (height - 2 * pad) / 100} r="3" className="point humidity-point">
            <title>{formatKigaliTime(reading.measured_at)} · Humidity {humidity.toFixed(1)}%</title>
          </circle>}
        </g>;
  })}
    </svg> : loading ? <div className="empty-chart chart-skeleton" role="status" aria-label="Loading sensor chart">
      <span /><span /><span /><span /><span /><span /><span />
    </div> : <div className="empty-chart">No sensor readings available in this time range.</div>}
    <footer><span><i className="temp-dot" />Temperature · °C (left scale)</span>
      <span><i className="humidity-dot" />Humidity · % (right scale)</span><small>{range}</small></footer>
  </article>;
}
function AggregateTrendChart({ title, points }) {
  const width = 900, height = 190, padX = 36, padY = 24;
  const temperatures = points.map((point) => point.summary?.averageAirTemperature ?? null).filter((value) => value !== null);
  const minTemperature = temperatures.length ? Math.floor(Math.min(...temperatures) - 2) : 0;
  const maxTemperature = temperatures.length ? Math.max(minTemperature + 1, Math.ceil(Math.max(...temperatures) + 2)) : 1;
  const x = (index) => points.length <= 1 ? width / 2 : padX + index * (width - 2 * padX) / (points.length - 1);
  const y = (value, min, max) => height - padY - (value - min) * (height - 2 * padY) / (max - min);
  const paths = (kind) => {
    const segments = [];
    let active = [];
    points.forEach((point, index) => {
      const value = kind === "temperature" ? point.summary?.averageAirTemperature : point.summary?.averageHumidity;
      if (value === null || value === void 0) {
        if (active.length) segments.push(active);
        active = [];
      } else {
        active.push(`${x(index)},${kind === "temperature" ? y(value, minTemperature, maxTemperature) : y(value, 0, 100)}`);
      }
    });
    if (active.length) segments.push(active);
    return segments;
  };
  const present = points.map((point, index) => ({ ...point, index })).filter((point) => point.summary);
  return <article className="aggregate-chart">
    <header><div><span className="eyebrow">Stored aggregates</span><h3>{title}</h3></div></header>
    {present.length ? <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-label={title}>
      {[0, 1, 2, 3].map((index) => <line
    key={index}
    x1={padX}
    x2={width - padX}
    y1={padY + index * (height - 2 * padY) / 3}
    y2={padY + index * (height - 2 * padY) / 3}
    className="grid-line"
  />)}
      {paths("temperature").map((segment, index) => <polyline key={`t-${index}`} points={segment.join(" ")} className="line temp" />)}
      {paths("humidity").map((segment, index) => <polyline key={`h-${index}`} points={segment.join(" ")} className="line humidity" />)}
      {present.map(({ label, summary, index }) => summary && <g key={`${label}-${index}`}>
        {summary.averageAirTemperature !== null && <circle cx={x(index)} cy={y(summary.averageAirTemperature, minTemperature, maxTemperature)} r="3" className="point temp-point">
          <title>{points[index].tooltip} · Average temperature {summary.averageAirTemperature.toFixed(2)} °C · Average humidity {summary.averageHumidity?.toFixed(2) ?? "\u2014"}% · {summary.readingCount} readings</title>
        </circle>}
        {summary.averageHumidity !== null && <circle cx={x(index)} cy={y(summary.averageHumidity, 0, 100)} r="3" className="point humidity-point">
          <title>{points[index].tooltip} · Average temperature {summary.averageAirTemperature?.toFixed(2) ?? "\u2014"} °C · Average humidity {summary.averageHumidity.toFixed(2)}% · {summary.readingCount} readings</title>
        </circle>}
        <text x={x(index)} y={height - 3} textAnchor="middle" className="chart-label">{label}</text>
      </g>)}
    </svg> : <div className="empty-chart">No aggregate data is available for this period.</div>}
    <footer><span><i className="temp-dot" />Average temperature · °C (left scale)</span>
      <span><i className="humidity-dot" />Average humidity · % (right scale)</span></footer>
  </article>;
}
function getMonitoringAlerts({ stale, latest, realtimeState, staleMinutes }) {
  const alerts = [];
  if (stale) alerts.push({
    title: latest ? "No recent sensor readings received" : "No sensor readings available yet",
    message: latest ? `Most recent measurement: ${formatKigaliTime(latest.measured_at)}. Stale after ${staleMinutes} minutes.` : "Waiting for the first device measurement.",
    icon: <Radio size={18} />
  });
  if (latest && latest.sensor_status !== "OK") alerts.push({
    title: "Sensor status needs attention",
    message: `Latest sensor status: ${latest.sensor_status}.`,
    icon: <Thermometer size={18} />
  });
  if (realtimeState !== "SUBSCRIBED") alerts.push({
    title: "Live connection needs attention",
    message: `Realtime status: ${realtimeState}.`,
    icon: <Cloud size={18} />
  });
  return alerts;
}
function AppDashboard({ session, theme, onToggleTheme }) {
  const { page: pageSlug } = useParams();
  const navigate = useNavigate();
  const page = pagesBySlug[pageSlug] ?? "Dashboard";
  useEffect(() => {
    if (!pagesBySlug[pageSlug]) navigate("/dashboard", { replace: true });
  }, [pageSlug, navigate]);
  const [facilities, setFacilities] = useState([]);
  const [facilityId, setFacilityId] = useState("");
  const [devices, setDevices] = useState([]);
  const [batches, setBatches] = useState([]);
  const [deviceId, setDeviceId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [aggregatePeriod, setAggregatePeriod] = useState("DAILY");
  const [chartRange, setChartRange] = useState("24 hours");
  const [monthKey, setMonthKey] = useState(monthKeyFor(/* @__PURE__ */ new Date()));
  const [selectedDate, setSelectedDate] = useState(dateKeyInKigali(/* @__PURE__ */ new Date()));
  const [dailyRows, setDailyRows] = useState([]);
  const [todayRows, setTodayRows] = useState([]);
  const [hourlyRows, setHourlyRows] = useState([]);
  const [latest, setLatest] = useState(null);
  const [chartReadings, setChartReadings] = useState([]);
  const [liveLoading, setLiveLoading] = useState(false);
  const [selectedHour, setSelectedHour] = useState(null);
  const [hourReadings, setHourReadings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [realtimeState, setRealtimeState] = useState("CONNECTING");
  const [menuOpen, setMenuOpen] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const [staleMinutes, setStaleMinutes] = useState(() => {
    const saved = Number(localStorage.getItem("smartharvest-stale-minutes"));
    return [5, 15, 30, 60].includes(saved) ? saved : 15;
  });
  const [refreshVersion, setRefreshVersion] = useState(0);
  const liveRequest = useRef(0);
  const monthRequest = useRef(0);
  const dayRequest = useRef(0);
  const refreshTimer = useRef(void 0);
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current !== void 0) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = void 0;
      setRefreshVersion((version) => version + 1);
    }, 250);
  }, []);
  const filter = useMemo(() => ({ facilityId, deviceId, batchId }), [facilityId, deviceId, batchId]);
  const todayKey = dateKeyInKigali(new Date(clock));
  const facility = facilities.find((item) => item.id === facilityId) ?? null;
  const matchingDevice = devices.find((item) => item.device_id === deviceId) ?? devices.find((item) => item.device_id === latest?.device_id) ?? devices[0] ?? null;
  const isHistoricalPage = page === "Historical calendar" || page === "Historical analytics";
  const readRaw = useCallback(async (from, to, descending = false, limit = 1e3) => {
    if (!supabase || !filter.facilityId) return [];
    let query = supabase.from("storage_readings").select("id,device_id,facility_id,batch_id,air_temperature_c,relative_humidity_percent,wifi_rssi_dbm,sensor_status,device_status,measured_at").eq("facility_id", filter.facilityId).order("measured_at", { ascending: !descending });
    if (filter.deviceId) query = query.eq("device_id", filter.deviceId);
    if (filter.batchId) query = query.eq("batch_id", filter.batchId);
    if (from) query = query.gte("measured_at", from);
    if (to) query = query.lt("measured_at", to);
    const readings = [];
    const pageSize = 1e3;
    for (let offset = 0; readings.length < limit; offset += pageSize) {
      const count = Math.min(pageSize, limit - readings.length);
      const { data, error } = await query.range(offset, offset + count - 1);
      if (error) throw error;
      readings.push(...(data ?? []).map(normalizeReading));
      if (!data || data.length < count) break;
    }
    return readings;
  }, [filter]);
  const loadLive = useCallback(async () => {
    const requestId = ++liveRequest.current;
    if (!supabase || !filter.facilityId) {
      setLatest(null);
      setChartReadings([]);
      setLiveLoading(false);
      return;
    }
    setLiveLoading(true);
    const now2 = /* @__PURE__ */ new Date();
    const selectedFrom = dateFrom ? kigaliDateTimeToDate(dateFrom).toISOString() : void 0;
    const selectedTo = dateTo ? kigaliDateTimeToDate(addDaysToKey(dateTo, 1)).toISOString() : void 0;
    const chartEnd = selectedTo ? Date.parse(selectedTo) : now2.getTime();
    const chartFrom = selectedFrom ?? new Date(chartEnd - rangeMilliseconds[chartRange]).toISOString();
    const chartTo = selectedTo ?? void 0;
    try {
      const [latestRows, plotRows] = await Promise.all([
        readRaw(selectedFrom, selectedTo, true, 1),
        readRaw(chartFrom, chartTo, true, 1200)
      ]);
      if (requestId !== liveRequest.current) return;
      setLatest(latestRows[0] ?? null);
      setChartReadings(plotRows.reverse());
    } finally {
      if (requestId === liveRequest.current) setLiveLoading(false);
    }
  }, [chartRange, dateFrom, dateTo, filter.facilityId, readRaw]);
  const loadMonth = useCallback(async () => {
    const requestId = ++monthRequest.current;
    if (!supabase || !filter.facilityId) {
      setDailyRows([]);
      setTodayRows([]);
      return;
    }
    const [year, month] = monthKey.split("-").map(Number);
    let from = kigaliDateTimeToDate(`${monthKey}-01`);
    let to = kigaliDateTimeToDate(shiftMonth(monthKey, 1) + "-01");
    if (dateFrom) from = new Date(Math.max(from.getTime(), kigaliDateTimeToDate(dateFrom).getTime()));
    if (dateTo) to = new Date(Math.min(to.getTime(), kigaliDateTimeToDate(addDaysToKey(dateTo, 1)).getTime()));
    if (to <= from) {
      setDailyRows([]);
      setTodayRows([]);
      return;
    }
    const rows = await readAverages(supabase, filter, "DAILY", from.toISOString(), to.toISOString());
    if (requestId !== monthRequest.current) return;
    setDailyRows(rows);
    const currentMonth = `${year}-${String(month).padStart(2, "0")}`;
    if (currentMonth === todayKey.slice(0, 7) && (!dateFrom || dateFrom <= todayKey) && (!dateTo || dateTo >= todayKey)) {
      setTodayRows(rows.filter((row) => dateKeyFromPeriod(row.period_start) === todayKey));
    } else {
      const todayStart = kigaliDateTimeToDate(todayKey).toISOString();
      const tomorrowStart = kigaliDateTimeToDate(addDaysToKey(todayKey, 1)).toISOString();
      const today = await readAverages(supabase, filter, "DAILY", todayStart, tomorrowStart);
      if (requestId !== monthRequest.current) return;
      setTodayRows((!dateFrom || dateFrom <= todayKey) && (!dateTo || dateTo >= todayKey) ? today : []);
    }
  }, [dateFrom, dateTo, filter, monthKey, todayKey]);
  const loadSelectedDay = useCallback(async () => {
    const requestId = ++dayRequest.current;
    if (!supabase || !filter.facilityId || dateFrom && selectedDate < dateFrom || dateTo && selectedDate > dateTo) {
      setHourlyRows([]);
      return;
    }
    const from = kigaliDateTimeToDate(selectedDate).toISOString();
    const to = kigaliDateTimeToDate(addDaysToKey(selectedDate, 1)).toISOString();
    const rows = await readAverages(supabase, filter, "HOURLY", from, to);
    if (requestId === dayRequest.current) setHourlyRows(rows);
  }, [dateFrom, dateTo, filter, selectedDate]);
  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 15e3);
    return () => window.clearInterval(interval);
  }, []);
  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    const loadFacilities = async () => {
      setLoading(true);
      setDataError("");
      const { data, error } = await supabase.from("facilities").select("id,name,location").order("name");
      if (cancelled) return;
      if (error) {
        setDataError(error.message);
        setLoading(false);
        return;
      }
      const items = data ?? [];
      setFacilities(items);
      setFacilityId((current) => current || items[0]?.id || "");
      setLoading(false);
    };
    loadFacilities().catch((error) => {
      if (!cancelled) {
        setDataError(error instanceof Error ? error.message : String(error));
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (!supabase || !facilityId) {
      setDevices([]);
      setBatches([]);
      setDeviceId("");
      setBatchId("");
      return;
    }
    let cancelled = false;
    const loadFacilityOptions = async () => {
      setDataError("");
      const [{ data: deviceData, error: deviceError }, { data: batchData, error: batchError }] = await Promise.all([
        supabase.from("devices").select("id,device_id,facility_id,device_name,device_type,firmware_version,is_active,device_status,last_seen_at").eq("facility_id", facilityId).order("device_name"),
        supabase.from("storage_batches").select("id,facility_id,batch_name,crop_type,quantity_kg,batch_status").eq("facility_id", facilityId).order("created_at", { ascending: false })
      ]);
      if (cancelled) return;
      if (deviceError || batchError) {
        setDataError(deviceError?.message ?? batchError?.message ?? "Could not load facility details.");
        return;
      }
      const nextDevices = deviceData ?? [];
      const nextBatches = batchData ?? [];
      setDevices(nextDevices);
      setBatches(nextBatches);
      setDeviceId((current) => nextDevices.some((item) => item.device_id === current) ? current : "");
      setBatchId((current) => nextBatches.some((item) => item.id === current) ? current : "");
    };
    loadFacilityOptions().catch((error) => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      cancelled = true;
    };
  }, [facilityId]);
  useEffect(() => {
    if (!filter.facilityId) return;
    let cancelled = false;
    setDataError("");
    loadLive().catch((error) => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      cancelled = true;
    };
  }, [loadLive, refreshVersion]);
  useEffect(() => {
    if (!filter.facilityId) return;
    let cancelled = false;
    loadMonth().catch((error) => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      cancelled = true;
    };
  }, [loadMonth, refreshVersion]);
  useEffect(() => {
    if (!filter.facilityId) return;
    let cancelled = false;
    loadSelectedDay().catch((error) => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      cancelled = true;
    };
  }, [loadSelectedDay, refreshVersion]);
  useEffect(() => {
    if (!supabase || !facilityId) return;
    let channel;
    let disposed = false;
    channel = supabase.channel(`smart-harvest-${facilityId}`).on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "storage_readings",
      filter: `facility_id=eq.${facilityId}`
    }, (payload) => {
      const reading = normalizeReading(payload.new);
      if (deviceId && reading.device_id !== deviceId) return;
      if (batchId && reading.batch_id !== batchId) return;
      const measuredAt = Date.parse(reading.measured_at);
      if (dateFrom && measuredAt < kigaliDateTimeToDate(dateFrom).getTime()) return;
      if (dateTo && measuredAt >= kigaliDateTimeToDate(addDaysToKey(dateTo, 1)).getTime()) return;
      const chartEnd = dateTo
        ? kigaliDateTimeToDate(addDaysToKey(dateTo, 1)).getTime()
        : Date.now();
      const chartFrom = dateFrom
        ? kigaliDateTimeToDate(dateFrom).getTime()
        : chartEnd - rangeMilliseconds[chartRange];
      if (measuredAt >= chartFrom && measuredAt < chartEnd) {
        setChartReadings((current) => {
          const inRange = current.filter((item) => {
            const timestamp = Date.parse(item.measured_at);
            return timestamp >= chartFrom && timestamp < chartEnd;
          });
          return inRange.some((item) => item.id === reading.id)
            ? inRange
            : [...inRange, reading].sort((a, b) => Date.parse(a.measured_at) - Date.parse(b.measured_at)).slice(-1200);
        });
      }
      setLatest((current) => !current || Date.parse(reading.measured_at) >= Date.parse(current.measured_at) ? reading : current);
      scheduleRefresh();
    }).on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "storage_averages",
      filter: `facility_id=eq.${facilityId}`
    }, (payload) => {
      const row = payload.new;
      if (deviceId && row.device_id !== deviceId) return;
      if (batchId && row.batch_id !== batchId) return;
      scheduleRefresh();
    }).subscribe((status) => {
      if (disposed) return;
      setRealtimeState(status);
      if (status === "SUBSCRIBED") scheduleRefresh();
    });
    return () => {
      disposed = true;
      if (channel) void supabase?.removeChannel(channel);
      if (refreshTimer.current !== void 0) {
        window.clearTimeout(refreshTimer.current);
        refreshTimer.current = void 0;
      }
    };
  }, [facilityId, deviceId, batchId, dateFrom, dateTo, chartRange, scheduleRefresh]);
  useEffect(() => {
    if (selectedHour === null || !supabase || !filter.facilityId || dateFrom && selectedDate < dateFrom || dateTo && selectedDate > dateTo) {
      setHourReadings([]);
      return;
    }
    let cancelled = false;
    const from = kigaliDateTimeToDate(selectedDate, selectedHour).toISOString();
    const to = kigaliDateTimeToDate(selectedDate, selectedHour + 1).toISOString();
    readRaw(from, to, false, 5e3).then((rows) => {
      if (!cancelled) setHourReadings(rows);
    }).catch((error) => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      cancelled = true;
    };
  }, [dateFrom, dateTo, filter.facilityId, readRaw, selectedDate, selectedHour, refreshVersion]);
  const byDay = useMemo(() => {
    const groups = /* @__PURE__ */ new Map();
    dailyRows.forEach((row) => {
      const key = dateKeyFromPeriod(row.period_start);
      groups.set(key, [...groups.get(key) ?? [], row]);
    });
    return new Map([...groups].map(([key, rows]) => [key, summarizeAverages(rows)]));
  }, [dailyRows]);
  const byHour = useMemo(() => {
    const groups = /* @__PURE__ */ new Map();
    hourlyRows.forEach((row) => {
      const hour = hourInKigali(new Date(row.period_start));
      groups.set(hour, [...groups.get(hour) ?? [], row]);
    });
    return new Map([...groups].map(([hour, rows]) => [hour, summarizeAverages(rows)]));
  }, [hourlyRows]);
  const dailyChartPoints = useMemo(() => {
    const [year, month] = monthKey.split("-").map(Number);
    const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return Array.from({ length: count }, (_, index) => {
      const key = addDaysToKey(`${monthKey}-01`, index);
      const summary = byDay.get(key) ?? null;
      return { label: String(index + 1), tooltip: key, summary };
    });
  }, [byDay, monthKey]);
  const hourlyChartPoints = useMemo(() => Array.from({ length: 24 }, (_, hour) => ({
    label: `${String(hour).padStart(2, "0")}:00`,
    tooltip: `${selectedDate} ${String(hour).padStart(2, "0")}:00\u2013${String(hour).padStart(2, "0")}:59 Kigali`,
    summary: byHour.get(hour) ?? null
  })), [byHour, selectedDate]);
  const now = new Date(clock);
  const todaySummary = summarizeAverages(todayRows);
  const currentHour = hourInKigali(now);
  const currentHourSummary = selectedDate === todayKey ? byHour.get(currentHour) : void 0;
  const isStale = !latest || clock - Date.parse(latest.measured_at) > staleMinutes * 6e4;
  const deviceStatus = matchingDevice?.device_status ?? "OFFLINE";
  const cloudStatus = realtimeState === "SUBSCRIBED" ? "ONLINE" : realtimeState === "CHANNEL_ERROR" || realtimeState === "TIMED_OUT" ? "ERROR" : "OFFLINE";
  const alerts = getMonitoringAlerts({ stale: isStale, latest, realtimeState, staleMinutes });
  const nav = [
    ["Dashboard", LayoutDashboard],
    ["Live monitoring", Radio],
    ["Historical calendar", CalendarDays],
    ["Historical analytics", History],
    ["Devices", Wifi],
    ["Storage batches", Package],
    ["Notifications", Bell],
    ["Settings", Settings],
    ["Profile", UserRound]
  ];
  const goTo = (name) => {
    navigate(`/${slugsByPage[name] ?? "dashboard"}`);
    setMenuOpen(false);
  };
  const selectedSummary = byDay.get(selectedDate);
  const dayAllowed = (!dateFrom || selectedDate >= dateFrom) && (!dateTo || selectedDate <= dateTo);
  const selectedDeviceName = devices.find((item) => item.device_id === deviceId)?.device_name ?? "All devices";
  const selectedBatchName = batches.find((item) => item.id === batchId)?.batch_name ?? "All batches";
  const openHour = (hour) => {
    if (!byHour.has(hour)) return;
    setSelectedHour(hour);
  };
  return <div className="app-shell">
    <aside className={`sidebar ${menuOpen ? "open" : ""}`}>
      <Brand />
      <button className="close-menu" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18} /></button>
      <div className="sidebar-caption">WORKSPACE</div>
      <nav aria-label="Main navigation">{nav.map(([label, Icon]) => <button key={label} className={page === label ? "active" : ""} aria-current={page === label ? "page" : void 0} onClick={() => goTo(label)}><Icon size={18} /><span>{label}</span></button>)}</nav>
      <div className="sidebar-footer-note"><span className="sidebar-footer-leaf"><Leaf size={14} /></span>Built for storage teams</div>
      <button className="signout" onClick={() => void supabase?.auth.signOut()}><LogOut size={17} />Sign out</button>
    </aside>
    {menuOpen && <button className="menu-backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
    <main className="main">
      <header className="topbar">
        <button className="mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open navigation" aria-expanded={menuOpen}><Menu size={20} /></button>
        <div className="facility-picker"><span>Facility</span>
          <select aria-label="Select facility" value={facilityId} onChange={(event) => {
    setFacilityId(event.target.value);
    setDeviceId("");
    setBatchId("");
  }}>
            {!facilities.length && <option value="">No facility</option>}
            {facilities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <div className="top-actions">
          <button className="theme-toggle" onClick={onToggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button className="notification-button" aria-label={`Notifications${alerts.length ? `, ${alerts.length} active` : ""}`} onClick={() => goTo("Notifications")}><Bell size={18} />{alerts.length > 0 && <i aria-hidden="true" />}</button>
          <button className="profile" onClick={() => goTo("Profile")} aria-label="Open profile">
            <span>{session.user.email?.slice(0, 2).toUpperCase() ?? "SH"}</span>
            <div><strong>{session.user.email ?? "Account"}</strong><small>Authenticated member</small></div>
            <ChevronDown size={14} />
          </button>
        </div>
      </header>

      <section className="filter-bar" aria-label="Monitoring filters">
        <label>Device<select value={deviceId} onChange={(event) => setDeviceId(event.target.value)}>
          <option value="">All devices</option>
          {devices.map((item) => <option key={item.id} value={item.device_id}>{item.device_name}</option>)}
        </select></label>
        <label>Storage batch<select value={batchId} onChange={(event) => setBatchId(event.target.value)}>
          <option value="">All batches</option>
          {batches.map((item) => <option key={item.id} value={item.id}>{item.batch_name}</option>)}
        </select></label>
        <label>From<input type="date" value={dateFrom} max={dateTo || void 0} onChange={(event) => setDateFrom(event.target.value)} /></label>
        <label>To<input type="date" value={dateTo} min={dateFrom || void 0} onChange={(event) => setDateTo(event.target.value)} /></label>
        {(deviceId || batchId || dateFrom || dateTo) && <button className="clear-filters" onClick={() => {
    setDeviceId("");
    setBatchId("");
    setDateFrom("");
    setDateTo("");
  }}>Clear filters</button>}
      </section>

      {dataError && <div className="error-banner" role="alert"><strong>Could not load monitoring data</strong><span>{dataError}</span><button onClick={() => setRefreshVersion((version) => version + 1)}>Retry</button></div>}
      {loading ? <div className="loading-inline"><span />Loading facility data…</div> : !facility ? <div className="empty-state page-empty">No facilities are available for this account.</div> : <>
        {(page === "Dashboard" || page === "Live monitoring") && <>
          <section className="hero">
            <div className="hero-heading">
              <div><span className="eyebrow">Storage environment · {facility.name}</span><h1>{page === "Dashboard" ? "Monitoring overview" : "Live storage monitoring"}</h1></div>
              <label className="range-select"><span>Chart range</span><select value={chartRange} onChange={(event) => setChartRange(event.target.value)}>
                {Object.keys(rangeMilliseconds).map((label) => <option key={label}>{label}</option>)}
              </select></label>
            </div>
            <div className="gauges">
              <Gauge type="temperature" value={latest?.air_temperature_c ?? null} updatedAt={latest?.measured_at} />
              <Gauge type="humidity" value={latest?.relative_humidity_percent ?? null} updatedAt={latest?.measured_at} />
            </div>
          </section>
          {isStale && <div className="warning-banner"><Radio size={17} /><span>{latest ? `No recent sensor readings received within ${staleMinutes} minutes. Monitoring data may be stale.` : "No sensor readings available yet."}</span></div>}
          <section className="status-grid">
            <StatusCard icon={<Wifi size={19} />} title="ESP32 device" state={deviceStatus} detail={matchingDevice ? `${matchingDevice.device_name} \xB7 ${matchingDevice.device_id} \xB7 ${matchingDevice.firmware_version ?? "Firmware \u2014"}` : "No device registered"} />
            <StatusCard icon={<Thermometer size={19} />} title="Sensor" state={latest?.sensor_status ?? "UNAVAILABLE"} detail={latest ? `Last reading ${formatKigaliTime(latest.measured_at)}` : "No measurement"} />
            <StatusCard icon={<Cloud size={19} />} title="Supabase Realtime" state={cloudStatus} detail={latest?.wifi_rssi_dbm !== null && latest?.wifi_rssi_dbm !== void 0 ? `Wi-Fi RSSI ${latest.wifi_rssi_dbm} dBm` : `Last device communication ${formatKigaliTime(matchingDevice?.last_seen_at)}`} />
          </section>
          {realtimeState !== "SUBSCRIBED" && <div className="connection-note">Live updates are {realtimeState.toLowerCase().replace("_", " ")}. The dashboard will reconnect automatically.</div>}
          <section className="metrics-grid">
            <MetricCard label="Latest temperature" value={latest?.air_temperature_c?.toFixed(1) ?? null} unit="°C" icon={<Thermometer size={16} />} />
            <MetricCard label="Latest humidity" value={latest?.relative_humidity_percent?.toFixed(1) ?? null} unit="%" icon={<Radio size={16} />} />
            <MetricCard label="Today's average temperature" value={todaySummary.averageAirTemperature?.toFixed(1) ?? null} unit="°C" icon={<CircleGauge size={16} />} />
            <MetricCard label="Today's average humidity" value={todaySummary.averageHumidity?.toFixed(1) ?? null} unit="%" icon={<CircleGauge size={16} />} />
            <MetricCard label="Readings today" value={todaySummary.readingCount} icon={<History size={16} />} />
            <MetricCard label="Last communication" value={matchingDevice?.last_seen_at ? formatKigaliTime(matchingDevice.last_seen_at) : null} icon={<Wifi size={16} />} />
          </section>
          {currentHourSummary && <section className="live-hour-strip">
            <span className="live-pill">LIVE HOUR</span>
            <strong>{String(currentHour).padStart(2, "0")}:00–{String(currentHour).padStart(2, "0")}:59 Kigali</strong>
            <span>Average temperature {currentHourSummary.averageAirTemperature?.toFixed(1) ?? "\u2014"} °C</span>
            <span>Average humidity {currentHourSummary.averageHumidity?.toFixed(1) ?? "\u2014"}%</span>
            <span>{currentHourSummary.readingCount} readings</span>
          </section>}
          <EnvironmentChart readings={chartReadings} range={chartRange} loading={liveLoading} />
          {page === "Dashboard" && <>
            <section className="dashboard-insights">
              <article className="panel-card condition-overview">
                <header className="panel-heading">
                  <div className="panel-title"><span className="insight-icon"><Leaf size={18} /></span><div><span className="eyebrow">Storage condition overview</span><h2>Air environment</h2></div></div>
                  <span className={`condition-pill ${isStale ? "is-stale" : "is-current"}`}>{latest ? isStale ? "Stale" : "Current" : "Awaiting data"}</span>
                </header>
                {latest ? <div className="condition-values">
                  <div><span><Thermometer size={15} />Air temperature</span><strong>{latest.air_temperature_c?.toFixed(1) ?? "—"}<small>°C</small></strong></div>
                  <div><span><Droplets size={15} />Relative humidity</span><strong>{latest.relative_humidity_percent?.toFixed(1) ?? "—"}<small>%</small></strong></div>
                </div> : <div className="insight-empty"><Activity size={18} /><span>No sensor readings are available yet.</span></div>}
                <p className="insight-note"><ShieldCheck size={15} />The connected DHT22 reports ambient air temperature and relative humidity only; it does not measure grain temperature or grain moisture.</p>
                <div className="insight-foot"><Clock3 size={14} /><span>Last sensor update: {latest ? formatKigaliTime(latest.measured_at) : "No reading yet"} · Africa/Kigali</span></div>
              </article>
              <article className="panel-card alert-summary">
                <header className="panel-heading">
                  <div><span className="eyebrow">System signals</span><h2>Notifications & alerts</h2></div>
                  <button className="text-link" onClick={() => goTo("Notifications")}>View all <ArrowRight size={15} /></button>
                </header>
                {alerts.length ? <div className="alert-preview-list">{alerts.slice(0, 3).map((alert) => <div className="alert-preview" key={alert.title}>
                  <span className="alert-preview-icon">{alert.icon}</span><div><strong>{alert.title}</strong><p>{alert.message}</p></div>
                </div>)}</div> : <div className="insight-empty"><ShieldCheck size={18} /><span>No active device or connection alerts.</span></div>}
              </article>
            </section>
            <section className="panel-card recent-readings">
              <header className="panel-heading">
                <div><span className="eyebrow">Live feed</span><h2>Recent readings</h2></div>
                <span className="table-caption">Times shown in Africa/Kigali</span>
              </header>
              {chartReadings.length ? <div className="responsive-table"><table>
                <thead><tr><th>Measured at</th><th>Device</th><th>Air temperature</th><th>Relative humidity</th><th>Sensor</th></tr></thead>
                <tbody>{chartReadings.slice(-5).reverse().map((reading) => <tr key={reading.id}>
                  <td>{formatKigaliTime(reading.measured_at)}</td>
                  <td>{devices.find((item) => item.device_id === reading.device_id)?.device_name ?? reading.device_id}</td>
                  <td>{reading.air_temperature_c?.toFixed(1) ?? "—"}{reading.air_temperature_c !== null ? " °C" : ""}</td>
                  <td>{reading.relative_humidity_percent?.toFixed(1) ?? "—"}{reading.relative_humidity_percent !== null ? "%" : ""}</td>
                  <td><span className={`table-status ${reading.sensor_status?.toLowerCase() ?? "unknown"}`}>{reading.sensor_status ?? "Unknown"}</span></td>
                </tr>)}</tbody>
              </table></div> : liveLoading ? <div className="reading-skeletons" role="status" aria-label="Loading recent readings"><span /><span /><span /></div> : <div className="insight-empty"><Activity size={18} /><span>No readings in the selected time range.</span></div>}
            </section>
          </>}
        </>}

        {isHistoricalPage && <>
          <PageHeading eyebrow="Africa/Kigali time" title={page} description="Explore measured air conditions by day and hour." actions={
            <label className="period-filter">Period type
              <select value={aggregatePeriod} onChange={(event) => setAggregatePeriod(event.target.value)}>
                <option value="DAILY">Daily averages</option><option value="HOURLY">Hourly averages</option>
              </select>
            </label>
          } />
          <Calendar monthKey={monthKey} setMonthKey={setMonthKey} selectedDate={selectedDate} setSelectedDate={(date) => {
    setSelectedDate(date);
    setSelectedHour(null);
  }} summaries={byDay} />
          <section className="day-overview">
            <header><div><span className="eyebrow">Selected day · Africa/Kigali</span><h3>{selectedDate}</h3>
              <p className="day-context">{facility.name} · {selectedDeviceName} · {selectedBatchName}</p></div>
              {selectedDate === todayKey && <span className="live-pill">TODAY · UPDATING</span>}
            </header>
            {!dayAllowed || !selectedSummary ? <div className="empty-state">No monitoring data was recorded on this date.</div> : <div className="day-summary">
                <MetricCard label="Average temperature" value={selectedSummary.averageAirTemperature?.toFixed(1) ?? null} unit="°C" icon={<Thermometer size={16} />} />
                <MetricCard label="Average humidity" value={selectedSummary.averageHumidity?.toFixed(1) ?? null} unit="%" icon={<Radio size={16} />} />
                <MetricCard label="Readings" value={selectedSummary.readingCount} icon={<History size={16} />} />
                <MetricCard label="Temperature min / max" value={selectedSummary.minAirTemperature === null ? null : `${selectedSummary.minAirTemperature.toFixed(1)} / ${selectedSummary.maxAirTemperature?.toFixed(1)}`} unit="°C" icon={<CircleGauge size={16} />} />
                <MetricCard label="Humidity min / max" value={selectedSummary.minHumidity === null ? null : `${selectedSummary.minHumidity.toFixed(1)} / ${selectedSummary.maxHumidity?.toFixed(1)}`} unit="%" icon={<CircleGauge size={16} />} />
              </div>}
          </section>
          <section className="hourly-card">
            <header><div><span className="eyebrow">24 hourly periods</span><h3>Hourly breakdown</h3></div>
              {selectedHour !== null && <button className="clear-filters" onClick={() => setSelectedHour(null)}>Close hour details</button>}
            </header>
            <div className="hourly-scroll"><table className="hourly-table">
              <thead><tr><th>Hour (Kigali)</th><th>Avg temp</th><th>Min / max temp</th><th>Avg humidity</th><th>Min / max humidity</th><th>Readings</th></tr></thead>
              <tbody>{Array.from({ length: 24 }, (_, hour) => {
    const summary = byHour.get(hour);
    const live = selectedDate === todayKey && hour === currentHour;
    return <tr key={hour} className={`${summary ? "has-data" : "no-hour-data"} ${live ? "current-hour" : ""} ${selectedHour === hour ? "selected-hour" : ""}`}>
                  <td><button disabled={!summary} onClick={() => openHour(hour)}>{String(hour).padStart(2, "0")}:00–{String(hour).padStart(2, "0")}:59 {live && <span className="live-pill">LIVE</span>}</button></td>
                  {summary ? <>
                    <td>{summary.averageAirTemperature?.toFixed(1) ?? "\u2014"} °C</td>
                    <td>{summary.minAirTemperature?.toFixed(1) ?? "\u2014"} / {summary.maxAirTemperature?.toFixed(1) ?? "\u2014"}</td>
                    <td>{summary.averageHumidity?.toFixed(1) ?? "\u2014"}%</td>
                    <td>{summary.minHumidity?.toFixed(1) ?? "\u2014"} / {summary.maxHumidity?.toFixed(1) ?? "\u2014"}</td>
                    <td>{summary.readingCount}</td>
                  </> : <td colSpan={5}>No data</td>}
                </tr>;
  })}</tbody>
            </table></div>
          </section>
          <AggregateTrendChart
    title={aggregatePeriod === "DAILY" ? `${formatKigaliMonth(monthKey + "-01")} \xB7 daily averages` : `${selectedDate} \xB7 hourly averages`}
    points={aggregatePeriod === "DAILY" ? dailyChartPoints : hourlyChartPoints}
  />
          {selectedHour !== null && <section className="hour-detail">
            <header><div><span className="eyebrow">Underlying raw ESP32 readings</span><h3>{selectedDate} · {String(selectedHour).padStart(2, "0")}:00–{String(selectedHour).padStart(2, "0")}:59</h3></div>
              {selectedDate === todayKey && selectedHour === currentHour && <span className="live-pill">LIVE</span>}
            </header>
            <EnvironmentChart readings={hourReadings} range="Selected hour raw readings" title="Raw readings for selected hour" />
            {hourReadings.length ? <div className="raw-table-wrap"><table className="raw-table">
              <thead><tr><th>Measured at · Kigali</th><th>Air temperature</th><th>Relative humidity</th><th>Sensor</th><th>Wi-Fi RSSI</th></tr></thead>
              <tbody>{hourReadings.map((reading) => <tr key={reading.id}>
                <td>{formatKigaliTime(reading.measured_at)}</td><td>{reading.air_temperature_c?.toFixed(2) ?? "\u2014"} °C</td>
                <td>{reading.relative_humidity_percent?.toFixed(2) ?? "\u2014"}%</td><td>{reading.sensor_status}</td>
                <td>{reading.wifi_rssi_dbm ?? "\u2014"}{reading.wifi_rssi_dbm !== null ? " dBm" : ""}</td>
              </tr>)}</tbody>
            </table></div> : <div className="empty-state">No raw sensor readings are available for this hour.</div>}
          </section>}
        </>}

        {page === "Devices" && <DevicesPage devices={devices} />}
        {page === "Storage batches" && <BatchesPage batches={batches} />}
        {page === "Notifications" && <NotificationsPage alerts={alerts} />}
        {page === "Settings" && <SettingsPage facility={facility} staleMinutes={staleMinutes} onChange={(minutes) => {
    setStaleMinutes(minutes);
    localStorage.setItem("smartharvest-stale-minutes", String(minutes));
  }} />}
        {page === "Profile" && <ProfilePage session={session} />}
      </>}
    </main>
  </div>;
}
function Calendar({ monthKey, setMonthKey, selectedDate, setSelectedDate, summaries }) {
  const today = dateKeyInKigali(/* @__PURE__ */ new Date());
  const days = monthGridDays(monthKey);
  const shownMonth = monthKey.slice(0, 7);
  const moveMonth = (delta) => {
    const next = shiftMonth(monthKey, delta);
    const [year, month] = next.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const selectedDay = Number(selectedDate.slice(-2));
    setMonthKey(next);
    setSelectedDate(`${next}-${String(Math.min(selectedDay, daysInMonth)).padStart(2, "0")}`);
  };
  return <article className="calendar-card">
    <header className="calendar-header">
      <div><span className="eyebrow">Measured aggregates · Africa/Kigali</span><h3>{formatKigaliMonth(monthKey + "-01")}</h3></div>
      <div className="calendar-actions">
        <button aria-label="Previous month" onClick={() => moveMonth(-1)}><ChevronLeft size={17} /></button>
        <button className="today" onClick={() => {
    setMonthKey(today.slice(0, 7));
    setSelectedDate(today);
  }}>Today</button>
        <button aria-label="Next month" onClick={() => moveMonth(1)}><ChevronRight size={17} /></button>
      </div>
    </header>
    <div className="weekday-row">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day}>{day}</span>)}</div>
    <div className="calendar-grid">{days.map((day) => {
    const summary = summaries.get(day);
    return <button
      key={day}
      className={`day-cell ${day.slice(0, 7) !== shownMonth ? "muted" : ""} ${day === today ? "today-cell" : ""} ${day === selectedDate ? "selected-day" : ""} ${summary ? "has-day-data" : ""}`}
      aria-label={`${day}${summary ? `, ${summary.readingCount} readings` : ", no data"}`}
      onClick={() => {
        setSelectedDate(day);
        if (day.slice(0, 7) !== monthKey) setMonthKey(day.slice(0, 7));
      }}
    >
        <span className="day-number">{Number(day.slice(-2))}</span>
        {summary ? <><small>T <b>{summary.averageAirTemperature?.toFixed(1) ?? "\u2014"}°</b></small>
          <small>H <b>{summary.averageHumidity?.toFixed(0) ?? "\u2014"}%</b></small>
          <em>{summary.readingCount} readings</em></> : <small className="no-data">No data</small>}
      </button>;
  })}</div>
  </article>;
}
function DevicesPage({ devices }) {
  return <><PageHeading eyebrow="Hardware" title="Devices" description="Monitor registered ESP32 devices and their latest reported status." />
    <div className="table-card">{devices.length ? <table><thead><tr><th>Device</th><th>Type</th><th>Status</th><th>Firmware</th><th>Last seen</th><th>Active</th></tr></thead>
      <tbody>{devices.map((device) => <tr key={device.id}><td><strong>{device.device_name}</strong><small>{device.device_id}</small></td>
        <td>{device.device_type}</td><td><span className={`table-status ${device.device_status.toLowerCase()}`}>{device.device_status}</span></td>
        <td>{device.firmware_version ?? "\u2014"}</td><td>{formatKigaliTime(device.last_seen_at)}</td><td>{device.is_active ? "Active" : "Inactive"}</td></tr>)}</tbody>
    </table> : <div className="empty-state"><Wifi size={22} /><strong>No devices registered</strong><span>Devices assigned to this facility will appear here.</span></div>}</div></>;
}
function BatchesPage({ batches }) {
  return <><PageHeading eyebrow="Inventory" title="Storage batches" description="Review crop lots recorded for the selected storage facility." />
    <div className="batch-grid">{batches.length ? batches.map((batch) => <article key={batch.id} className="batch-card">
      <span className="batch-crop"><Leaf size={14} />{batch.crop_type}</span><h3>{batch.batch_name}</h3><strong>{batch.quantity_kg?.toLocaleString() ?? "\u2014"} <small>kg</small></strong><em>{batch.batch_status}</em>
    </article>) : <div className="empty-state"><Package size={22} /><strong>No storage batches yet</strong><span>Recorded batches for this facility will appear here.</span></div>}</div></>;
}
function NotificationsPage({ alerts }) {
  return <><PageHeading eyebrow="System signals" title="Notifications" description="Current alerts derived from sensor, device and live connection status." />
    <div className="notification-list">{alerts.length ? alerts.map((alert) => <article key={alert.title}><span className="notification-icon">{alert.icon}</span><div><strong>{alert.title}</strong><p>{alert.message}</p></div></article>) : <div className="empty-state"><ShieldCheck size={22} /><strong>All clear</strong><span>No active device or connection alerts.</span></div>}</div></>;
}
function SettingsPage({ facility, staleMinutes, onChange }) {
  return <><PageHeading eyebrow="Configuration" title="Settings" description="Review facility details and tune when sensor readings are marked stale." />
    <section className="settings-card">
      <label>Facility name<input value={facility?.name ?? ""} readOnly /></label>
      <label>Location<input value={facility?.location ?? ""} readOnly /></label>
      <label>Stale sensor warning after<select value={staleMinutes} onChange={(event) => onChange(Number(event.target.value))}>
        {[5, 15, 30, 60].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
      </select></label>
      <p>Facility details are read-only here; update permissions remain enforced by Supabase RLS.</p>
    </section></>;
}
function ProfilePage({ session }) {
  const email = session.user.email ?? "Account";
  const initials = email.slice(0, 2).toUpperCase();
  return <><PageHeading eyebrow="Account" title="Profile" description="Your signed-in SmartHarvest 360 account." />
    <section className="profile-card">
      <div className="profile-avatar">{initials}</div>
      <div className="profile-details"><span className="eyebrow">Signed-in account</span><h2>{email}</h2><p>Authenticated with Supabase. Facility access is governed by your assigned membership.</p></div>
      <button className="secondary-button" onClick={() => void supabase?.auth.signOut()}><LogOut size={16} />Sign out</button>
    </section>
  </>;
}
function App() {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [sessionError, setSessionError] = useState("");
  const [theme, setTheme] = useState(() => localStorage.getItem("smartharvest-theme") === "dark" ? "dark" : "light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem("smartharvest-theme", theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#101b15" : "#0b4b35");
  }, [theme]);
  useEffect(() => {
    if (!supabase) {
      setReady(true);
      return;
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
    void supabase.auth.getSession().then(({ data: sessionData, error }) => {
      if (!active || authEventReceived) return;
      if (error) {
        console.error("Unable to restore the Supabase session:", error.message);
        setSessionError(`Unable to restore your session: ${error.message}`);
      } else {
        setSessionError("");
      }
      setSession(sessionData.session);
      setReady(true);
    }).catch((error) => {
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
  if (!ready) return <div className="boot-state"><span />Loading SmartHarvest 360…</div>;
  if (!supabase) return <main className="login-page"><section className="login-card"><Brand large /><h1>Configuration required</h1>
    <p>Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in the local environment to connect the application.</p></section></main>;
  return <BrowserRouter>
    <Routes>
      <Route path="/login" element={session ? <Navigate to="/dashboard" replace /> : <Login initialError={sessionError} />} />
      <Route path="/auth/callback" element={<AuthCallback session={session} ready={ready} error={sessionError} />} />
      <Route path="/reset-password" element={<Login resetPassword session={session} initialError={sessionError} />} />
      <Route path="/" element={<Navigate to={session ? "/dashboard" : "/login"} replace />} />
      <Route path="/:page/*" element={session ? <AppDashboard session={session} theme={theme} onToggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")} /> : <Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to={session ? "/dashboard" : "/login"} replace />} />
    </Routes>
  </BrowserRouter>;
}

export default App;
