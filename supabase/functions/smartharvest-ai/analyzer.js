import {
  STALE_READING_MINUTES,
  TIME_RANGE_PRESETS,
  TIME_ZONE,
  URGENCY_LEVELS,
  VALIDATED_REFERENCE_THRESHOLDS
} from "./constants.js";

const toNumber = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const round1 = (value) => (value === null || value === undefined ? null : Math.round(Number(value) * 10) / 10);
const round2 = (value) => (value === null || value === undefined ? null : Math.round(Number(value) * 100) / 100);

export function formatKigaliDateTime(isoOrDate) {
  if (!isoOrDate) return null;
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  });
}

export function dateKeyInKigali(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function kigaliDateBoundaryToIso(dateKey, endOfDay = false) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey ?? "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Africa/Kigali is permanently UTC+2 (no DST).
  const baseUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0) - 2 * 60 * 60 * 1000;
  const targetMs = endOfDay ? baseUtcMs + 24 * 60 * 60 * 1000 : baseUtcMs;
  const result = new Date(targetMs);
  return Number.isNaN(result.getTime()) ? null : result.toISOString();
}

export function inferPresetFromPrompt(message = "") {
  const text = String(message).toLowerCase();
  if (/\b(last|past)\s*(1\s*h|one\s*hour|hour)\b|isaha\s*(1|imwe)/i.test(text)) return "1h";
  if (/\b(last|past)\s*(24\s*h|24\s*hours|day|today)\b|amasaha\s*24|uyu\s*munsi/i.test(text)) return "24h";
  if (/\b(last|past)\s*(30\s*d|30\s*days|month)\b|iminsi\s*30|ukwezi/i.test(text)) return "30d";
  if (/\b(last|past)\s*(7\s*d|7\s*days|seven\s*days|week)\b|iminsi\s*7|icyumweru/i.test(text)) return "7d";
  return null;
}

export function resolveTimeRange(input = {}, message = "", now = new Date()) {
  const nowMs = now.getTime();
  const requestedPreset = input?.preset && TIME_RANGE_PRESETS[input.preset] ? input.preset : null;
  const inferredPreset = inferPresetFromPrompt(message);
  const preset = requestedPreset ?? inferredPreset ?? "7d";

  if (preset === "custom" && (input?.from || input?.to)) {
    const rawFrom = String(input.from ?? "").trim();
    const rawTo = String(input.to ?? "").trim();
    const fromIso = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom)
      ? kigaliDateBoundaryToIso(rawFrom, false)
      : rawFrom ? new Date(rawFrom).toISOString() : new Date(nowMs - 7 * 86400000).toISOString();
    const toIso = /^\d{4}-\d{2}-\d{2}$/.test(rawTo)
      ? kigaliDateBoundaryToIso(rawTo, true)
      : rawTo ? new Date(rawTo).toISOString() : now.toISOString();

    if (!fromIso || !toIso || Number.isNaN(Date.parse(fromIso)) || Number.isNaN(Date.parse(toIso))) {
      return { error: "Invalid custom date range supplied." };
    }
    const startMs = Date.parse(fromIso);
    const endMs = Date.parse(toIso);
    if (endMs <= startMs) {
      return { error: "The end date must be after the start date." };
    }
    if (endMs - startMs > 366 * 86400000) {
      return { error: "Custom date range cannot exceed 366 days." };
    }
    return {
      key: "custom",
      label: `Custom (${rawFrom || fromIso.slice(0, 10)} to ${rawTo || toIso.slice(0, 10)})`,
      from: fromIso,
      to: toIso,
      durationMs: endMs - startMs,
      useAverages: endMs - startMs > 6 * 3600000,
      granularity: endMs - startMs > 10 * 86400000 ? "DAILY" : "HOURLY"
    };
  }

  const presetDef = TIME_RANGE_PRESETS[preset === "custom" ? "7d" : preset];
  const fromIso = new Date(nowMs - presetDef.durationMs).toISOString();
  const toIso = now.toISOString();
  return {
    key: presetDef.key,
    label: presetDef.label,
    from: fromIso,
    to: toIso,
    durationMs: presetDef.durationMs,
    useAverages: !presetDef.useRawOnly,
    granularity: presetDef.key === "30d" ? "DAILY" : "HOURLY"
  };
}

