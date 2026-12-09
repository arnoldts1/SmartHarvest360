import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeFacilityPortfolio,
  analyzeReadingsWindow,
  buildDeterministicRecommendations,
  resolveCropThresholds,
  resolveTimeRange
} from "../supabase/functions/smartharvest-ai/analyzer.js";

const NOW = new Date("2026-12-07T12:00:00.000Z");

test("resolveTimeRange supports presets (1h, 24h, 7d, 30d), natural language, and custom Kigali dates", () => {
  const r1h = resolveTimeRange({ preset: "1h" }, "", NOW);
  assert.equal(r1h.key, "1h");
  assert.equal(Date.parse(r1h.to) - Date.parse(r1h.from), 3600000);
  assert.equal(r1h.useAverages, false);

  const r24 = resolveTimeRange({ preset: "24h" }, "", NOW);
  assert.equal(r24.key, "24h");
  assert.equal(Date.parse(r24.to) - Date.parse(r24.from), 24 * 3600000);

  const r7dInferred = resolveTimeRange({}, "Analyse my last 7 days of readings", NOW);
  assert.equal(r7dInferred.key, "7d");

  const rRwInferred = resolveTimeRange({}, "Sesengura ibipimo by'iminsi 30 ishize", NOW);
  assert.equal(rRwInferred.key, "30d");

  const custom = resolveTimeRange({ preset: "custom", from: "2026-12-01", to: "2026-12-05" }, "", NOW);
  assert.equal(custom.key, "custom");
  // Africa/Kigali is UTC+2, so 2026-12-01 00:00 Kigali is 2026-11-30T22:00:00.000Z
  assert.equal(custom.from, "2026-11-30T22:00:00.000Z");
  assert.equal(custom.to, "2026-12-05T22:00:00.000Z");

  const invalid = resolveTimeRange({ preset: "custom", from: "2026-12-06", to: "2026-12-01" }, "", NOW);
  assert.ok(invalid.error);
});

test("analyzeReadingsWindow distinguishes measurements, stats, sudden changes, gaps, and sensor failures", () => {
  const timeRange = resolveTimeRange({ preset: "24h" }, "", NOW);
  const readings = [
    {
      id: "r1",
      device_id: "esp-1",
      air_temperature_c: 22.0,
      relative_humidity_percent: 58.0,
      grain_temperature_c: null,
      grain_moisture_percent: null,
      sensor_status: "OK",
      device_status: "ONLINE",
      measured_at: "2026-12-07T06:00:00.000Z"
    },
    {
      id: "r2",
      device_id: "esp-1",
      air_temperature_c: 23.0,
      relative_humidity_percent: 60.0,
      grain_temperature_c: null,
      grain_moisture_percent: null,
      sensor_status: "OK",
      device_status: "ONLINE",
      measured_at: "2026-12-07T06:30:00.000Z"
    },
    {
      id: "r3",
      device_id: "esp-1",
      air_temperature_c: 29.5,
      relative_humidity_percent: 74.0,
      grain_temperature_c: null,
      grain_moisture_percent: null,
      sensor_status: "OK",
      device_status: "ONLINE",
      measured_at: "2026-12-07T07:00:00.000Z"
    },
    {
      id: "r4",
      device_id: "esp-1",
      air_temperature_c: null,
      relative_humidity_percent: null,
      grain_temperature_c: null,
      grain_moisture_percent: null,
      sensor_status: "ERROR",
      device_status: "ONLINE",
      measured_at: "2026-12-07T11:30:00.000Z"
    }
  ];

  const averages = [
    {
      device_id: "esp-1",
      period_type: "HOURLY",
      period_start: "2026-12-07T06:00:00.000Z",
      avg_air_temperature_c: 22.5,
      min_air_temperature_c: 22.0,
      max_air_temperature_c: 23.0,
      air_temperature_sum: 45.0,
      air_temperature_count: 2,
      avg_relative_humidity_percent: 59.0,
      min_relative_humidity_percent: 58.0,
      max_relative_humidity_percent: 60.0,
      relative_humidity_sum: 118.0,
      relative_humidity_count: 2
    },
    {
      device_id: "esp-1",
      period_type: "HOURLY",
      period_start: "2026-12-07T07:00:00.000Z",
      avg_air_temperature_c: 29.5,
      min_air_temperature_c: 29.5,
      max_air_temperature_c: 29.5,
      air_temperature_sum: 29.5,
      air_temperature_count: 1,
      avg_relative_humidity_percent: 74.0,
      min_relative_humidity_percent: 74.0,
      max_relative_humidity_percent: 74.0,
      relative_humidity_sum: 74.0,
      relative_humidity_count: 1
    }
  ];

  const result = analyzeReadingsWindow({ readings, averages, thresholds: [], cropType: "Maize", timeRange, now: NOW });
  assert.equal(result.rawCount, 4);
  assert.equal(result.anomalies.suddenChangesCount, 1);
  assert.equal(result.anomalies.sensorErrorReadings, 1);
  assert.equal(result.anomalies.unfavourablePeriodCount, 1);
  assert.equal(result.dataQuality.hasGrainMoisture, false);
  assert.equal(result.dataQuality.longestGapMinutes, 270);
  assert.ok(result.dataQuality.missingBuckets > 0);
  assert.ok(result.thresholds.referenceSources.some((s) => s.includes("FAO")));
});

