import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { createClient, type RealtimeChannel, type Session, type SupabaseClient } from '@supabase/supabase-js'
import {
  Bell, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CircleGauge, Cloud,
  History, LayoutDashboard, LogOut, Menu, Package, Radio, Settings, Thermometer,
  Wifi, X,
} from 'lucide-react'
import {
  addDaysToKey, dateHourInKigali, dateKeyFromPeriod, dateKeyInKigali, formatKigaliMonth,
  formatKigaliTime, hourInKigali, kigaliDateTimeToDate, monthGridDays, monthKeyFor,
  readAverages, shiftMonth, summarizeAverages, type PeriodSummary, type SensorReading,
  type StorageAverage,
} from './monitoring'
import './styles.css'

const supabaseUrl = __SUPABASE_URL__
const supabaseKey = __SUPABASE_ANON_KEY__
const supabase: SupabaseClient | null = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey)
  : null

type Facility = { id: string; name: string; location: string | null }
type Device = {
  id: string; device_id: string; facility_id: string; device_name: string; device_type: string
  firmware_version: string | null; is_active: boolean
  device_status: 'ONLINE' | 'OFFLINE' | 'ERROR'; last_seen_at: string | null
}
type Batch = {
  id: string; facility_id: string; batch_name: string; crop_type: string
  quantity_kg: number | null; batch_status: string
}
type PeriodKey = '15 minutes' | '1 hour' | '6 hours' | '24 hours'
type AggregateChartPoint = { label: string; tooltip: string; summary: PeriodSummary | null }
const rangeMilliseconds: Record<PeriodKey, number> = {
  '15 minutes': 15 * 60_000, '1 hour': 60 * 60_000,
  '6 hours': 6 * 60 * 60_000, '24 hours': 24 * 60 * 60_000,
}
const normalizeReading = (reading: SensorReading): SensorReading => ({
  ...reading,
  air_temperature_c: reading.air_temperature_c === null ? null : Number(reading.air_temperature_c),
  relative_humidity_percent: reading.relative_humidity_percent === null ? null : Number(reading.relative_humidity_percent),
  wifi_rssi_dbm: reading.wifi_rssi_dbm === null ? null : Number(reading.wifi_rssi_dbm),
})

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    setError('')
    setBusy(true)
    const { error: authError } = await supabase.auth.signInWithPassword({ email, password })
    if (authError) setError(authError.message)
    setBusy(false)
  }
  return <main className="login-page">
    <section className="login-card">
      <Brand large />
      <h1>Welcome back</h1>
      <p>Monitor storage conditions in real time.</p>
      <form onSubmit={submit}>
        <label>Email<input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></label>
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="primary-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </section>
  </main>
}

function Brand({ large = false }: { large?: boolean }) {
  return <div className={`brand ${large ? 'logo-large' : ''}`}>
    <span className="brand-mark"><CircleGauge size={21} /></span>
    <div><strong>SmartHarvest</strong><small>360</small></div>
  </div>
}

function Gauge({ type, value, updatedAt }: { type: 'temperature' | 'humidity'; value: number | null; updatedAt?: string }) {
  const min = type === 'temperature' ? -10 : 0
  const max = type === 'temperature' ? 50 : 100
  const fraction = value === null ? 0 : Math.max(0, Math.min(1, (value - min) / (max - min)))
  const unit = type === 'temperature' ? '°C' : '%'
  const label = type === 'temperature' ? 'Air temperature' : 'Relative humidity'
  return <article className="gauge-card">
    <div className="gauge-kicker">{label}</div>
    <div className={`gauge ${value === null ? 'unavailable' : ''}`} aria-label={`${label}: ${value === null ? 'unavailable' : `${value} ${unit}`}`}>
      <svg viewBox="0 0 240 145" role="img" aria-hidden="true">
        {Array.from({ length: 60 }, (_, index) => {
          const angle = 200 - index * (160 / 59)
          const radians = angle * Math.PI / 180
          const cx = 120 + 92 * Math.cos(radians)
          const cy = 112 + 92 * Math.sin(radians)
          return <circle key={index} cx={cx} cy={cy} r={index % 5 === 0 ? 3.1 : 2.1}
            className={index / 59 <= fraction && value !== null ? 'dot active' : 'dot'} />
        })}
      </svg>
      <div className="gauge-value">{value === null ? '—' : value.toFixed(1)}<span>{value === null ? '' : unit}</span></div>
      <div className="gauge-status"><span />{value === null ? 'Unavailable' : 'Monitoring'}{updatedAt ? ` · ${formatKigaliTime(updatedAt)}` : ''}</div>
    </div>
  </article>
}

function StatusCard({ icon, title, state, detail }: { icon: React.ReactNode; title: string; state: string; detail: string }) {
  const tone = state === 'ONLINE' || state === 'OK' ? 'good' : state === 'ERROR' ? 'bad' : 'neutral'
  return <div className="status-card">
    <div className="status-icon">{icon}</div>
    <div><span>{title}</span><strong className={tone}><i />{state}</strong><small>{detail}</small></div>
  </div>
}

function MetricCard({ label, value, unit, icon }: { label: string; value: string | number | null; unit?: string; icon: React.ReactNode }) {
  return <article className="metric-card">
    <div className="metric-label">{icon}<span>{label}</span></div>
    <strong>{value === null ? '—' : value}{unit && value !== null && <small>{unit}</small>}</strong>
  </article>
}

