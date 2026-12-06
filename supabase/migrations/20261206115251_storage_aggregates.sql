-- SmartHarvest 360: persistent hourly and daily sensor averages.
-- Period boundaries are local calendar boundaries in Africa/Kigali,
-- converted to TIMESTAMPTZ before storage.

BEGIN;

-- Pause raw inserts for the backfill/trigger swap so no reading can land
-- between the historical aggregation snapshot and trigger installation.
LOCK TABLE public.storage_readings IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE IF NOT EXISTS public.storage_averages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id TEXT NOT NULL REFERENCES public.devices(device_id) ON DELETE RESTRICT,
  facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE RESTRICT,
  batch_id UUID,
  batch_key UUID GENERATED ALWAYS AS (
    COALESCE(batch_id, '00000000-0000-0000-0000-000000000000'::UUID)
  ) STORED,
  period_type TEXT NOT NULL CHECK (period_type IN ('HOURLY', 'DAILY')),
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  reading_count BIGINT NOT NULL DEFAULT 0,

  avg_air_temperature_c NUMERIC(8,3),
  min_air_temperature_c NUMERIC(8,3),
  max_air_temperature_c NUMERIC(8,3),
  avg_relative_humidity_percent NUMERIC(8,3),
  min_relative_humidity_percent NUMERIC(8,3),
  max_relative_humidity_percent NUMERIC(8,3),
  avg_grain_temperature_c NUMERIC(8,3),
  min_grain_temperature_c NUMERIC(8,3),
  max_grain_temperature_c NUMERIC(8,3),
  avg_grain_moisture_percent NUMERIC(8,3),
  min_grain_moisture_percent NUMERIC(8,3),
  max_grain_moisture_percent NUMERIC(8,3),

  air_temperature_sum NUMERIC(16,4) NOT NULL DEFAULT 0,
  air_temperature_count BIGINT NOT NULL DEFAULT 0,
  relative_humidity_sum NUMERIC(16,4) NOT NULL DEFAULT 0,
  relative_humidity_count BIGINT NOT NULL DEFAULT 0,
  grain_temperature_sum NUMERIC(16,4) NOT NULL DEFAULT 0,
  grain_temperature_count BIGINT NOT NULL DEFAULT 0,
  grain_moisture_sum NUMERIC(16,4) NOT NULL DEFAULT 0,
  grain_moisture_count BIGINT NOT NULL DEFAULT 0,
  aggregated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT storage_averages_valid_period CHECK (period_end > period_start),
  CONSTRAINT storage_averages_batch_facility_fk
    FOREIGN KEY (batch_id, facility_id)
    REFERENCES public.storage_batches(id, facility_id),
  CONSTRAINT storage_averages_unique_period
    UNIQUE (device_id, facility_id, batch_key, period_type, period_start)
);

CREATE INDEX IF NOT EXISTS idx_storage_averages_facility_period
  ON public.storage_averages (facility_id, period_type, period_start DESC);
CREATE INDEX IF NOT EXISTS idx_storage_averages_device_period
  ON public.storage_averages (device_id, period_type, period_start DESC);
CREATE INDEX IF NOT EXISTS idx_storage_averages_batch_period
  ON public.storage_averages (batch_id, period_type, period_start DESC);