export function resolveCropThresholds(thresholds = [], cropType = "Maize") {
  const normalizedCrop = String(cropType || "Maize").trim();
  const ref = VALIDATED_REFERENCE_THRESHOLDS[normalizedCrop] ?? VALIDATED_REFERENCE_THRESHOLDS.Other;
  const metrics = ["air_temperature_c", "relative_humidity_percent", "grain_temperature_c", "grain_moisture_percent"];
  const resolved = {};
  let hasFacilityConfig = false;

  for (const metric of metrics) {
    const candidates = (thresholds ?? []).filter((row) => row.metric === metric);
    const exact = candidates.find((row) => String(row.crop_type ?? "").toLowerCase() === normalizedCrop.toLowerCase());
    const fallback = candidates.find((row) => !row.crop_type);
    const customRow = exact ?? fallback ?? null;
    if (customRow) {
      hasFacilityConfig = true;
      resolved[metric] = {
        warning_min: toNumber(customRow.warning_min),
        warning_max: toNumber(customRow.warning_max),
        severe_min: toNumber(customRow.critical_min),
        severe_max: toNumber(customRow.critical_max),
        source: "Facility configured monitoring threshold"
      };
    } else {
      const def = ref[metric] ?? {};
      resolved[metric] = {
        warning_min: def.warning_min ?? null,
        warning_max: def.warning_max ?? null,
        severe_min: def.severe_min ?? null,
        severe_max: def.severe_max ?? null,
        source: ref.sources[0]
      };
    }
  }

  return {
    cropType: normalizedCrop,
    hasFacilityConfig,
    referenceSources: ref.sources,
    metrics: resolved
  };
}

export function evaluateMetricBand(value, limits) {
  const num = toNumber(value);
  if (num === null || !limits) return "unknown";
  if (
    (limits.severe_max !== null && limits.severe_max !== undefined && num > limits.severe_max) ||
    (limits.severe_min !== null && limits.severe_min !== undefined && num < limits.severe_min)
  ) {
    return "urgent_inspection";
  }
  if (
    (limits.warning_max !== null && limits.warning_max !== undefined && num > limits.warning_max) ||
    (limits.warning_min !== null && limits.warning_min !== undefined && num < limits.warning_min)
  ) {
    return "attention";
  }
  return "within_reference";
}

function summarizeSeries(values) {
  const valid = values.map(toNumber).filter((v) => v !== null);
  if (!valid.length) {
    return { count: 0, mean: null, min: null, max: null, rangeDelta: null, trend: "insufficient_data", firstHalfMean: null, secondHalfMean: null };
  }
  const sum = valid.reduce((acc, v) => acc + v, 0);
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const mid = Math.floor(valid.length / 2);
  let trend = "insufficient_data";
  let firstHalfMean = null;
  let secondHalfMean = null;
  if (valid.length >= 4 && mid >= 2) {
    const first = valid.slice(0, mid);
    const second = valid.slice(mid);
    firstHalfMean = first.reduce((a, b) => a + b, 0) / first.length;
    secondHalfMean = second.reduce((a, b) => a + b, 0) / second.length;
    const diff = secondHalfMean - firstHalfMean;
    if (Math.abs(diff) < 0.5) trend = "stable";
    else trend = diff > 0 ? "rising" : "falling";
  }
  return {
    count: valid.length,
    mean: round2(sum / valid.length),
    min: round2(min),
    max: round2(max),
    rangeDelta: round2(max - min),
    trend,
    firstHalfMean: round2(firstHalfMean),
    secondHalfMean: round2(secondHalfMean)
  };
}

function summarizeAggregateRows(averages = [], metricAvgKey, metricMinKey, metricMaxKey, sumKey, countKey) {
  const sorted = [...averages].sort((a, b) => Date.parse(a.period_start) - Date.parse(b.period_start));
  let totalSum = 0;
  let totalCount = 0;
  const mins = [];
  const maxs = [];
  const periodAvgs = [];

  for (const row of sorted) {
    const count = toNumber(row[countKey]);
    const sum = toNumber(row[sumKey]);
    const avg = toNumber(row[metricAvgKey]);
    const min = toNumber(row[metricMinKey]);
    const max = toNumber(row[metricMaxKey]);
    if (count && count > 0 && sum !== null) {
      totalSum += sum;
      totalCount += count;
    }
    if (avg !== null) periodAvgs.push(avg);
    if (min !== null) mins.push(min);
    if (max !== null) maxs.push(max);
  }

  const series = summarizeSeries(periodAvgs);
  return {
    bucketCount: periodAvgs.length,
    sampleCount: totalCount || periodAvgs.length,
    mean: totalCount > 0 ? round2(totalSum / totalCount) : series.mean,
    min: mins.length ? round2(Math.min(...mins)) : series.min,
    max: maxs.length ? round2(Math.max(...maxs)) : series.max,
    rangeDelta: mins.length && maxs.length ? round2(Math.max(...maxs) - Math.min(...mins)) : series.rangeDelta,
    trend: series.trend,
    firstHalfMean: series.firstHalfMean,
    secondHalfMean: series.secondHalfMean
  };
}

