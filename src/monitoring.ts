import type { SupabaseClient } from '@supabase/supabase-js'

export const TIME_ZONE = 'Africa/Kigali'

export type SensorReading = {
  id: string
  device_id: string
  facility_id: string
  batch_id: string | null
  air_temperature_c: number | null
  relative_humidity_percent: number | null
  wifi_rssi_dbm: number | null
  sensor_status: 'OK' | 'ERROR' | 'UNAVAILABLE'
  device_status: 'ONLINE' | 'OFFLINE' | 'ERROR'
  measured_at: string
}

export type StorageAverage = {
  id: string
  device_id: string
  facility_id: string
  batch_id: string | null
  period_type: 'HOURLY' | 'DAILY'
  period_start: string
  period_end: string
  reading_count: number
  avg_air_temperature_c: number | null
  min_air_temperature_c: number | null
  max_air_temperature_c: number | null
  avg_relative_humidity_percent: number | null
  min_relative_humidity_percent: number | null
  max_relative_humidity_percent: number | null
  air_temperature_sum: number
  air_temperature_count: number
  relative_humidity_sum: number
  relative_humidity_count: number
  grain_temperature_sum: number
  grain_temperature_count: number
  grain_moisture_sum: number
  grain_moisture_count: number
}

export type PeriodSummary = {
  readingCount: number
  airTemperatureSum: number
  airTemperatureCount: number
  averageAirTemperature: number | null
  minAirTemperature: number | null
  maxAirTemperature: number | null
  humiditySum: number
  humidityCount: number
  averageHumidity: number | null
  minHumidity: number | null
  maxHumidity: number | null
}

export const dateKeyInKigali = (date: Date): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export const hourInKigali = (date: Date): number => {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).find(part => part.type === 'hour')?.value
  return Number(hour)
}

export const dateHourInKigali = (date: Date): string =>
  `${dateKeyInKigali(date)}T${String(hourInKigali(date)).padStart(2, '0')}`

export const dateKeyFromPeriod = (periodStart: string): string =>
  dateKeyInKigali(new Date(periodStart))

export const formatKigaliTime = (value?: string | null): string =>
  value
    ? new Date(value).toLocaleString('en-GB', {
        timeZone: TIME_ZONE,
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
    : 'No recent reading'

export const formatKigaliMonth = (monthKey: string): string => {
  const [year, month] = monthKey.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString('en-GB', {
    timeZone: TIME_ZONE,
    month: 'long',
    year: 'numeric',
  })
}

export const monthKeyFor = (date: Date): string => dateKeyInKigali(date).slice(0, 7)

export const shiftMonth = (monthKey: string, delta: number): string => {
  const [year, month] = monthKey.split('-').map(Number)
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1))
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`
}

export const addDaysToKey = (key: string, days: number): string => {
  const [year, month, day] = key.split('-').map(Number)
  const result = new Date(Date.UTC(year, month - 1, day + days))
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, '0')}-${String(result.getUTCDate()).padStart(2, '0')}`
}

const partsInKigali = (date: Date) => new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
}).formatToParts(date)

export const kigaliDateTimeToDate = (
  dateKey: string,
  hour = 0,
  minute = 0,
): Date => {
  const [year, month, day] = dateKey.split('-').map(Number)
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute)
  let timestamp = desiredUtc
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = partsInKigali(new Date(timestamp))
    const get = (type: string) => Number(parts.find(part => part.type === type)?.value)
    const representedUtc = Date.UTC(
      get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'),
    )
    timestamp += desiredUtc - representedUtc
  }
  return new Date(timestamp)
}

export const monthGridDays = (monthKey: string): string[] => {
  const [year, month] = monthKey.split('-').map(Number)
  const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells = Math.ceil((firstDay + count) / 7) * 7
  const firstDate = new Date(Date.UTC(year, month - 1, 1 - firstDay))
  return Array.from({ length: cells }, (_, index) => {
    const current = new Date(firstDate)
    current.setUTCDate(firstDate.getUTCDate() + index)
    return `${current.getUTCFullYear()}-${String(current.getUTCMonth() + 1).padStart(2, '0')}-${String(current.getUTCDate()).padStart(2, '0')}`
  })
}

export const summarizeAverages = (rows: StorageAverage[]): PeriodSummary => {
  const airSum = rows.reduce((total, row) => total + Number(row.air_temperature_sum ?? 0), 0)
  const airCount = rows.reduce((total, row) => total + Number(row.air_temperature_count ?? 0), 0)
  const humiditySum = rows.reduce((total, row) => total + Number(row.relative_humidity_sum ?? 0), 0)
  const humidityCount = rows.reduce((total, row) => total + Number(row.relative_humidity_count ?? 0), 0)
  const mins = (values: Array<number | null>) => {
    const present = values.filter((value): value is number => value !== null).map(Number)
    return present.length ? Math.min(...present) : null
  }
  const maxs = (values: Array<number | null>) => {
    const present = values.filter((value): value is number => value !== null).map(Number)
    return present.length ? Math.max(...present) : null
  }
  return {
    readingCount: rows.reduce((total, row) => total + Number(row.reading_count ?? 0), 0),
    airTemperatureSum: airSum,
    airTemperatureCount: airCount,
    averageAirTemperature: airCount ? airSum / airCount : null,
    minAirTemperature: mins(rows.map(row => row.min_air_temperature_c)),
    maxAirTemperature: maxs(rows.map(row => row.max_air_temperature_c)),
    humiditySum,
    humidityCount,
    averageHumidity: humidityCount ? humiditySum / humidityCount : null,
    minHumidity: mins(rows.map(row => row.min_relative_humidity_percent)),
    maxHumidity: maxs(rows.map(row => row.max_relative_humidity_percent)),
  }
}

export const readAverages = async (
  client: SupabaseClient,
  filters: { facilityId: string; deviceId: string; batchId: string },
  periodType: StorageAverage['period_type'],
  from: string,
  to: string,
) => {
  let query = client.from('storage_averages')
    .select('id,device_id,facility_id,batch_id,period_type,period_start,period_end,reading_count,avg_air_temperature_c,min_air_temperature_c,max_air_temperature_c,avg_relative_humidity_percent,min_relative_humidity_percent,max_relative_humidity_percent,air_temperature_sum,air_temperature_count,relative_humidity_sum,relative_humidity_count,grain_temperature_sum,grain_temperature_count,grain_moisture_sum,grain_moisture_count')
    .eq('facility_id', filters.facilityId)
    .eq('period_type', periodType)
    .gte('period_start', from)
    .lt('period_start', to)
    .order('period_start', { ascending: true })
  if (filters.deviceId) query = query.eq('device_id', filters.deviceId)
  if (filters.batchId) query = query.eq('batch_id', filters.batchId)

  const pageSize = 1000
  const rows: StorageAverage[] = []
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await query.range(offset, offset + pageSize - 1)
    if (error) throw error
    rows.push(...((data ?? []) as StorageAverage[]).map(row => ({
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
      max_relative_humidity_percent: row.max_relative_humidity_percent === null ? null : Number(row.max_relative_humidity_percent),
    })))
    if (!data || data.length < pageSize) break
  }
  return rows
}