-- Rebuild both period types from existing raw readings. Safe to rerun.
WITH bucketed AS (
  SELECT r.*,
    date_trunc('hour', r.measured_at AT TIME ZONE 'Africa/Kigali') AS hour_local,
    date_trunc('day', r.measured_at AT TIME ZONE 'Africa/Kigali') AS day_local
  FROM public.storage_readings AS r
),
period_rows AS (
  SELECT device_id, facility_id, batch_id, 'HOURLY'::TEXT AS period_type,
    hour_local AS local_start, INTERVAL '1 hour' AS period_duration,
    air_temperature_c, relative_humidity_percent, grain_temperature_c, grain_moisture_percent
  FROM bucketed
  UNION ALL
  SELECT device_id, facility_id, batch_id, 'DAILY'::TEXT AS period_type,
    day_local AS local_start, INTERVAL '1 day' AS period_duration,
    air_temperature_c, relative_humidity_percent, grain_temperature_c, grain_moisture_percent
  FROM bucketed
),
grouped AS (
  SELECT device_id, facility_id, batch_id, period_type, local_start, period_duration,
    COUNT(*) AS reading_count,
    COALESCE(SUM(air_temperature_c), 0) AS air_temperature_sum,
    COUNT(air_temperature_c) AS air_temperature_count,
    AVG(air_temperature_c) AS avg_air_temperature_c,
    MIN(air_temperature_c) AS min_air_temperature_c,
    MAX(air_temperature_c) AS max_air_temperature_c,
    COALESCE(SUM(relative_humidity_percent), 0) AS relative_humidity_sum,
    COUNT(relative_humidity_percent) AS relative_humidity_count,
    AVG(relative_humidity_percent) AS avg_relative_humidity_percent,
    MIN(relative_humidity_percent) AS min_relative_humidity_percent,
    MAX(relative_humidity_percent) AS max_relative_humidity_percent,
    COALESCE(SUM(grain_temperature_c), 0) AS grain_temperature_sum,
    COUNT(grain_temperature_c) AS grain_temperature_count,
    AVG(grain_temperature_c) AS avg_grain_temperature_c,
    MIN(grain_temperature_c) AS min_grain_temperature_c,
    MAX(grain_temperature_c) AS max_grain_temperature_c,
    COALESCE(SUM(grain_moisture_percent), 0) AS grain_moisture_sum,
    COUNT(grain_moisture_percent) AS grain_moisture_count,
    AVG(grain_moisture_percent) AS avg_grain_moisture_percent,
    MIN(grain_moisture_percent) AS min_grain_moisture_percent,
    MAX(grain_moisture_percent) AS max_grain_moisture_percent
  FROM period_rows
  GROUP BY device_id, facility_id, batch_id, period_type, local_start, period_duration
)
INSERT INTO public.storage_averages (
  device_id, facility_id, batch_id, period_type, period_start, period_end, reading_count,
  air_temperature_sum, air_temperature_count, avg_air_temperature_c, min_air_temperature_c, max_air_temperature_c,
  relative_humidity_sum, relative_humidity_count, avg_relative_humidity_percent, min_relative_humidity_percent, max_relative_humidity_percent,
  grain_temperature_sum, grain_temperature_count, avg_grain_temperature_c, min_grain_temperature_c, max_grain_temperature_c,
  grain_moisture_sum, grain_moisture_count, avg_grain_moisture_percent, min_grain_moisture_percent, max_grain_moisture_percent,
  aggregated_at
)
SELECT device_id, facility_id, batch_id, period_type,
  local_start AT TIME ZONE 'Africa/Kigali',
  (local_start + period_duration) AT TIME ZONE 'Africa/Kigali',
  reading_count,
  air_temperature_sum, air_temperature_count, avg_air_temperature_c, min_air_temperature_c, max_air_temperature_c,
  relative_humidity_sum, relative_humidity_count, avg_relative_humidity_percent, min_relative_humidity_percent, max_relative_humidity_percent,
  grain_temperature_sum, grain_temperature_count, avg_grain_temperature_c, min_grain_temperature_c, max_grain_temperature_c,
  grain_moisture_sum, grain_moisture_count, avg_grain_moisture_percent, min_grain_moisture_percent, max_grain_moisture_percent,
  NOW()
FROM grouped
ON CONFLICT ON CONSTRAINT storage_averages_unique_period DO UPDATE SET
  period_end = EXCLUDED.period_end,
  reading_count = EXCLUDED.reading_count,
  air_temperature_sum = EXCLUDED.air_temperature_sum,
  air_temperature_count = EXCLUDED.air_temperature_count,
  avg_air_temperature_c = EXCLUDED.avg_air_temperature_c,
  min_air_temperature_c = EXCLUDED.min_air_temperature_c,
  max_air_temperature_c = EXCLUDED.max_air_temperature_c,
  relative_humidity_sum = EXCLUDED.relative_humidity_sum,
  relative_humidity_count = EXCLUDED.relative_humidity_count,
  avg_relative_humidity_percent = EXCLUDED.avg_relative_humidity_percent,
  min_relative_humidity_percent = EXCLUDED.min_relative_humidity_percent,
  max_relative_humidity_percent = EXCLUDED.max_relative_humidity_percent,
  grain_temperature_sum = EXCLUDED.grain_temperature_sum,
  grain_temperature_count = EXCLUDED.grain_temperature_count,
  avg_grain_temperature_c = EXCLUDED.avg_grain_temperature_c,
  min_grain_temperature_c = EXCLUDED.min_grain_temperature_c,
  max_grain_temperature_c = EXCLUDED.max_grain_temperature_c,
  grain_moisture_sum = EXCLUDED.grain_moisture_sum,
  grain_moisture_count = EXCLUDED.grain_moisture_count,
  avg_grain_moisture_percent = EXCLUDED.avg_grain_moisture_percent,
  min_grain_moisture_percent = EXCLUDED.min_grain_moisture_percent,
  max_grain_moisture_percent = EXCLUDED.max_grain_moisture_percent,
  aggregated_at = NOW();