export function analyzeReadingsWindow({
  readings = [],
  averages = [],
  thresholds = [],
  cropType = "Maize",
  timeRange,
  now = new Date()
}) {
  const sortedRaw = [...readings]
    .filter((r) => r && r.measured_at)
    .sort((a, b) => Date.parse(a.measured_at) - Date.parse(b.measured_at));
  const sortedAvg = [...averages]
    .filter((a) => a && a.period_start)
    .sort((a, b) => Date.parse(a.period_start) - Date.parse(b.period_start));

  const latestRaw = sortedRaw.length ? sortedRaw[sortedRaw.length - 1] : null;
  const latestAgeMinutes = latestRaw
    ? Math.max(0, Math.round((now.getTime() - Date.parse(latestRaw.measured_at)) / 60000))
    : null;

  const thresholdInfo = resolveCropThresholds(thresholds, cropType);

  // Use raw series when available in window, and aggregate stats when averages exist.
  const rawTempStats = summarizeSeries(sortedRaw.map((r) => r.air_temperature_c));
  const rawRhStats = summarizeSeries(sortedRaw.map((r) => r.relative_humidity_percent));
  const rawGrainTempStats = summarizeSeries(sortedRaw.map((r) => r.grain_temperature_c));
  const rawGrainMoistureStats = summarizeSeries(sortedRaw.map((r) => r.grain_moisture_percent));

  const avgTempStats = summarizeAggregateRows(
    sortedAvg,
    "avg_air_temperature_c",
    "min_air_temperature_c",
    "max_air_temperature_c",
    "air_temperature_sum",
    "air_temperature_count"
  );
  const avgRhStats = summarizeAggregateRows(
    sortedAvg,
    "avg_relative_humidity_percent",
    "min_relative_humidity_percent",
    "max_relative_humidity_percent",
    "relative_humidity_sum",
    "relative_humidity_count"
  );
  const avgGrainTempStats = summarizeAggregateRows(
    sortedAvg,
    "avg_grain_temperature_c",
    "min_grain_temperature_c",
    "max_grain_temperature_c",
    "grain_temperature_sum",
    "grain_temperature_count"
  );
  const avgGrainMoistureStats = summarizeAggregateRows(
    sortedAvg,
    "avg_grain_moisture_percent",
    "min_grain_moisture_percent",
    "max_grain_moisture_percent",
    "grain_moisture_sum",
    "grain_moisture_count"
  );

  // Prefer aggregate stats for longer windows when populated, otherwise raw window stats.
  const pickStats = (avgStat, rawStat) => (sortedAvg.length > 0 && avgStat.bucketCount > 0 ? avgStat : rawStat);
  const airTemperatureStats = pickStats(avgTempStats, rawTempStats);
  const relativeHumidityStats = pickStats(avgRhStats, rawRhStats);
  const grainTemperatureStats = pickStats(avgGrainTempStats, rawGrainTempStats);
  const grainMoistureStats = pickStats(avgGrainMoistureStats, rawGrainMoistureStats);

  // Detect sudden changes in raw readings (<= 60 min consecutive points) or consecutive hourly buckets.
  const suddenChanges = [];
  for (let i = 1; i < sortedRaw.length; i += 1) {
    const prev = sortedRaw[i - 1];
    const curr = sortedRaw[i];
    const gapMin = (Date.parse(curr.measured_at) - Date.parse(prev.measured_at)) / 60000;
    if (gapMin <= 65) {
      const dTemp = toNumber(curr.air_temperature_c) !== null && toNumber(prev.air_temperature_c) !== null
        ? Math.abs(Number(curr.air_temperature_c) - Number(prev.air_temperature_c))
        : 0;
      const dRh = toNumber(curr.relative_humidity_percent) !== null && toNumber(prev.relative_humidity_percent) !== null
        ? Math.abs(Number(curr.relative_humidity_percent) - Number(prev.relative_humidity_percent))
        : 0;
      if (dTemp >= 3.0 || dRh >= 10.0) {
        suddenChanges.push({
          atKigali: formatKigaliDateTime(curr.measured_at),
          deviceId: curr.device_id,
          tempDeltaC: round1(dTemp),
          humidityDeltaPct: round1(dRh)
        });
      }
    }
  }
  if (!suddenChanges.length && sortedAvg.length > 1) {
    for (let i = 1; i < sortedAvg.length; i += 1) {
      const prev = sortedAvg[i - 1];
      const curr = sortedAvg[i];
      const dTemp = toNumber(curr.avg_air_temperature_c) !== null && toNumber(prev.avg_air_temperature_c) !== null
        ? Math.abs(Number(curr.avg_air_temperature_c) - Number(prev.avg_air_temperature_c))
        : 0;
      const dRh = toNumber(curr.avg_relative_humidity_percent) !== null && toNumber(prev.avg_relative_humidity_percent) !== null
        ? Math.abs(Number(curr.avg_relative_humidity_percent) - Number(prev.avg_relative_humidity_percent))
        : 0;
      if (dTemp >= 3.0 || dRh >= 10.0) {
        suddenChanges.push({
          atKigali: formatKigaliDateTime(curr.period_start),
          deviceId: curr.device_id,
          tempDeltaC: round1(dTemp),
          humidityDeltaPct: round1(dRh)
        });
      }
    }
  }

  // Prolonged unfavourable periods & sensor errors.
  let unfavourableBuckets = 0;
  let severeBuckets = 0;
  const sourcePeriods = sortedAvg.length ? sortedAvg : sortedRaw;
  for (const item of sourcePeriods) {
    const temp = item.avg_air_temperature_c ?? item.air_temperature_c;
    const rh = item.avg_relative_humidity_percent ?? item.relative_humidity_percent;
    const gm = item.avg_grain_moisture_percent ?? item.grain_moisture_percent;
    const bands = [
      evaluateMetricBand(temp, thresholdInfo.metrics.air_temperature_c),
      evaluateMetricBand(rh, thresholdInfo.metrics.relative_humidity_percent),
      evaluateMetricBand(gm, thresholdInfo.metrics.grain_moisture_percent)
    ];
    if (bands.includes("urgent_inspection")) {
      severeBuckets += 1;
      unfavourableBuckets += 1;
    } else if (bands.includes("attention")) {
      unfavourableBuckets += 1;
    }
  }

  const sensorErrorReadings = sortedRaw.filter(
    (r) =>
      (r.sensor_status && String(r.sensor_status).toUpperCase() !== "OK") ||
      (r.air_temperature_c === null && r.relative_humidity_percent === null)
  ).length;

  // Missing reading gaps (across raw timestamps, or missing daily/hourly buckets).
  let longestGapMinutes = null;
  for (let i = 1; i < sortedRaw.length; i += 1) {
    const gap = Math.round((Date.parse(sortedRaw[i].measured_at) - Date.parse(sortedRaw[i - 1].measured_at)) / 60000);
    if (longestGapMinutes === null || gap > longestGapMinutes) longestGapMinutes = gap;
  }

  let expectedBuckets = null;
  let observedBuckets = null;
  if (timeRange?.durationMs && timeRange.useAverages) {
    const stepMs = timeRange.granularity === "DAILY" ? 86400000 : 3600000;
    expectedBuckets = Math.max(1, Math.round(timeRange.durationMs / stepMs));
    const distinctKeys = new Set(sortedAvg.map((a) => String(a.period_start)));
    observedBuckets = distinctKeys.size;
  }

  // Overall environmental direction assessment (comparing against safe storage ceilings).
  let environmentDirection = "insufficient_data";
  const rhBandNow = evaluateMetricBand(latestRaw?.relative_humidity_percent ?? relativeHumidityStats.mean, thresholdInfo.metrics.relative_humidity_percent);
  const tempBandNow = evaluateMetricBand(latestRaw?.air_temperature_c ?? airTemperatureStats.mean, thresholdInfo.metrics.air_temperature_c);
  if (relativeHumidityStats.trend !== "insufficient_data" || airTemperatureStats.trend !== "insufficient_data") {
    const rhRising = relativeHumidityStats.trend === "rising";
    const tempRising = airTemperatureStats.trend === "rising";
    const rhFalling = relativeHumidityStats.trend === "falling";
    const tempFalling = airTemperatureStats.trend === "falling";
    if ((rhRising && (relativeHumidityStats.secondHalfMean ?? 0) >= 60) || (tempRising && (airTemperatureStats.secondHalfMean ?? 0) >= 25)) {
      environmentDirection = "becoming_less_favourable";
    } else if ((rhFalling || tempFalling) && !rhRising && !tempRising) {
      environmentDirection = "becoming_more_favourable";
    } else {
      environmentDirection = "stable";
    }
  }

  const latestCondition = (() => {
    const bands = [
      evaluateMetricBand(latestRaw?.air_temperature_c, thresholdInfo.metrics.air_temperature_c),
      evaluateMetricBand(latestRaw?.relative_humidity_percent, thresholdInfo.metrics.relative_humidity_percent),
      evaluateMetricBand(latestRaw?.grain_temperature_c, thresholdInfo.metrics.grain_temperature_c),
      evaluateMetricBand(latestRaw?.grain_moisture_percent, thresholdInfo.metrics.grain_moisture_percent)
    ];
    if (bands.includes("urgent_inspection")) return URGENCY_LEVELS.URGENT_INSPECTION;
    if (bands.includes("attention")) return URGENCY_LEVELS.ATTENTION_REQUIRED;
    if (bands.every((b) => b === "unknown")) return "unavailable";
    return URGENCY_LEVELS.INFORMATIONAL;
  })();

  return {
    window: timeRange,
    rawCount: sortedRaw.length,
    aggregateCount: sortedAvg.length,
    aggregateGranularity: sortedAvg[0]?.period_type ?? timeRange?.granularity ?? null,
    latestMeasurement: latestRaw
      ? {
          measuredAtUtc: latestRaw.measured_at,
          measuredAtKigali: formatKigaliDateTime(latestRaw.measured_at),
          ageMinutes: latestAgeMinutes,
          isStale: latestAgeMinutes !== null && latestAgeMinutes > STALE_READING_MINUTES,
          deviceId: latestRaw.device_id,
          airTemperatureC: round1(latestRaw.air_temperature_c),
          relativeHumidityPercent: round1(latestRaw.relative_humidity_percent),
          grainTemperatureC: round1(latestRaw.grain_temperature_c),
          grainMoisturePercent: round1(latestRaw.grain_moisture_percent),
          sensorStatus: latestRaw.sensor_status ?? null,
          deviceStatus: latestRaw.device_status ?? null,
          wifiRssiDbm: toNumber(latestRaw.wifi_rssi_dbm),
          conditionUrgency: latestCondition
        }
      : null,
    calculatedStats: {
      airTemperatureC: airTemperatureStats,
      relativeHumidityPercent: relativeHumidityStats,
      grainTemperatureC: grainTemperatureStats,
      grainMoisturePercent: grainMoistureStats,
      environmentDirection
    },
    anomalies: {
      suddenChangesCount: suddenChanges.length,
      suddenChangesSample: suddenChanges.slice(-5),
      unfavourablePeriodCount: unfavourableBuckets,
      severePeriodCount: severeBuckets,
      sensorErrorReadings,
      prolongedUnfavourable: unfavourableBuckets >= 3 || severeBuckets >= 1
    },
    dataQuality: {
      hasReadings: sortedRaw.length > 0 || sortedAvg.length > 0,
      hasGrainTemperature: grainTemperatureStats.count > 0 || toNumber(latestRaw?.grain_temperature_c) !== null,
      hasGrainMoisture: grainMoistureStats.count > 0 || toNumber(latestRaw?.grain_moisture_percent) !== null,
      expectedBuckets,
      observedBuckets,
      missingBuckets: expectedBuckets !== null && observedBuckets !== null ? Math.max(0, expectedBuckets - observedBuckets) : null,
      longestGapMinutes,
      latestRhBand: rhBandNow,
      latestTempBand: tempBandNow
    },
    thresholds: thresholdInfo
  };
}

