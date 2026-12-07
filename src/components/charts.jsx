import React from "react";
import { formatKigaliTime } from "../services/monitoringService.js";

export function Gauge({ type, value, updatedAt, label }) {
  const min = type === "temperature" ? -10 : 0;
  const max = type === "temperature" ? 50 : 100;
  const fraction = value === null || value === undefined ? 0 : Math.max(0, Math.min(1, (value - min) / (max - min)));
  const unit = type === "temperature" ? "°C" : "%";
  const title = label ?? (type === "temperature" ? "Air temperature" : "Relative humidity");
  return (
    <article className="gauge-card">
      <div className="gauge-kicker">{title}</div>
      <div className={`gauge ${value === null || value === undefined ? "unavailable" : ""}`} aria-label={`${title}: ${value === null || value === undefined ? "unavailable" : `${value} ${unit}`}`}>
        <svg viewBox="0 0 240 145" role="img" aria-hidden="true">
          {Array.from({ length: 60 }, (_, index) => {
            const angle = 200 - index * (160 / 59);
            const radians = angle * Math.PI / 180;
            const cx = 120 + 92 * Math.cos(radians);
            const cy = 112 + 92 * Math.sin(radians);
            return <circle key={index} cx={cx} cy={cy} r={index % 5 === 0 ? 3.1 : 2.1} className={index / 59 <= fraction && value !== null && value !== undefined ? "dot active" : "dot"} />;
          })}
        </svg>
        <div className="gauge-value">{value === null || value === undefined ? "—" : Number(value).toFixed(1)}<span>{value === null || value === undefined ? "" : unit}</span></div>
        <div className="gauge-status"><span />{value === null || value === undefined ? "Unavailable" : "Monitoring"}{updatedAt ? ` · ${formatKigaliTime(updatedAt)}` : ""}</div>
      </div>
    </article>
  );
}

export function EnvironmentChart({ readings, range, title = "Sensor history", loading = false, showGrain = false }) {
  const width = 900, height = 250, pad = 36;
  const temperatures = readings.map((reading) => reading.air_temperature_c).filter((value) => value !== null && value !== undefined);
  const lowTemp = temperatures.length ? Math.floor(Math.min(...temperatures) - 2) : -10;
  const highTemp = temperatures.length ? Math.max(lowTemp + 1, Math.ceil(Math.max(...temperatures) + 2)) : 50;
  const points = (key, low, high) => readings.map((reading, index) => {
    const value = reading[key];
    if (value === null || value === undefined) return null;
    const x = readings.length <= 1 ? pad : pad + index * (width - 2 * pad) / (readings.length - 1);
    const y = height - pad - (value - low) * (height - 2 * pad) / (high - low);
    return `${x},${y}`;
  }).filter(Boolean).join(" ");
  const grainAvailable = showGrain && readings.some((reading) => reading.grain_temperature_c !== null && reading.grain_temperature_c !== undefined);
  return (
    <article className="chart-card">
      <header>
        <div><span className="eyebrow">Environmental monitoring</span><h3>{title}</h3></div>
        {range === "Live" && <span className="live-pill">LIVE</span>}
      </header>
      {readings.length ? (
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Air temperature and relative humidity chart">
          {[0, 1, 2, 3, 4].map((index) => (
            <line key={index} x1={pad} x2={width - pad} y1={pad + index * (height - 2 * pad) / 4} y2={pad + index * (height - 2 * pad) / 4} className="grid-line" />
          ))}
          <polyline points={points("air_temperature_c", lowTemp, highTemp)} className="line temp" />
          <polyline points={points("relative_humidity_percent", 0, 100)} className="line humidity" />
          {grainAvailable && <polyline points={points("grain_temperature_c", lowTemp, highTemp)} className="line grain" />}
          {readings.map((reading, index) => {
            const x = readings.length <= 1 ? pad : pad + index * (width - 2 * pad) / (readings.length - 1);
            const temp = reading.air_temperature_c;
            const humidity = reading.relative_humidity_percent;
            return (
              <g key={reading.id}>
                {reading.air_temperature_c !== null && reading.air_temperature_c !== undefined && (
                  <circle cx={x} cy={height - pad - (reading.air_temperature_c - lowTemp) * (height - 2 * pad) / (highTemp - lowTemp)} r="3" className="point temp-point">
                    <title>{formatKigaliTime(reading.measured_at)} · Temperature {Number(reading.air_temperature_c).toFixed(1)} °C</title>
                  </circle>
                )}
                {reading.relative_humidity_percent !== null && reading.relative_humidity_percent !== undefined && (
                  <circle cx={x} cy={height - pad - reading.relative_humidity_percent * (height - 2 * pad) / 100} r="3" className="point humidity-point">
                    <title>{formatKigaliTime(reading.measured_at)} · Humidity {Number(reading.relative_humidity_percent).toFixed(1)}%</title>
                  </circle>
                )}
              </g>
            );
          })}
        </svg>
      ) : loading ? (
        <div className="empty-chart chart-skeleton" role="status" aria-label="Loading sensor chart">
          <span /><span /><span /><span /><span /><span /><span />
        </div>
      ) : (
        <div className="empty-chart">No sensor readings available in this time range.</div>
      )}
      <footer>
        <span><i className="temp-dot" />Temperature · °C</span>
        <span><i className="humidity-dot" />Humidity · %</span>
        {grainAvailable && <span><i className="grain-dot" />Grain temp · °C</span>}
        <small>{range}</small>
      </footer>
    </article>
  );
}