test("resolveCropThresholds never leaks the word critical and respects facility configuration", () => {
  const resolved = resolveCropThresholds(
    [
      {
        metric: "relative_humidity_percent",
        crop_type: "Maize",
        warning_min: 35,
        warning_max: 62,
        critical_min: 20,
        critical_max: 72
      }
    ],
    "Maize"
  );
  assert.equal(resolved.hasFacilityConfig, true);
  assert.equal(resolved.metrics.relative_humidity_percent.warning_max, 62);
  assert.equal(resolved.metrics.relative_humidity_percent.severe_max, 72);
  assert.equal(JSON.stringify(resolved).toLowerCase().includes("critical"), false);
});

test("analyzeFacilityPortfolio ranks attention batches, temp swings, and incomplete monitoring across facilities", () => {
  const timeRange = resolveTimeRange({ preset: "7d" }, "", NOW);
  const portfolio = analyzeFacilityPortfolio({
    facilities: [
      { id: "fac-1", name: "Kigali Store", location: "Gasabo" },
      { id: "fac-2", name: "Musanze Coop", location: "Musanze" }
    ],
    batches: [
      {
        id: "batch-1",
        facility_id: "fac-1",
        batch_name: "Maize Lot A",
        crop_type: "Maize",
        quantity_kg: 500,
        storage_start_date: "2026-08-01",
        batch_status: "ACTIVE"
      },
      {
        id: "batch-2",
        facility_id: "fac-2",
        batch_name: "Maize Lot B",
        crop_type: "Maize",
        quantity_kg: 300,
        storage_start_date: "2026-11-25",
        batch_status: "ACTIVE"
      }
    ],
    devices: [
      {
        id: "d1",
        device_id: "esp-1",
        facility_id: "fac-1",
        batch_id: "batch-1",
        device_name: "Sensor A",
        device_status: "ONLINE",
        is_active: true,
        last_seen_at: "2026-12-07T11:50:00.000Z"
      }
    ],
    readings: [
      {
        id: "r1",
        device_id: "esp-1",
        facility_id: "fac-1",
        batch_id: "batch-1",
        air_temperature_c: 21.0,
        relative_humidity_percent: 60.0,
        sensor_status: "OK",
        measured_at: "2026-12-06T12:00:00.000Z"
      },
      {
        id: "r2",
        device_id: "esp-1",
        facility_id: "fac-1",
        batch_id: "batch-1",
        air_temperature_c: 31.5,
        relative_humidity_percent: 78.0,
        sensor_status: "OK",
        measured_at: "2026-12-07T11:50:00.000Z"
      }
    ],
    averages: [],
    thresholds: [],
    inspections: [],
    notifications: [{ id: "n1", facility_id: "fac-1", severity: "critical", title: "Critical RH", created_at: NOW.toISOString() }],
    timeRange,
    now: NOW
  });

  assert.equal(portfolio.inventory.totalStockKg, 800);
  assert.equal(portfolio.inventory.activeStockKg, 800);
  assert.equal(portfolio.rankings.topAttentionBatches[0].batchId, "batch-1");
  assert.equal(portfolio.rankings.greatestTemperatureChangeBatches[0].batchId, "batch-1");
  assert.equal(portfolio.rankings.greatestTemperatureChangeBatches[0].tempRangeDeltaC, 10.5);
  assert.equal(portfolio.rankings.incompleteMonitoringBatches.length, 2);
  assert.equal(JSON.stringify(portfolio.recentAlerts).toLowerCase().includes("critical"), false);

  const recs = buildDeterministicRecommendations({ portfolio });
  assert.ok(recs.length >= 2);
  assert.ok(recs.every((r) => r.supporting_data && r.detected_summary && r.why_it_matters && r.suggested_actions.length > 0));
});