export function computeStorageDurationDays(batch, now = new Date()) {
  const startStr = batch?.storage_start_date || batch?.harvest_date || null;
  const fallbackCreated = batch?.created_at || null;
  let basis = null;
  let refDateStr = null;

  if (startStr) {
    basis = batch.storage_start_date ? "storage_start_date" : "harvest_date";
    refDateStr = String(startStr).slice(0, 10);
  } else if (fallbackCreated) {
    basis = "created_at";
    refDateStr = String(fallbackCreated).slice(0, 10);
  } else {
    return { days: null, basis: null };
  }

  const todayKey = dateKeyInKigali(now);
  const startMs = Date.parse(`${refDateStr}T00:00:00Z`);
  const todayMs = Date.parse(`${todayKey}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(todayMs)) return { days: null, basis: null };
  return {
    days: Math.max(0, Math.round((todayMs - startMs) / 86400000)),
    basis,
    referenceDate: refDateStr
  };
}

export function analyzeFacilityPortfolio({
  facilities = [],
  batches = [],
  devices = [],
  readings = [],
  averages = [],
  thresholds = [],
  inspections = [],
  notifications = [],
  timeRange,
  now = new Date()
}) {
  const activeStatuses = new Set(["ACTIVE", "PLANNED", ""]);
  const stockByCrop = {};
  let totalStockKg = 0;
  let activeStockKg = 0;

  const batchSummaries = batches.map((batch) => {
    const qty = toNumber(batch.quantity_kg);
    const crop = batch.crop_type || "Maize";
    const status = String(batch.batch_status ?? "ACTIVE").toUpperCase();
    const isActive = activeStatuses.has(status);
    if (qty !== null) {
      totalStockKg += qty;
      if (isActive) activeStockKg += qty;
      stockByCrop[crop] = stockByCrop[crop] ?? { totalKg: 0, activeKg: 0, batchCount: 0, activeBatchCount: 0 };
      stockByCrop[crop].totalKg = round2(stockByCrop[crop].totalKg + qty);
      stockByCrop[crop].batchCount += 1;
      if (isActive) {
        stockByCrop[crop].activeKg = round2(stockByCrop[crop].activeKg + qty);
        stockByCrop[crop].activeBatchCount += 1;
      }
    }

    const assignedDevices = devices.filter((d) => d.batch_id === batch.id);
    const assignedDeviceIds = new Set(assignedDevices.map((d) => d.device_id));
    const batchReadings = readings.filter(
      (r) => r.batch_id === batch.id || (r.batch_id === null && assignedDeviceIds.has(r.device_id))
    );
    const batchAverages = averages.filter(
      (a) => a.batch_id === batch.id || (a.batch_id === null && assignedDeviceIds.has(a.device_id))
    );
    const facilityThresholds = thresholds.filter((t) => t.facility_id === batch.facility_id);
    const sensorAnalysis = analyzeReadingsWindow({
      readings: batchReadings,
      averages: batchAverages,
      thresholds: facilityThresholds,
      cropType: crop,
      timeRange,
      now
    });

    const batchInspections = inspections
      .filter((i) => i.batch_id === batch.id)
      .sort((a, b) => Date.parse(b.inspected_at) - Date.parse(a.inspected_at));
    const latestInspection = batchInspections[0] ?? null;
    const latestInspectionMoisture = toNumber(latestInspection?.grain_moisture_percent);
    const hasAnyGrainMoisture = sensorAnalysis.dataQuality.hasGrainMoisture || latestInspectionMoisture !== null;

    const duration = computeStorageDurationDays(batch, now);
    const offlineDevices = assignedDevices.filter((d) => String(d.device_status ?? "").toUpperCase() !== "ONLINE" || !d.is_active);
    const incompleteMonitoringReasons = [];
    if (!assignedDevices.length) incompleteMonitoringReasons.push("No sensor device assigned to this batch");
    if (offlineDevices.length > 0) incompleteMonitoringReasons.push(`${offlineDevices.length} assigned device(s) offline or inactive`);
    if (!sensorAnalysis.dataQuality.hasReadings) incompleteMonitoringReasons.push("No sensor readings recorded in the selected time window");
    if (sensorAnalysis.latestMeasurement?.isStale) incompleteMonitoringReasons.push(`Latest reading is stale (${sensorAnalysis.latestMeasurement.ageMinutes} minutes old)`);
    if (!hasAnyGrainMoisture) incompleteMonitoringReasons.push("Direct grain moisture measurement unavailable (ambient relative humidity does not replace a grain moisture meter)");

    let attentionScore = 0;
    if (sensorAnalysis.latestMeasurement?.conditionUrgency === URGENCY_LEVELS.URGENT_INSPECTION) attentionScore += 50;
    else if (sensorAnalysis.latestMeasurement?.conditionUrgency === URGENCY_LEVELS.ATTENTION_REQUIRED) attentionScore += 25;
    if (sensorAnalysis.anomalies.prolongedUnfavourable) attentionScore += 25;
    if (sensorAnalysis.anomalies.suddenChangesCount > 0) attentionScore += 15;
    if (sensorAnalysis.calculatedStats.environmentDirection === "becoming_less_favourable") attentionScore += 15;
    if (duration.days !== null && duration.days >= 90) attentionScore += 15;
    if (isActive && incompleteMonitoringReasons.length > 0) attentionScore += 10;
    if (latestInspectionMoisture !== null && latestInspectionMoisture > 13.5) attentionScore += 25;

    let urgency = URGENCY_LEVELS.INFORMATIONAL;
    if (
      sensorAnalysis.latestMeasurement?.conditionUrgency === URGENCY_LEVELS.URGENT_INSPECTION ||
      sensorAnalysis.anomalies.severePeriodCount > 0 ||
      (latestInspectionMoisture !== null && latestInspectionMoisture > 15.0)
    ) {
      urgency = URGENCY_LEVELS.URGENT_INSPECTION;
    } else if (attentionScore >= 25) {
      urgency = URGENCY_LEVELS.ATTENTION_REQUIRED;
    }

    const facility = facilities.find((f) => f.id === batch.facility_id) ?? null;

    return {
      batchId: batch.id,
      batchName: batch.batch_name,
      batchCode: batch.batch_code ?? null,
      facilityId: batch.facility_id,
      facilityName: facility?.name ?? null,
      facilityLocation: facility?.location ?? null,
      cropType: crop,
      cropVariety: batch.crop_variety ?? null,
      quantityKg: qty,
      batchStatus: status,
      isActive,
      storageStartDate: batch.storage_start_date ?? null,
      harvestDate: batch.harvest_date ?? null,
      askingPriceRwf: toNumber(batch.asking_price_rwf),
      storageDurationDays: duration.days,
      storageDurationBasis: duration.basis,
      notes: batch.notes ?? null,
      assignedDevices: assignedDevices.map((d) => ({
        deviceId: d.device_id,
        deviceName: d.device_name,
        status: d.device_status ?? "UNKNOWN",
        isActive: Boolean(d.is_active),
        lastSeenAtKigali: formatKigaliDateTime(d.last_seen_at)
      })),
      latestInspection: latestInspection
        ? {
            inspectedAtKigali: formatKigaliDateTime(latestInspection.inspected_at),
            inspectorName: latestInspection.inspector_name ?? null,
            grainTemperatureC: toNumber(latestInspection.grain_temperature_c),
            grainMoisturePercent: latestInspectionMoisture,
            note: latestInspection.note ?? null
          }
        : null,
      sensorAnalysis,
      incompleteMonitoring: incompleteMonitoringReasons.length > 0,
      incompleteMonitoringReasons,
      attentionScore,
      urgency
    };
  });

  const rankedForAttention = [...batchSummaries].sort((a, b) => b.attentionScore - a.attentionScore);
  const rankedByTempSwing = [...batchSummaries].sort(
    (a, b) =>
      (b.sensorAnalysis.calculatedStats.airTemperatureC.rangeDelta ?? -1) -
      (a.sensorAnalysis.calculatedStats.airTemperatureC.rangeDelta ?? -1)
  );

  // Facility-level sensor summary across all readings/averages (covers unassigned devices too).
  const facilitySummaries = facilities.map((facility) => {
    const fDevices = devices.filter((d) => d.facility_id === facility.id);
    const fBatches = batchSummaries.filter((b) => b.facilityId === facility.id);
    const fReadings = readings.filter((r) => r.facility_id === facility.id);
    const fAverages = averages.filter((a) => a.facility_id === facility.id);
    const fThresholds = thresholds.filter((t) => t.facility_id === facility.id);
    const fSensor = analyzeReadingsWindow({
      readings: fReadings,
      averages: fAverages,
      thresholds: fThresholds,
      cropType: fBatches[0]?.cropType ?? "Maize",
      timeRange,
      now
    });
    const onlineCount = fDevices.filter((d) => String(d.device_status ?? "").toUpperCase() === "ONLINE").length;
    const activeKg = round2(
      fBatches.filter((b) => b.isActive && b.quantityKg !== null).reduce((sum, b) => sum + b.quantityKg, 0)
    );
    return {
      facilityId: facility.id,
      name: facility.name,
      location: facility.location ?? null,
      timezone: facility.timezone ?? TIME_ZONE,
      deviceCount: fDevices.length,
      onlineDeviceCount: onlineCount,
      offlineDeviceCount: fDevices.length - onlineCount,
      batchCount: fBatches.length,
      activeBatchCount: fBatches.filter((b) => b.isActive).length,
      activeStockKg: activeKg,
      sensorAnalysis: fSensor
    };
  });

  // Never forward raw "critical" severity string to Gemini prose; normalize label.
  const recentAlerts = (notifications ?? []).slice(0, 12).map((n) => ({
    id: n.id,
    facilityId: n.facility_id,
    batchId: n.batch_id ?? null,
    deviceId: n.device_id ?? null,
    category: n.category,
    level: n.severity === "critical" ? "high_priority" : n.severity,
    title: String(n.title ?? "").replace(/critical/gi, "urgent threshold"),
    description: String(n.description ?? "").replace(/critical/gi, "urgent threshold"),
    createdAtKigali: formatKigaliDateTime(n.created_at)
  }));

  return {
    generatedAtKigali: formatKigaliDateTime(now),
    timezone: TIME_ZONE,
    timeRange,
    inventory: {
      facilityCount: facilities.length,
      totalBatchCount: batches.length,
      activeBatchCount: batchSummaries.filter((b) => b.isActive).length,
      totalStockKg: round2(totalStockKg),
      activeStockKg: round2(activeStockKg),
      stockByCrop,
      deviceCount: devices.length,
      onlineDeviceCount: devices.filter((d) => String(d.device_status ?? "").toUpperCase() === "ONLINE").length
    },
    facilities: facilitySummaries,
    batches: batchSummaries,
    rankings: {
      topAttentionBatches: rankedForAttention.slice(0, 5).map((b) => ({
        batchId: b.batchId,
        batchName: b.batchName,
        urgency: b.urgency,
        attentionScore: b.attentionScore
      })),
      greatestTemperatureChangeBatches: rankedByTempSwing
        .filter((b) => b.sensorAnalysis.calculatedStats.airTemperatureC.rangeDelta !== null)
        .slice(0, 5)
        .map((b) => ({
          batchId: b.batchId,
          batchName: b.batchName,
          tempRangeDeltaC: b.sensorAnalysis.calculatedStats.airTemperatureC.rangeDelta,
          minC: b.sensorAnalysis.calculatedStats.airTemperatureC.min,
          maxC: b.sensorAnalysis.calculatedStats.airTemperatureC.max
        })),
      incompleteMonitoringBatches: batchSummaries
        .filter((b) => b.isActive && b.incompleteMonitoring)
        .map((b) => ({
          batchId: b.batchId,
          batchName: b.batchName,
          reasons: b.incompleteMonitoringReasons
        }))
    },
    recentAlerts
  };
}

export function buildDeterministicRecommendations({ portfolio, targetBatchId = null, priceEvaluations = [] }) {
  const recs = [];
  const batchesToCheck = targetBatchId
    ? portfolio.batches.filter((b) => b.batchId === targetBatchId)
    : portfolio.batches.filter((b) => b.isActive);

  for (const batch of batchesToCheck) {
    const sensor = batch.sensorAnalysis;
    const latest = sensor.latestMeasurement;

    if (
      batch.urgency === URGENCY_LEVELS.URGENT_INSPECTION ||
      sensor.anomalies.prolongedUnfavourable ||
      sensor.anomalies.suddenChangesCount > 0
    ) {
      const reasons = [];
      if (latest?.relativeHumidityPercent !== null && latest?.relativeHumidityPercent !== undefined && latest.relativeHumidityPercent > 65) {
        reasons.push(`Latest ambient relative humidity is ${latest.relativeHumidityPercent}% (above 65% FAO equilibrium reference)`);
      }
      if (latest?.airTemperatureC !== null && latest?.airTemperatureC !== undefined && latest.airTemperatureC > 30) {
        reasons.push(`Latest air temperature is ${latest.airTemperatureC}°C (above 30°C threshold)`);
      }
      if (sensor.anomalies.unfavourablePeriodCount > 0) {
        reasons.push(`${sensor.anomalies.unfavourablePeriodCount} period(s) exceeded reference thresholds in ${sensor.window?.label ?? "selected range"}`);
      }
      if (sensor.anomalies.suddenChangesCount > 0) {
        reasons.push(`${sensor.anomalies.suddenChangesCount} sudden temperature/humidity shift(s) detected`);
      }
      if (!reasons.length) {
        reasons.push("Elevated storage condition risk indicators detected");
      }

      recs.push({
        facility_id: batch.facilityId,
        batch_id: batch.batchId,
        category: "storage_condition",
        urgency: batch.urgency,
        title: `Inspect storage conditions for ${batch.batchName}`,
        detected_summary: reasons.join("; "),
        why_it_matters:
          "Warm or humid storage environments accelerate moisture reabsorption, storage mould development, and stored-grain insect activity in maize.",
        suggested_actions: [
          "Visually inspect bags/sacks and check for warm spots, clumping, condensation, or insect activity.",
          "Measure actual grain moisture content using a calibrated grain-moisture meter (EAC EAS 2 / RSB limit: <= 13.5%).",
          "Review ventilation or dry-air circulation when ambient humidity is lower, or verify hermetic bag seals if used."
        ],
        missing_information: batch.incompleteMonitoringReasons,
        supporting_data: {
          facility_id: batch.facilityId,
          batch_id: batch.batchId,
          device_ids: batch.assignedDevices.map((d) => d.deviceId),
          window: sensor.window?.key ?? null,
          latest_measurement: latest,
          calculated_stats: sensor.calculatedStats,
          threshold_sources: sensor.thresholds.referenceSources
        }
      });
    } else if (batch.incompleteMonitoring) {
      recs.push({
        facility_id: batch.facilityId,
        batch_id: batch.batchId,
        category: "device_health",
        urgency: URGENCY_LEVELS.ATTENTION_REQUIRED,
        title: `Verify monitoring & moisture records for ${batch.batchName}`,
        detected_summary: batch.incompleteMonitoringReasons.join("; "),
        why_it_matters:
          "Gaps in sensor readings or missing direct grain moisture checks leave spoilage risks undetected.",
        suggested_actions: [
          "Check power, Wi-Fi connectivity, and sensor seating on assigned ESP32 devices.",
          "Record a manual inspection with a calibrated grain-moisture meter in Batch Details."
        ],
        missing_information: batch.incompleteMonitoringReasons,
        supporting_data: {
          facility_id: batch.facilityId,
          batch_id: batch.batchId,
          device_ids: batch.assignedDevices.map((d) => d.deviceId),
          incomplete_reasons: batch.incompleteMonitoringReasons
        }
      });
    }

    if (batch.storageDurationDays !== null && batch.storageDurationDays >= 90) {
      recs.push({
        facility_id: batch.facilityId,
        batch_id: batch.batchId,
        category: "stock_management",
        urgency: URGENCY_LEVELS.ATTENTION_REQUIRED,
        title: `Review extended storage batch ${batch.batchName} (${batch.storageDurationDays} days)`,
        detected_summary: `Batch has been in storage for ${batch.storageDurationDays} days (based on ${batch.storageDurationBasis}).`,
        why_it_matters:
          "Extended storage duration increases cumulative quality degradation and market timing exposure.",
        suggested_actions: [
          "Conduct a physical quality & moisture inspection before planning sale or continued storage.",
          "Review whether current market timing aligns with grain quality."
        ],
        missing_information: batch.incompleteMonitoringReasons,
        supporting_data: {
          facility_id: batch.facilityId,
          batch_id: batch.batchId,
          storage_duration_days: batch.storageDurationDays,
          quantity_kg: batch.quantityKg
        }
      });
    }
  }

  for (const priceEval of priceEvaluations) {
    if (priceEval.recommendedAction !== "NONE") {
      recs.push({
        facility_id: priceEval.facilityId,
        batch_id: priceEval.batchId,
        category: "price_advisory",
        urgency: priceEval.foodSafetyHold ? URGENCY_LEVELS.URGENT_INSPECTION : priceEval.urgency,
        title: priceEval.title,
        detected_summary: priceEval.detectedSummary,
        why_it_matters: priceEval.whyItMatters,
        suggested_actions: priceEval.suggestedActions,
        missing_information: priceEval.missingInformation,
        supporting_data: {
          ...priceEval.supportingData,
          advisory_only: true,
          auto_mutation_allowed: false
        }
      });
    }
  }

  return recs.slice(0, 6);
}