/**
 * Single-axis trend chart used by analytics, batch and device detail pages.
 * series: [{ name, values: (number|null)[], tone: "temp" | "humidity" | "grain" | "moisture" }]
 */
export function MetricTrendChart({ title, eyebrow = "Stored aggregates", unit = "", labels = [], series = [], emptyLabel = "No data is available for this period." }) {
  const width = 900, height = 210, padX = 40, padY = 24;
  const allValues = series.flatMap((entry) => entry.values).filter((value) => value !== null && value !== undefined);
  const low = allValues.length ? Math.floor(Math.min(...allValues) - 2) : 0;
  const high = allValues.length ? Math.max(low + 1, Math.ceil(Math.max(...allValues) + 2)) : 1;
  const x = (index) => (labels.length <= 1 ? width / 2 : padX + index * (width - 2 * padX) / (labels.length - 1));
  const y = (value) => height - padY - (value - low) * (height - 2 * padY) / (high - low);
  const segments = (values) => {
    const result = [];
    let active = [];
    values.forEach((value, index) => {
      if (value === null || value === undefined) {
        if (active.length) result.push(active);
        active = [];
      } else {
        active.push(`${x(index)},${y(value)}`);
      }
    });
    if (active.length) result.push(active);
    return result;
  };
  const hasData = allValues.length > 0;
  const labelStep = Math.max(1, Math.ceil(labels.length / 8));
  return (
    <article className="aggregate-chart">
      <header>
        <div><span className="eyebrow">{eyebrow}</span><h3>{title}</h3></div>
        <span className="chart-unit">{unit}</span>
      </header>
      {hasData ? (
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={title}>
          {[0, 1, 2, 3].map((index) => (
            <line key={index} x1={padX} x2={width - padX} y1={padY + index * (height - 2 * padY) / 3} y2={padY + index * (height - 2 * padY) / 3} className="grid-line" />
          ))}
          {series.map((entry) => segments(entry.values).map((segment, index) => (
            <polyline key={`${entry.name}-${index}`} points={segment.join(" ")} className={`line ${entry.tone ?? "temp"}`} />
          )))}
          {series.map((entry) => entry.values.map((value, index) => (value === null || value === undefined ? null : (
            <circle key={`${entry.name}-p-${index}`} cx={x(index)} cy={y(value)} r="3" className={`point ${entry.tone ?? "temp"}-point`}>
              <title>{`${labels[index]} · ${entry.name} ${Number(value).toFixed(2)}${unit}`}</title>
            </circle>
          ))))}
          {labels.map((label, index) => (index % labelStep === 0 ? (
            <text key={`${label}-${index}`} x={x(index)} y={height - 3} textAnchor="middle" className="chart-label">{label}</text>
          ) : null))}
        </svg>
      ) : (
        <div className="empty-chart">{emptyLabel}</div>
      )}
      <footer>
        {series.map((entry) => <span key={entry.name}><i className={`${entry.tone ?? "medium"}-dot`} />{entry.name}</span>)}
      </footer>
    </article>
  );
}