function EnvironmentChart({ readings, range, title = 'Sensor history' }: { readings: SensorReading[]; range: string; title?: string }) {
  const width = 900, height = 250, pad = 36
  const temperatures = readings.map(reading => reading.air_temperature_c).filter((value): value is number => value !== null)
  const lowTemp = temperatures.length ? Math.floor(Math.min(...temperatures) - 2) : -10
  const highTemp = temperatures.length ? Math.max(lowTemp + 1, Math.ceil(Math.max(...temperatures) + 2)) : 50
  const points = (key: 'air_temperature_c' | 'relative_humidity_percent', low: number, high: number) =>
    readings.map((reading, index) => {
      const value = reading[key]
      if (value === null) return null
      const x = readings.length <= 1 ? pad : pad + index * (width - 2 * pad) / (readings.length - 1)
      const y = height - pad - (value - low) * (height - 2 * pad) / (high - low)
      return `${x},${y}`
    }).filter(Boolean).join(' ')
  return <article className="chart-card">
    <header><div><span className="eyebrow">Environmental monitoring</span><h3>{title}</h3></div>
      {range === 'Live' && <span className="live-pill">LIVE</span>}</header>
    {readings.length ? <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-label="Temperature and humidity chart">
      {[0, 1, 2, 3, 4].map(index => <line key={index} x1={pad} x2={width - pad}
        y1={pad + index * (height - 2 * pad) / 4} y2={pad + index * (height - 2 * pad) / 4} className="grid-line" />)}
      <polyline points={points('air_temperature_c', lowTemp, highTemp)} className="line temp" />
      <polyline points={points('relative_humidity_percent', 0, 100)} className="line humidity" />
      {readings.map((reading, index) => {
        const x = readings.length <= 1 ? pad : pad + index * (width - 2 * pad) / (readings.length - 1)
        const temp = reading.air_temperature_c
        const humidity = reading.relative_humidity_percent
        return <g key={reading.id}>
          {temp !== null && <circle cx={x} cy={height - pad - (temp - lowTemp) * (height - 2 * pad) / (highTemp - lowTemp)} r="3" className="point temp-point">
            <title>{formatKigaliTime(reading.measured_at)} · Temperature {temp.toFixed(1)} °C</title>
          </circle>}
          {humidity !== null && <circle cx={x} cy={height - pad - humidity * (height - 2 * pad) / 100} r="3" className="point humidity-point">
            <title>{formatKigaliTime(reading.measured_at)} · Humidity {humidity.toFixed(1)}%</title>
          </circle>}
        </g>
      })}
    </svg> : <div className="empty-chart">No sensor readings available in this time range.</div>}
    <footer><span><i className="temp-dot" />Temperature · °C (left scale)</span>
      <span><i className="humidity-dot" />Humidity · % (right scale)</span><small>{range}</small></footer>
  </article>
}

function AggregateTrendChart({ title, points }: { title: string; points: AggregateChartPoint[] }) {
  const width = 900, height = 190, padX = 36, padY = 24
  const temperatures = points.map(point => point.summary?.averageAirTemperature ?? null)
    .filter((value): value is number => value !== null)
  const minTemperature = temperatures.length ? Math.floor(Math.min(...temperatures) - 2) : 0
  const maxTemperature = temperatures.length ? Math.max(minTemperature + 1, Math.ceil(Math.max(...temperatures) + 2)) : 1
  const x = (index: number) => points.length <= 1 ? width / 2 : padX + index * (width - 2 * padX) / (points.length - 1)
  const y = (value: number, min: number, max: number) => height - padY - (value - min) * (height - 2 * padY) / (max - min)
  const paths = (kind: 'temperature' | 'humidity') => {
    const segments: string[][] = []
    let active: string[] = []
    points.forEach((point, index) => {
      const value = kind === 'temperature' ? point.summary?.averageAirTemperature : point.summary?.averageHumidity
      if (value === null || value === undefined) {
        if (active.length) segments.push(active)
        active = []
      } else {
        active.push(`${x(index)},${kind === 'temperature' ? y(value, minTemperature, maxTemperature) : y(value, 0, 100)}`)
      }
    })
    if (active.length) segments.push(active)
    return segments
  }
  const present = points.map((point, index) => ({ ...point, index })).filter(point => point.summary)
  return <article className="aggregate-chart">
    <header><div><span className="eyebrow">Stored aggregates</span><h3>{title}</h3></div></header>
    {present.length ? <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-label={title}>
      {[0, 1, 2, 3].map(index => <line key={index} x1={padX} x2={width - padX}
        y1={padY + index * (height - 2 * padY) / 3} y2={padY + index * (height - 2 * padY) / 3} className="grid-line" />)}
      {paths('temperature').map((segment, index) => <polyline key={`t-${index}`} points={segment.join(' ')} className="line temp" />)}
      {paths('humidity').map((segment, index) => <polyline key={`h-${index}`} points={segment.join(' ')} className="line humidity" />)}
      {present.map(({ label, summary, index }) => summary && <g key={`${label}-${index}`}>
        {summary.averageAirTemperature !== null && <circle cx={x(index)} cy={y(summary.averageAirTemperature, minTemperature, maxTemperature)} r="3" className="point temp-point">
          <title>{points[index].tooltip} · Average temperature {summary.averageAirTemperature.toFixed(2)} °C · Average humidity {summary.averageHumidity?.toFixed(2) ?? '—'}% · {summary.readingCount} readings</title>
        </circle>}
        {summary.averageHumidity !== null && <circle cx={x(index)} cy={y(summary.averageHumidity, 0, 100)} r="3" className="point humidity-point">
          <title>{points[index].tooltip} · Average temperature {summary.averageAirTemperature?.toFixed(2) ?? '—'} °C · Average humidity {summary.averageHumidity.toFixed(2)}% · {summary.readingCount} readings</title>
        </circle>}
        <text x={x(index)} y={height - 3} textAnchor="middle" className="chart-label">{label}</text>
      </g>)}
    </svg> : <div className="empty-chart">No aggregate data is available for this period.</div>}
    <footer><span><i className="temp-dot" />Average temperature · °C (left scale)</span>
      <span><i className="humidity-dot" />Average humidity · % (right scale)</span></footer>
  </article>
}