CREATE OR REPLACE FUNCTION public.aggregate_storage_reading()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hour_local TIMESTAMP;
  v_day_local TIMESTAMP;
BEGIN
  v_hour_local := date_trunc('hour', NEW.measured_at AT TIME ZONE 'Africa/Kigali');
  v_day_local := date_trunc('day', NEW.measured_at AT TIME ZONE 'Africa/Kigali');

  INSERT INTO public.storage_averages (
    device_id, facility_id, batch_id, period_type, period_start, period_end, reading_count,
    air_temperature_sum, air_temperature_count, avg_air_temperature_c, min_air_temperature_c, max_air_temperature_c,
    relative_humidity_sum, relative_humidity_count, avg_relative_humidity_percent, min_relative_humidity_percent, max_relative_humidity_percent,
    grain_temperature_sum, grain_temperature_count, avg_grain_temperature_c, min_grain_temperature_c, max_grain_temperature_c,
    grain_moisture_sum, grain_moisture_count, avg_grain_moisture_percent, min_grain_moisture_percent, max_grain_moisture_percent,
    aggregated_at
  )
  SELECT NEW.device_id, NEW.facility_id, NEW.batch_id, bucket.period_type,
    bucket.local_start AT TIME ZONE 'Africa/Kigali',
    (bucket.local_start + bucket.duration) AT TIME ZONE 'Africa/Kigali',
    1,
    COALESCE(NEW.air_temperature_c, 0), CASE WHEN NEW.air_temperature_c IS NULL THEN 0 ELSE 1 END,
    NEW.air_temperature_c, NEW.air_temperature_c, NEW.air_temperature_c,
    COALESCE(NEW.relative_humidity_percent, 0), CASE WHEN NEW.relative_humidity_percent IS NULL THEN 0 ELSE 1 END,
    NEW.relative_humidity_percent, NEW.relative_humidity_percent, NEW.relative_humidity_percent,
    COALESCE(NEW.grain_temperature_c, 0), CASE WHEN NEW.grain_temperature_c IS NULL THEN 0 ELSE 1 END,
    NEW.grain_temperature_c, NEW.grain_temperature_c, NEW.grain_temperature_c,
    COALESCE(NEW.grain_moisture_percent, 0), CASE WHEN NEW.grain_moisture_percent IS NULL THEN 0 ELSE 1 END,
    NEW.grain_moisture_percent, NEW.grain_moisture_percent, NEW.grain_moisture_percent,
    NOW()
  FROM (VALUES
    ('HOURLY'::TEXT, v_hour_local, INTERVAL '1 hour'),
    ('DAILY'::TEXT, v_day_local, INTERVAL '1 day')
  ) AS bucket(period_type, local_start, duration)
  ON CONFLICT ON CONSTRAINT storage_averages_unique_period DO UPDATE SET
    reading_count = public.storage_averages.reading_count + 1,

    air_temperature_sum = public.storage_averages.air_temperature_sum + EXCLUDED.air_temperature_sum,
    air_temperature_count = public.storage_averages.air_temperature_count + EXCLUDED.air_temperature_count,
    avg_air_temperature_c =
      (public.storage_averages.air_temperature_sum + EXCLUDED.air_temperature_sum)
      / NULLIF(public.storage_averages.air_temperature_count + EXCLUDED.air_temperature_count, 0),
    min_air_temperature_c = CASE
      WHEN EXCLUDED.air_temperature_count = 0 THEN public.storage_averages.min_air_temperature_c
      WHEN public.storage_averages.min_air_temperature_c IS NULL THEN EXCLUDED.min_air_temperature_c
      ELSE LEAST(public.storage_averages.min_air_temperature_c, EXCLUDED.min_air_temperature_c)
    END,
    max_air_temperature_c = CASE
      WHEN EXCLUDED.air_temperature_count = 0 THEN public.storage_averages.max_air_temperature_c
      WHEN public.storage_averages.max_air_temperature_c IS NULL THEN EXCLUDED.max_air_temperature_c
      ELSE GREATEST(public.storage_averages.max_air_temperature_c, EXCLUDED.max_air_temperature_c)
    END,

    relative_humidity_sum = public.storage_averages.relative_humidity_sum + EXCLUDED.relative_humidity_sum,
    relative_humidity_count = public.storage_averages.relative_humidity_count + EXCLUDED.relative_humidity_count,
    avg_relative_humidity_percent =
      (public.storage_averages.relative_humidity_sum + EXCLUDED.relative_humidity_sum)
      / NULLIF(public.storage_averages.relative_humidity_count + EXCLUDED.relative_humidity_count, 0),
    min_relative_humidity_percent = CASE
      WHEN EXCLUDED.relative_humidity_count = 0 THEN public.storage_averages.min_relative_humidity_percent
      WHEN public.storage_averages.min_relative_humidity_percent IS NULL THEN EXCLUDED.min_relative_humidity_percent
      ELSE LEAST(public.storage_averages.min_relative_humidity_percent, EXCLUDED.min_relative_humidity_percent)
    END,
    max_relative_humidity_percent = CASE
      WHEN EXCLUDED.relative_humidity_count = 0 THEN public.storage_averages.max_relative_humidity_percent
      WHEN public.storage_averages.max_relative_humidity_percent IS NULL THEN EXCLUDED.max_relative_humidity_percent
      ELSE GREATEST(public.storage_averages.max_relative_humidity_percent, EXCLUDED.max_relative_humidity_percent)
    END,

    grain_temperature_sum = public.storage_averages.grain_temperature_sum + EXCLUDED.grain_temperature_sum,
    grain_temperature_count = public.storage_averages.grain_temperature_count + EXCLUDED.grain_temperature_count,
    avg_grain_temperature_c =
      (public.storage_averages.grain_temperature_sum + EXCLUDED.grain_temperature_sum)
      / NULLIF(public.storage_averages.grain_temperature_count + EXCLUDED.grain_temperature_count, 0),
    min_grain_temperature_c = CASE
      WHEN EXCLUDED.grain_temperature_count = 0 THEN public.storage_averages.min_grain_temperature_c
      WHEN public.storage_averages.min_grain_temperature_c IS NULL THEN EXCLUDED.min_grain_temperature_c
      ELSE LEAST(public.storage_averages.min_grain_temperature_c, EXCLUDED.min_grain_temperature_c)
    END,
    max_grain_temperature_c = CASE
      WHEN EXCLUDED.grain_temperature_count = 0 THEN public.storage_averages.max_grain_temperature_c
      WHEN public.storage_averages.max_grain_temperature_c IS NULL THEN EXCLUDED.max_grain_temperature_c
      ELSE GREATEST(public.storage_averages.max_grain_temperature_c, EXCLUDED.max_grain_temperature_c)
    END,

    grain_moisture_sum = public.storage_averages.grain_moisture_sum + EXCLUDED.grain_moisture_sum,
    grain_moisture_count = public.storage_averages.grain_moisture_count + EXCLUDED.grain_moisture_count,
    avg_grain_moisture_percent =
      (public.storage_averages.grain_moisture_sum + EXCLUDED.grain_moisture_sum)
      / NULLIF(public.storage_averages.grain_moisture_count + EXCLUDED.grain_moisture_count, 0),
    min_grain_moisture_percent = CASE
      WHEN EXCLUDED.grain_moisture_count = 0 THEN public.storage_averages.min_grain_moisture_percent
      WHEN public.storage_averages.min_grain_moisture_percent IS NULL THEN EXCLUDED.min_grain_moisture_percent
      ELSE LEAST(public.storage_averages.min_grain_moisture_percent, EXCLUDED.min_grain_moisture_percent)
    END,
    max_grain_moisture_percent = CASE
      WHEN EXCLUDED.grain_moisture_count = 0 THEN public.storage_averages.max_grain_moisture_percent
      WHEN public.storage_averages.max_grain_moisture_percent IS NULL THEN EXCLUDED.max_grain_moisture_percent
      ELSE GREATEST(public.storage_averages.max_grain_moisture_percent, EXCLUDED.max_grain_moisture_percent)
    END,
    aggregated_at = NOW();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_aggregate_storage_reading ON public.storage_readings;
CREATE TRIGGER trg_aggregate_storage_reading
AFTER INSERT ON public.storage_readings
FOR EACH ROW EXECUTE FUNCTION public.aggregate_storage_reading();

ALTER TABLE public.storage_averages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members can view facility averages" ON public.storage_averages;
CREATE POLICY "Members can view facility averages"
  ON public.storage_averages FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.facility_members AS fm
    WHERE fm.facility_id = storage_averages.facility_id
      AND fm.user_id = (SELECT auth.uid())
  ));

REVOKE ALL ON public.storage_averages FROM anon, authenticated;
GRANT SELECT ON public.storage_averages TO authenticated;
GRANT ALL ON public.storage_averages TO service_role;
REVOKE ALL ON FUNCTION public.aggregate_storage_reading() FROM PUBLIC, anon, authenticated;

-- Supabase Realtime subscriptions require explicit publication membership.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'storage_readings'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.storage_readings;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'storage_averages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.storage_averages;
    END IF;
  END IF;
END $$;

COMMIT;
