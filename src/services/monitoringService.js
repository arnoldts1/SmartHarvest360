const TIME_ZONE = "Africa/Kigali";
const dateKeyInKigali = (date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
};
const hourInKigali = (date) => {
  const hour = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date).find((part) => part.type === "hour")?.value;
  return Number(hour);
};
const dateHourInKigali = (date) => `${dateKeyInKigali(date)}T${String(hourInKigali(date)).padStart(2, "0")}`;
const dateKeyFromPeriod = (periodStart) => dateKeyInKigali(new Date(periodStart));
const formatKigaliTime = (value) => value ? new Date(value).toLocaleString("en-GB", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
}) : "No recent reading";
const formatKigaliMonth = (monthKey) => {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString("en-GB", {
    timeZone: TIME_ZONE,
    month: "long",
    year: "numeric"
  });
};
const monthKeyFor = (date) => dateKeyInKigali(date).slice(0, 7);
const shiftMonth = (monthKey, delta) => {
  const [year, month] = monthKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
};
const addDaysToKey = (key, days) => {
  const [year, month, day] = key.split("-").map(Number);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, "0")}-${String(result.getUTCDate()).padStart(2, "0")}`;
};
const partsInKigali = (date) => new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
}).formatToParts(date);
const kigaliDateTimeToDate = (dateKey, hour = 0, minute = 0) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute);
  let timestamp = desiredUtc;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = partsInKigali(new Date(timestamp));
    const get = (type) => Number(parts.find((part) => part.type === type)?.value);
    const representedUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second")
    );
    timestamp += desiredUtc - representedUtc;
  }
  return new Date(timestamp);
};
const monthGridDays = (monthKey) => {
  const [year, month] = monthKey.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = Math.ceil((firstDay + count) / 7) * 7;
  const firstDate = new Date(Date.UTC(year, month - 1, 1 - firstDay));
  return Array.from({ length: cells }, (_, index) => {
    const current = new Date(firstDate);
    current.setUTCDate(firstDate.getUTCDate() + index);
    return `${current.getUTCFullYear()}-${String(current.getUTCMonth() + 1).padStart(2, "0")}-${String(current.getUTCDate()).padStart(2, "0")}`;
  });
};
const summarizeAverages = (rows) => {
  const airSum = rows.reduce((total, row) => total + Number(row.air_temperature_sum ?? 0), 0);
  const airCount = rows.reduce((total, row) => total + Number(row.air_temperature_count ?? 0), 0);
  const humiditySum = rows.reduce((total, row) => total + Number(row.relative_humidity_sum ?? 0), 0);
  const humidityCount = rows.reduce((total, row) => total + Number(row.relative_humidity_count ?? 0), 0);
  const mins = (values) => {
    const present = values.filter((value) => value !== null).map(Number);
    return present.length ? Math.min(...present) : null;
  };
  const maxs = (values) => {
    const present = values.filter((value) => value !== null).map(Number);
    return present.length ? Math.max(...present) : null;
  };
  return {
    readingCount: rows.reduce((total, row) => total + Number(row.reading_count ?? 0), 0),
    airTemperatureSum: airSum,
    airTemperatureCount: airCount,
    averageAirTemperature: airCount ? airSum / airCount : null,
    minAirTemperature: mins(rows.map((row) => row.min_air_temperature_c)),
    maxAirTemperature: maxs(rows.map((row) => row.max_air_temperature_c)),
    humiditySum,
    humidityCount,
    averageHumidity: humidityCount ? humiditySum / humidityCount : null,
    minHumidity: mins(rows.map((row) => row.min_relative_humidity_percent)),
    maxHumidity: maxs(rows.map((row) => row.max_relative_humidity_percent))
  };
};
const readAverages = async (client, filters, periodType, from, to) => {
  let query = client.from("storage_averages").select("id,device_id,facility_id,batch_id,period_type,period_start,period_end,reading_count,avg_air_temperature_c,min_air_temperature_c,max_air_temperature_c,avg_relative_humidity_percent,min_relative_humidity_percent,max_relative_humidity_percent,air_temperature_sum,air_temperature_count,relative_humidity_sum,relative_humidity_count,grain_temperature_sum,grain_temperature_count,grain_moisture_sum,grain_moisture_count").eq("facility_id", filters.facilityId).eq("period_type", periodType).gte("period_start", from).lt("period_start", to).order("period_start", { ascending: true });
  if (filters.deviceId) query = query.eq("device_id", filters.deviceId);
  if (filters.batchId) query = query.eq("batch_id", filters.batchId);
  const pageSize = 1e3;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await query.range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data ?? []).map((row) => ({
      ...row,
      reading_count: Number(row.reading_count),
      air_temperature_sum: Number(row.air_temperature_sum ?? 0),
      air_temperature_count: Number(row.air_temperature_count ?? 0),
      relative_humidity_sum: Number(row.relative_humidity_sum ?? 0),
      relative_humidity_count: Number(row.relative_humidity_count ?? 0),
      grain_temperature_sum: Number(row.grain_temperature_sum ?? 0),
      grain_temperature_count: Number(row.grain_temperature_count ?? 0),
      grain_moisture_sum: Number(row.grain_moisture_sum ?? 0),
      grain_moisture_count: Number(row.grain_moisture_count ?? 0),
      avg_air_temperature_c: row.avg_air_temperature_c === null ? null : Number(row.avg_air_temperature_c),
      min_air_temperature_c: row.min_air_temperature_c === null ? null : Number(row.min_air_temperature_c),
      max_air_temperature_c: row.max_air_temperature_c === null ? null : Number(row.max_air_temperature_c),
      avg_relative_humidity_percent: row.avg_relative_humidity_percent === null ? null : Number(row.avg_relative_humidity_percent),
      min_relative_humidity_percent: row.min_relative_humidity_percent === null ? null : Number(row.min_relative_humidity_percent),
      max_relative_humidity_percent: row.max_relative_humidity_percent === null ? null : Number(row.max_relative_humidity_percent)
    })));
    if (!data || data.length < pageSize) break;
  }
  return rows;
};
export {
  TIME_ZONE,
  addDaysToKey,
  dateHourInKigali,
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
};