function AppDashboard({ session }: { session: Session }) {
  const [page, setPage] = useState('Dashboard')
  const [facilities, setFacilities] = useState<Facility[]>([])
  const [facilityId, setFacilityId] = useState('')
  const [devices, setDevices] = useState<Device[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [deviceId, setDeviceId] = useState('')
  const [batchId, setBatchId] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [aggregatePeriod, setAggregatePeriod] = useState<'DAILY' | 'HOURLY'>('DAILY')
  const [chartRange, setChartRange] = useState<PeriodKey>('24 hours')
  const [monthKey, setMonthKey] = useState(monthKeyFor(new Date()))
  const [selectedDate, setSelectedDate] = useState(dateKeyInKigali(new Date()))
  const [dailyRows, setDailyRows] = useState<StorageAverage[]>([])
  const [todayRows, setTodayRows] = useState<StorageAverage[]>([])
  const [hourlyRows, setHourlyRows] = useState<StorageAverage[]>([])
  const [latest, setLatest] = useState<SensorReading | null>(null)
  const [chartReadings, setChartReadings] = useState<SensorReading[]>([])
  const [selectedHour, setSelectedHour] = useState<number | null>(null)
  const [hourReadings, setHourReadings] = useState<SensorReading[]>([])
  const [loading, setLoading] = useState(true)
  const [dataError, setDataError] = useState('')
  const [realtimeState, setRealtimeState] = useState('CONNECTING')
  const [menuOpen, setMenuOpen] = useState(false)
  const [clock, setClock] = useState(() => Date.now())
  const [staleMinutes, setStaleMinutes] = useState(() => {
    const saved = Number(localStorage.getItem('smartharvest-stale-minutes'))
    return [5, 15, 30, 60].includes(saved) ? saved : 15
  })
  const [refreshVersion, setRefreshVersion] = useState(0)
  const liveRequest = useRef(0)
  const monthRequest = useRef(0)
  const dayRequest = useRef(0)
  const refreshTimer = useRef<number | undefined>(undefined)
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current !== undefined) window.clearTimeout(refreshTimer.current)
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = undefined
      setRefreshVersion(version => version + 1)
    }, 250)
  }, [])

  const filter = useMemo(() => ({ facilityId, deviceId, batchId }), [facilityId, deviceId, batchId])
  const todayKey = dateKeyInKigali(new Date(clock))
  const facility = facilities.find(item => item.id === facilityId) ?? null
  const matchingDevice = devices.find(item => item.device_id === deviceId)
    ?? devices.find(item => item.device_id === latest?.device_id)
    ?? devices[0]
    ?? null
  const isHistoricalPage = page === 'Historical calendar' || page === 'Historical analytics'

  const readRaw = useCallback(async (from?: string, to?: string, descending = false, limit = 1000) => {
    if (!supabase || !filter.facilityId) return []
    let query = supabase.from('storage_readings')
      .select('id,device_id,facility_id,batch_id,air_temperature_c,relative_humidity_percent,wifi_rssi_dbm,sensor_status,device_status,measured_at')
      .eq('facility_id', filter.facilityId)
      .order('measured_at', { ascending: !descending })
    if (filter.deviceId) query = query.eq('device_id', filter.deviceId)
    if (filter.batchId) query = query.eq('batch_id', filter.batchId)
    if (from) query = query.gte('measured_at', from)
    if (to) query = query.lt('measured_at', to)
    const readings: SensorReading[] = []
    const pageSize = 1000
    for (let offset = 0; readings.length < limit; offset += pageSize) {
      const count = Math.min(pageSize, limit - readings.length)
      const { data, error } = await query.range(offset, offset + count - 1)
      if (error) throw error
      readings.push(...((data ?? []) as SensorReading[]).map(normalizeReading))
      if (!data || data.length < count) break
    }
    return readings
  }, [filter])

  const loadLive = useCallback(async () => {
    const requestId = ++liveRequest.current
    if (!supabase || !filter.facilityId) {
      setLatest(null)
      setChartReadings([])
      return
    }
    const now = new Date()
    const selectedFrom = dateFrom ? kigaliDateTimeToDate(dateFrom).toISOString() : undefined
    const selectedTo = dateTo ? kigaliDateTimeToDate(addDaysToKey(dateTo, 1)).toISOString() : undefined
    const chartEnd = selectedTo ? Date.parse(selectedTo) : now.getTime()
    const chartFrom = selectedFrom
      ?? new Date(chartEnd - rangeMilliseconds[chartRange]).toISOString()
    const chartTo = selectedTo ?? undefined
    const [latestRows, plotRows] = await Promise.all([
      readRaw(selectedFrom, selectedTo, true, 1),
      readRaw(chartFrom, chartTo, true, 1200),
    ])
    if (requestId !== liveRequest.current) return
    setLatest(latestRows[0] ?? null)
    setChartReadings(plotRows.reverse())
  }, [chartRange, dateFrom, dateTo, filter.facilityId, readRaw])

  const loadMonth = useCallback(async () => {
    const requestId = ++monthRequest.current
    if (!supabase || !filter.facilityId) { setDailyRows([]); setTodayRows([]); return }
    const [year, month] = monthKey.split('-').map(Number)
    let from = kigaliDateTimeToDate(`${monthKey}-01`)
    let to = kigaliDateTimeToDate(shiftMonth(monthKey, 1) + '-01')
    if (dateFrom) from = new Date(Math.max(from.getTime(), kigaliDateTimeToDate(dateFrom).getTime()))
    if (dateTo) to = new Date(Math.min(to.getTime(), kigaliDateTimeToDate(addDaysToKey(dateTo, 1)).getTime()))
    if (to <= from) { setDailyRows([]); setTodayRows([]); return }
    const rows = await readAverages(supabase, filter, 'DAILY', from.toISOString(), to.toISOString())
    if (requestId !== monthRequest.current) return
    setDailyRows(rows)

    const currentMonth = `${year}-${String(month).padStart(2, '0')}`
    if (currentMonth === todayKey.slice(0, 7) && (!dateFrom || dateFrom <= todayKey) && (!dateTo || dateTo >= todayKey)) {
      setTodayRows(rows.filter(row => dateKeyFromPeriod(row.period_start) === todayKey))
    } else {
      const todayStart = kigaliDateTimeToDate(todayKey).toISOString()
      const tomorrowStart = kigaliDateTimeToDate(addDaysToKey(todayKey, 1)).toISOString()
      const today = await readAverages(supabase, filter, 'DAILY', todayStart, tomorrowStart)
      if (requestId !== monthRequest.current) return
      setTodayRows((!dateFrom || dateFrom <= todayKey) && (!dateTo || dateTo >= todayKey) ? today : [])
    }
  }, [dateFrom, dateTo, filter, monthKey, todayKey])

  const loadSelectedDay = useCallback(async () => {
    const requestId = ++dayRequest.current
    if (!supabase || !filter.facilityId || (dateFrom && selectedDate < dateFrom) || (dateTo && selectedDate > dateTo)) {
      setHourlyRows([])
      return
    }
    const from = kigaliDateTimeToDate(selectedDate).toISOString()
    const to = kigaliDateTimeToDate(addDaysToKey(selectedDate, 1)).toISOString()
    const rows = await readAverages(supabase, filter, 'HOURLY', from, to)
    if (requestId === dayRequest.current) setHourlyRows(rows)
  }, [dateFrom, dateTo, filter, selectedDate])

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 15_000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    const loadFacilities = async () => {
      setLoading(true)
      setDataError('')
      const { data, error } = await supabase.from('facilities').select('id,name,location').order('name')
      if (cancelled) return
      if (error) { setDataError(error.message); setLoading(false); return }
      const items = (data ?? []) as Facility[]
      setFacilities(items)
      setFacilityId(current => current || items[0]?.id || '')
      setLoading(false)
    }
    loadFacilities().catch(error => {
      if (!cancelled) { setDataError(error instanceof Error ? error.message : String(error)); setLoading(false) }
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!supabase || !facilityId) {
      setDevices([]); setBatches([]); setDeviceId(''); setBatchId('')
      return
    }
    let cancelled = false
    const loadFacilityOptions = async () => {
      setDataError('')
      const [{ data: deviceData, error: deviceError }, { data: batchData, error: batchError }] = await Promise.all([
        supabase.from('devices').select('id,device_id,facility_id,device_name,device_type,firmware_version,is_active,device_status,last_seen_at').eq('facility_id', facilityId).order('device_name'),
        supabase.from('storage_batches').select('id,facility_id,batch_name,crop_type,quantity_kg,batch_status').eq('facility_id', facilityId).order('created_at', { ascending: false }),
      ])
      if (cancelled) return
      if (deviceError || batchError) {
        setDataError(deviceError?.message ?? batchError?.message ?? 'Could not load facility details.')
        return
      }
      const nextDevices = (deviceData ?? []) as Device[]
      const nextBatches = (batchData ?? []) as Batch[]
      setDevices(nextDevices)
      setBatches(nextBatches)
      setDeviceId(current => nextDevices.some(item => item.device_id === current) ? current : '')
      setBatchId(current => nextBatches.some(item => item.id === current) ? current : '')
    }
    loadFacilityOptions().catch(error => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error))
    })
    return () => { cancelled = true }
  }, [facilityId])

  useEffect(() => {
    if (!filter.facilityId) return
    let cancelled = false
    setDataError('')
    loadLive().catch(error => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error))
    })
    return () => { cancelled = true }
  }, [loadLive, refreshVersion])

  useEffect(() => {
    if (!filter.facilityId) return
    let cancelled = false
    loadMonth().catch(error => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error))
    })
    return () => { cancelled = true }
  }, [loadMonth, refreshVersion])

  useEffect(() => {
    if (!filter.facilityId) return
    let cancelled = false
    loadSelectedDay().catch(error => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error))
    })
    return () => { cancelled = true }
  }, [loadSelectedDay, refreshVersion])

  useEffect(() => {
    if (!supabase || !facilityId) return
    let channel: RealtimeChannel | undefined
    let disposed = false
    channel = supabase.channel(`smart-harvest-${facilityId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'storage_readings',
        filter: `facility_id=eq.${facilityId}`,
      }, payload => {
        const reading = normalizeReading(payload.new as SensorReading)
        if (deviceId && reading.device_id !== deviceId) return
        if (batchId && reading.batch_id !== batchId) return
        const measuredAt = Date.parse(reading.measured_at)
        if (dateFrom && measuredAt < kigaliDateTimeToDate(dateFrom).getTime()) return
        if (dateTo && measuredAt >= kigaliDateTimeToDate(addDaysToKey(dateTo, 1)).getTime()) return
        setChartReadings(current => current.some(item => item.id === reading.id)
          ? current
          : [...current, reading].sort((a, b) => Date.parse(a.measured_at) - Date.parse(b.measured_at)).slice(-1200))
        setLatest(current => !current || Date.parse(reading.measured_at) >= Date.parse(current.measured_at) ? reading : current)
        scheduleRefresh()
      })
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'storage_averages',
        filter: `facility_id=eq.${facilityId}`,
      }, payload => {
        const row = payload.new as StorageAverage
        if (deviceId && row.device_id !== deviceId) return
        if (batchId && row.batch_id !== batchId) return
        scheduleRefresh()
      })
      .subscribe(status => {
        if (disposed) return
        setRealtimeState(status)
        if (status === 'SUBSCRIBED') scheduleRefresh()
      })
    return () => {
      disposed = true
      if (channel) void supabase?.removeChannel(channel)
      if (refreshTimer.current !== undefined) {
        window.clearTimeout(refreshTimer.current)
        refreshTimer.current = undefined
      }
    }
  }, [facilityId, deviceId, batchId, dateFrom, dateTo, scheduleRefresh])

  useEffect(() => {
    if (selectedHour === null || !supabase || !filter.facilityId
      || (dateFrom && selectedDate < dateFrom) || (dateTo && selectedDate > dateTo)) {
      setHourReadings([])
      return
    }
    let cancelled = false
    const from = kigaliDateTimeToDate(selectedDate, selectedHour).toISOString()
    const to = kigaliDateTimeToDate(selectedDate, selectedHour + 1).toISOString()
    readRaw(from, to, false, 5000).then(rows => {
      if (!cancelled) setHourReadings(rows)
    }).catch(error => {
      if (!cancelled) setDataError(error instanceof Error ? error.message : String(error))
    })
    return () => { cancelled = true }
  }, [dateFrom, dateTo, filter.facilityId, readRaw, selectedDate, selectedHour, refreshVersion])

  const byDay = useMemo(() => {
    const groups = new Map<string, StorageAverage[]>()
    dailyRows.forEach(row => {
      const key = dateKeyFromPeriod(row.period_start)
      groups.set(key, [...(groups.get(key) ?? []), row])
    })
    return new Map([...groups].map(([key, rows]) => [key, summarizeAverages(rows)]))
  }, [dailyRows])
  const byHour = useMemo(() => {
    const groups = new Map<number, StorageAverage[]>()
    hourlyRows.forEach(row => {
      const hour = hourInKigali(new Date(row.period_start))
      groups.set(hour, [...(groups.get(hour) ?? []), row])
    })
    return new Map([...groups].map(([hour, rows]) => [hour, summarizeAverages(rows)]))
  }, [hourlyRows])
  const dailyChartPoints = useMemo(() => {
    const [year, month] = monthKey.split('-').map(Number)
    const count = new Date(Date.UTC(year, month, 0)).getUTCDate()
    return Array.from({ length: count }, (_, index) => {
      const key = addDaysToKey(`${monthKey}-01`, index)
      const summary = byDay.get(key) ?? null
      return { label: String(index + 1), tooltip: key, summary }
    })
  }, [byDay, monthKey])
  const hourlyChartPoints = useMemo(() => Array.from({ length: 24 }, (_, hour) => ({
    label: `${String(hour).padStart(2, '0')}:00`,
    tooltip: `${selectedDate} ${String(hour).padStart(2, '0')}:00–${String(hour).padStart(2, '0')}:59 Kigali`,
    summary: byHour.get(hour) ?? null,
  })), [byHour, selectedDate])
  const now = new Date(clock)
  const todaySummary = summarizeAverages(todayRows)
  const currentHour = hourInKigali(now)
  const currentHourSummary = selectedDate === todayKey ? byHour.get(currentHour) : undefined
  const isStale = !latest || clock - Date.parse(latest.measured_at) > staleMinutes * 60_000
  const deviceStatus = matchingDevice?.device_status ?? 'OFFLINE'
  const cloudStatus = realtimeState === 'SUBSCRIBED' ? 'ONLINE' : realtimeState === 'CHANNEL_ERROR' || realtimeState === 'TIMED_OUT' ? 'ERROR' : 'OFFLINE'

  const nav = [
    ['Dashboard', LayoutDashboard], ['Live monitoring', Radio], ['Historical calendar', CalendarDays],
    ['Historical analytics', History], ['Devices', Wifi], ['Storage batches', Package],
    ['Notifications', Bell], ['Settings', Settings],
  ] as const
  const goTo = (name: string) => { setPage(name); setMenuOpen(false) }
  const selectedSummary: PeriodSummary | undefined = byDay.get(selectedDate)
  const dayAllowed = (!dateFrom || selectedDate >= dateFrom) && (!dateTo || selectedDate <= dateTo)
  const selectedDeviceName = devices.find(item => item.device_id === deviceId)?.device_name ?? 'All devices'
  const selectedBatchName = batches.find(item => item.id === batchId)?.batch_name ?? 'All batches'

  const openHour = (hour: number) => {
    if (!byHour.has(hour)) return
    setSelectedHour(hour)
  }

  return <div className="app-shell">
    <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
      <Brand />
      <button className="close-menu" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18} /></button>
      <nav>{nav.map(([label, Icon]) => <button key={label} className={page === label ? 'active' : ''} onClick={() => goTo(label)}><Icon size={18} /><span>{label}</span></button>)}</nav>
      <button className="signout" onClick={() => void supabase?.auth.signOut()}><LogOut size={17} />Sign out</button>
    </aside>
    {menuOpen && <button className="menu-backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
    <main className="main">
      <header className="topbar">
        <button className="mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
        <div className="facility-picker"><span>Facility</span>
          <select value={facilityId} onChange={event => { setFacilityId(event.target.value); setDeviceId(''); setBatchId('') }}>
            {!facilities.length && <option value="">No facility</option>}
            {facilities.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <div className="top-actions">
          <button className="notification-button" aria-label="Notifications" onClick={() => goTo('Notifications')}><Bell size={18} /><i /></button>
          <button className="profile" onClick={() => goTo('Settings')}>
            <span>{session.user.email?.slice(0, 2).toUpperCase() ?? 'SH'}</span>
            <div><strong>{session.user.email ?? 'Account'}</strong><small>Authenticated member</small></div>
            <ChevronDown size={14} />
          </button>
        </div>
      </header>

      <section className="filter-bar" aria-label="Monitoring filters">
        <label>Device<select value={deviceId} onChange={event => setDeviceId(event.target.value)}>
          <option value="">All devices</option>
          {devices.map(item => <option key={item.id} value={item.device_id}>{item.device_name}</option>)}
        </select></label>
        <label>Storage batch<select value={batchId} onChange={event => setBatchId(event.target.value)}>
          <option value="">All batches</option>
          {batches.map(item => <option key={item.id} value={item.id}>{item.batch_name}</option>)}
        </select></label>
        <label>From<input type="date" value={dateFrom} max={dateTo || undefined} onChange={event => setDateFrom(event.target.value)} /></label>
        <label>To<input type="date" value={dateTo} min={dateFrom || undefined} onChange={event => setDateTo(event.target.value)} /></label>
        {(deviceId || batchId || dateFrom || dateTo) && <button className="clear-filters" onClick={() => { setDeviceId(''); setBatchId(''); setDateFrom(''); setDateTo('') }}>Clear filters</button>}
      </section>

      {dataError && <div className="error-banner" role="alert"><strong>Could not load monitoring data</strong><span>{dataError}</span><button onClick={() => setRefreshVersion(version => version + 1)}>Retry</button></div>}
      {loading ? <div className="loading-inline"><span />Loading facility data…</div> : !facility ? <div className="empty-state page-empty">No facilities are available for this account.</div> : <>
        {(page === 'Dashboard' || page === 'Live monitoring') && <>
          <section className="hero">
            <div className="hero-heading">
              <div><span className="eyebrow">Storage environment · {facility.name}</span><h1>{page === 'Dashboard' ? 'Monitoring overview' : 'Live storage monitoring'}</h1></div>
              <label className="range-select"><span>Chart range</span><select value={chartRange} onChange={event => setChartRange(event.target.value as PeriodKey)}>
                {Object.keys(rangeMilliseconds).map(label => <option key={label}>{label}</option>)}
              </select></label>
            </div>
            <div className="gauges">
              <Gauge type="temperature" value={latest?.air_temperature_c ?? null} updatedAt={latest?.measured_at} />
              <Gauge type="humidity" value={latest?.relative_humidity_percent ?? null} updatedAt={latest?.measured_at} />
            </div>
          </section>
          {isStale && <div className="warning-banner"><Radio size={17} /><span>{latest ? `No recent sensor readings received within ${staleMinutes} minutes. Monitoring data may be stale.` : 'No sensor readings available yet.'}</span></div>}
          <section className="status-grid">
            <StatusCard icon={<Wifi size={19} />} title="ESP32 device" state={deviceStatus} detail={matchingDevice ? `${matchingDevice.device_name} · ${matchingDevice.device_id} · ${matchingDevice.firmware_version ?? 'Firmware —'}` : 'No device registered'} />
            <StatusCard icon={<Thermometer size={19} />} title="Sensor" state={latest?.sensor_status ?? 'UNAVAILABLE'} detail={latest ? `Last reading ${formatKigaliTime(latest.measured_at)}` : 'No measurement'} />
            <StatusCard icon={<Cloud size={19} />} title="Supabase Realtime" state={cloudStatus} detail={latest?.wifi_rssi_dbm !== null && latest?.wifi_rssi_dbm !== undefined ? `Wi-Fi RSSI ${latest.wifi_rssi_dbm} dBm` : `Last device communication ${formatKigaliTime(matchingDevice?.last_seen_at)}`} />
          </section>
          {realtimeState !== 'SUBSCRIBED' && <div className="connection-note">Live updates are {realtimeState.toLowerCase().replace('_', ' ')}. The dashboard will reconnect automatically.</div>}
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
            <strong>{String(currentHour).padStart(2, '0')}:00–{String(currentHour).padStart(2, '0')}:59 Kigali</strong>
            <span>Average temperature {currentHourSummary.averageAirTemperature?.toFixed(1) ?? '—'} °C</span>
            <span>Average humidity {currentHourSummary.averageHumidity?.toFixed(1) ?? '—'}%</span>
            <span>{currentHourSummary.readingCount} readings</span>
          </section>}
          <EnvironmentChart readings={chartReadings} range={chartRange} />
        </>}

        {isHistoricalPage && <>
          <section className="page-heading"><div><span className="eyebrow">Africa/Kigali time</span><h1>{page}</h1></div>
            <label className="period-filter">Period type
              <select value={aggregatePeriod} onChange={event => setAggregatePeriod(event.target.value as 'DAILY' | 'HOURLY')}>
                <option value="DAILY">Daily averages</option><option value="HOURLY">Hourly averages</option>
              </select>
            </label>
          </section>
          <Calendar monthKey={monthKey} setMonthKey={setMonthKey} selectedDate={selectedDate} setSelectedDate={date => { setSelectedDate(date); setSelectedHour(null) }} summaries={byDay} />
          <section className="day-overview">
            <header><div><span className="eyebrow">Selected day · Africa/Kigali</span><h3>{selectedDate}</h3>
              <p className="day-context">{facility.name} · {selectedDeviceName} · {selectedBatchName}</p></div>
              {selectedDate === todayKey && <span className="live-pill">TODAY · UPDATING</span>}
            </header>
            {!dayAllowed || !selectedSummary ? <div className="empty-state">No monitoring data was recorded on this date.</div> :
              <div className="day-summary">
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
                const summary = byHour.get(hour)
                const live = selectedDate === todayKey && hour === currentHour
                return <tr key={hour} className={`${summary ? 'has-data' : 'no-hour-data'} ${live ? 'current-hour' : ''} ${selectedHour === hour ? 'selected-hour' : ''}`}>
                  <td><button disabled={!summary} onClick={() => openHour(hour)}>{String(hour).padStart(2, '0')}:00–{String(hour).padStart(2, '0')}:59 {live && <span className="live-pill">LIVE</span>}</button></td>
                  {summary ? <>
                    <td>{summary.averageAirTemperature?.toFixed(1) ?? '—'} °C</td>
                    <td>{summary.minAirTemperature?.toFixed(1) ?? '—'} / {summary.maxAirTemperature?.toFixed(1) ?? '—'}</td>
                    <td>{summary.averageHumidity?.toFixed(1) ?? '—'}%</td>
                    <td>{summary.minHumidity?.toFixed(1) ?? '—'} / {summary.maxHumidity?.toFixed(1) ?? '—'}</td>
                    <td>{summary.readingCount}</td>
                  </> : <td colSpan={5}>No data</td>}
                </tr>
              })}</tbody>
            </table></div>
          </section>
          <AggregateTrendChart title={aggregatePeriod === 'DAILY' ? `${formatKigaliMonth(monthKey + '-01')} · daily averages` : `${selectedDate} · hourly averages`}
            points={aggregatePeriod === 'DAILY' ? dailyChartPoints : hourlyChartPoints} />
          {selectedHour !== null && <section className="hour-detail">
            <header><div><span className="eyebrow">Underlying raw ESP32 readings</span><h3>{selectedDate} · {String(selectedHour).padStart(2, '0')}:00–{String(selectedHour).padStart(2, '0')}:59</h3></div>
              {selectedDate === todayKey && selectedHour === currentHour && <span className="live-pill">LIVE</span>}
            </header>
            <EnvironmentChart readings={hourReadings} range="Selected hour raw readings" title="Raw readings for selected hour" />
            {hourReadings.length ? <div className="raw-table-wrap"><table className="raw-table">
              <thead><tr><th>Measured at · Kigali</th><th>Air temperature</th><th>Relative humidity</th><th>Sensor</th><th>Wi-Fi RSSI</th></tr></thead>
              <tbody>{hourReadings.map(reading => <tr key={reading.id}>
                <td>{formatKigaliTime(reading.measured_at)}</td><td>{reading.air_temperature_c?.toFixed(2) ?? '—'} °C</td>
                <td>{reading.relative_humidity_percent?.toFixed(2) ?? '—'}%</td><td>{reading.sensor_status}</td>
                <td>{reading.wifi_rssi_dbm ?? '—'}{reading.wifi_rssi_dbm !== null ? ' dBm' : ''}</td>
              </tr>)}</tbody>
            </table></div> : <div className="empty-state">No raw sensor readings are available for this hour.</div>}
          </section>}
        </>}

        {page === 'Devices' && <DevicesPage devices={devices} />}
        {page === 'Storage batches' && <BatchesPage batches={batches} />}
        {page === 'Notifications' && <NotificationsPage stale={isStale} latest={latest} realtimeState={realtimeState} staleMinutes={staleMinutes} />}
        {page === 'Settings' && <SettingsPage facility={facility} staleMinutes={staleMinutes} onChange={minutes => {
          setStaleMinutes(minutes)
          localStorage.setItem('smartharvest-stale-minutes', String(minutes))
        }} />}
      </>}
    </main>
  </div>
}

function Calendar({ monthKey, setMonthKey, selectedDate, setSelectedDate, summaries }: {
  monthKey: string
  setMonthKey: (value: string) => void
  selectedDate: string
  setSelectedDate: (value: string) => void
  summaries: Map<string, PeriodSummary>
}) {
  const today = dateKeyInKigali(new Date())
  const days = monthGridDays(monthKey)
  const shownMonth = monthKey.slice(0, 7)
  const moveMonth = (delta: number) => {
    const next = shiftMonth(monthKey, delta)
    const [year, month] = next.split('-').map(Number)
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const selectedDay = Number(selectedDate.slice(-2))
    setMonthKey(next)
    setSelectedDate(`${next}-${String(Math.min(selectedDay, daysInMonth)).padStart(2, '0')}`)
  }
  return <article className="calendar-card">
    <header className="calendar-header">
      <div><span className="eyebrow">Persistent daily aggregates</span><h3>{formatKigaliMonth(monthKey + '-01')}</h3></div>
      <div className="calendar-actions">
        <button aria-label="Previous month" onClick={() => moveMonth(-1)}><ChevronLeft size={17} /></button>
        <button className="today" onClick={() => { setMonthKey(today.slice(0, 7)); setSelectedDate(today) }}>Today</button>
        <button aria-label="Next month" onClick={() => moveMonth(1)}><ChevronRight size={17} /></button>
      </div>
    </header>
    <div className="weekday-row">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => <span key={day}>{day}</span>)}</div>
    <div className="calendar-grid">{days.map(day => {
      const summary = summaries.get(day)
      return <button key={day} className={`day-cell ${day.slice(0, 7) !== shownMonth ? 'muted' : ''} ${day === today ? 'today-cell' : ''} ${day === selectedDate ? 'selected-day' : ''} ${summary ? 'has-day-data' : ''}`}
        aria-label={`${day}${summary ? `, ${summary.readingCount} readings` : ', no data'}`}
        onClick={() => { setSelectedDate(day); if (day.slice(0, 7) !== monthKey) setMonthKey(day.slice(0, 7)) }}>
        <span className="day-number">{Number(day.slice(-2))}</span>
        {summary ? <><small>T <b>{summary.averageAirTemperature?.toFixed(1) ?? '—'}°</b></small>
          <small>H <b>{summary.averageHumidity?.toFixed(0) ?? '—'}%</b></small>
          <em>{summary.readingCount} readings</em></> : <small className="no-data">No data</small>}
      </button>
    })}</div>
  </article>
}

function DevicesPage({ devices }: { devices: Device[] }) {
  return <><section className="page-heading"><div><span className="eyebrow">Hardware</span><h1>Devices</h1></div></section>
    <div className="table-card">{devices.length ? <table><thead><tr><th>Device</th><th>Type</th><th>Status</th><th>Firmware</th><th>Last seen</th><th>Active</th></tr></thead>
      <tbody>{devices.map(device => <tr key={device.id}><td><strong>{device.device_name}</strong><small>{device.device_id}</small></td>
        <td>{device.device_type}</td><td><span className={`table-status ${device.device_status.toLowerCase()}`}>{device.device_status}</span></td>
        <td>{device.firmware_version ?? '—'}</td><td>{formatKigaliTime(device.last_seen_at)}</td><td>{device.is_active ? 'Active' : 'Inactive'}</td></tr>)}</tbody>
    </table> : <div className="empty-state">No devices registered for this facility.</div>}</div></>
}

function BatchesPage({ batches }: { batches: Batch[] }) {
  return <><section className="page-heading"><div><span className="eyebrow">Inventory</span><h1>Storage batches</h1></div></section>
    <div className="batch-grid">{batches.length ? batches.map(batch => <article key={batch.id} className="batch-card">
      <span>{batch.crop_type}</span><h3>{batch.batch_name}</h3><strong>{batch.quantity_kg?.toLocaleString() ?? '—'} <small>kg</small></strong><em>{batch.batch_status}</em>
    </article>) : <div className="empty-state">No storage batches available for this facility.</div>}</div></>
}

function NotificationsPage({ stale, latest, realtimeState, staleMinutes }: {
  stale: boolean; latest: SensorReading | null; realtimeState: string; staleMinutes: number
}) {
  const alerts: Array<{ title: string; message: string; icon: React.ReactNode }> = []
  if (stale) alerts.push({
    title: latest ? 'No recent sensor readings received' : 'No sensor readings available yet',
    message: latest ? `Most recent measurement: ${formatKigaliTime(latest.measured_at)}. Stale after ${staleMinutes} minutes.` : 'Waiting for the first device measurement.',
    icon: <Radio size={20} />,
  })
  if (latest && latest.sensor_status !== 'OK') alerts.push({
    title: 'Sensor status needs attention', message: `Latest sensor status: ${latest.sensor_status}.`, icon: <Thermometer size={20} />,
  })
  if (realtimeState !== 'SUBSCRIBED') alerts.push({
    title: 'Live connection needs attention', message: `Realtime status: ${realtimeState}.`, icon: <Cloud size={20} />,
  })
  return <><section className="page-heading"><div><span className="eyebrow">Alerts</span><h1>Notifications</h1></div></section>
    <div className="notification-list">{alerts.length ? alerts.map(alert => <article key={alert.title}>{alert.icon}<div><strong>{alert.title}</strong><p>{alert.message}</p></div></article>) : <div className="empty-state">No active notifications.</div>}</div></>
}

function SettingsPage({ facility, staleMinutes, onChange }: { facility: Facility | null; staleMinutes: number; onChange: (minutes: number) => void }) {
  return <><section className="page-heading"><div><span className="eyebrow">Configuration</span><h1>Facility settings</h1></div></section>
    <section className="settings-card">
      <label>Facility name<input value={facility?.name ?? ''} readOnly /></label>
      <label>Location<input value={facility?.location ?? ''} readOnly /></label>
      <label>Stale sensor warning after<select value={staleMinutes} onChange={event => onChange(Number(event.target.value))}>
        {[5, 15, 30, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
      </select></label>
      <p>Facility details are read-only here; update permissions remain enforced by Supabase RLS.</p>
    </section></>
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!supabase) { setReady(true); return }
    let active = true
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) console.error('Unable to restore the Supabase session:', error.message)
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession))
    return () => { active = false; data.subscription.unsubscribe() }
  }, [])
  if (!ready) return <div className="boot-state"><span />Loading SmartHarvest 360…</div>
  if (!supabase) return <main className="login-page"><section className="login-card"><h1>Configuration required</h1>
    <p>Configure SUPABASE_URL and SUPABASE_ANON_KEY in the local environment to connect the application.</p></section></main>
  if (!session) return <Login />
  return <AppDashboard session={session} />
}

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
