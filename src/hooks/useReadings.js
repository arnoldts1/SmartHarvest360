import { useCallback, useEffect, useState } from "react";
import { supabase } from "../services/supabase.js";
import { describeError } from "../services/dataService.js";
import { readReadings } from "../services/monitoringService.js";

const normalize = (row) => ({
  ...row,
  air_temperature_c: row.air_temperature_c === null ? null : Number(row.air_temperature_c),
  relative_humidity_percent: row.relative_humidity_percent === null ? null : Number(row.relative_humidity_percent),
  grain_temperature_c: row.grain_temperature_c === null ? null : Number(row.grain_temperature_c),
  grain_moisture_percent: row.grain_moisture_percent === null ? null : Number(row.grain_moisture_percent)
});

export function useReadings({ facilityId, deviceId, batchId, from, to, limit = 1200, realtime = true }) {
  const [readings, setReadings] = useState([]);
  const [latest, setLatest] = useState(null);
  const [loading, setLoading] = useState(Boolean(facilityId));
  const [error, setError] = useState("");
  const [realtimeState, setRealtimeState] = useState("CONNECTING");
  const [version, setVersion] = useState(0);

  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    let cancelled = false;
    if (!supabase || !facilityId) {
      setReadings([]);
      setLatest(null);
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    const filters = { facilityId, deviceId, batchId };
    Promise.all([
      readReadings(supabase, filters, from, to, { limit }),
      readReadings(supabase, { facilityId, deviceId, batchId }, undefined, undefined, { descending: true, limit: 1 })
    ])
      .then(([windowRows, latestRows]) => {
        if (cancelled) return;
        setReadings(windowRows);
        setLatest(latestRows[0] ?? null);
        setError("");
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
  }, [facilityId, deviceId, batchId, from, to, limit, version]);

  useEffect(() => {
    if (!realtime || !supabase || !facilityId) return undefined;
    const channel = supabase
      .channel(`readings-${facilityId}-${deviceId || "all"}-${batchId || "all"}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "storage_readings", filter: `facility_id=eq.${facilityId}` },
        (payload) => {
          const row = normalize(payload.new);
          if (deviceId && row.device_id !== deviceId) return;
          if (batchId && row.batch_id !== batchId) return;
          const measured = Date.parse(row.measured_at);
          if (from && measured < Date.parse(from)) return;
          if (to && measured >= Date.parse(to)) return;
          setReadings((current) =>
            current.some((item) => item.id === row.id)
              ? current
              : [...current, row].sort((a, b) => Date.parse(a.measured_at) - Date.parse(b.measured_at)).slice(-limit)
          );
          setLatest((current) => (!current || measured >= Date.parse(current.measured_at) ? row : current));
        }
      )
      .subscribe((status) => setRealtimeState(status));
    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [facilityId, deviceId, batchId, realtime, from, to, limit]);

  return { readings, latest, loading, error, realtimeState, reload };
}
