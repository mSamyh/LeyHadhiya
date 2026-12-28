-- ============================================================================
-- LeyHadhiya SMS Flows & Smart Match Audit Remediation (All 26 Findings)
-- ============================================================================

-- 1. C-01: Provision WELLNESS_CRON_SECRET in private.app_secrets (never hardcoded)
INSERT INTO private.app_secrets (name, value)
VALUES ('WELLNESS_CRON_SECRET', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (name) DO NOTHING;

-- 2. M-10: Cron job heartbeats table for observability
CREATE TABLE IF NOT EXISTS public.cron_job_heartbeats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name text NOT NULL,
  status text NOT NULL DEFAULT 'ok',
  pg_net_request_id bigint,
  details jsonb DEFAULT '{}'::jsonb,
  ran_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cron_job_heartbeats_job_ran
  ON public.cron_job_heartbeats (job_name, ran_at DESC);

ALTER TABLE public.cron_job_heartbeats ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'cron_job_heartbeats' AND policyname = 'Admins can view cron heartbeats'
  ) THEN
    CREATE POLICY "Admins can view cron heartbeats"
      ON public.cron_job_heartbeats
      FOR SELECT
      TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.user_roles
          WHERE user_id = auth.uid() AND role = 'admin'
        )
      );
  END IF;
END $$;

-- 3. C-01, M-08, L-06: Per-donor per-day deduplication on donor_wellness_logs (sent only; failed remains retryable)
ALTER TABLE public.donor_wellness_logs
  ADD COLUMN IF NOT EXISTS for_available_date date,
  ADD COLUMN IF NOT EXISTS sent_date_mvt date;

UPDATE public.donor_wellness_logs
SET sent_date_mvt = (COALESCE(sent_at, created_at, now()) AT TIME ZONE 'Indian/Maldives')::date
WHERE sent_date_mvt IS NULL;

CREATE OR REPLACE FUNCTION public.set_wellness_log_sent_date_mvt()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.sent_date_mvt := (COALESCE(NEW.sent_at, now()) AT TIME ZONE 'Indian/Maldives')::date;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_wellness_log_sent_date_mvt ON public.donor_wellness_logs;
CREATE TRIGGER trg_set_wellness_log_sent_date_mvt
  BEFORE INSERT OR UPDATE OF sent_at ON public.donor_wellness_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_wellness_log_sent_date_mvt();

-- Remove historical duplicate sent rows on same day (keep earliest) before creating unique index
DELETE FROM public.donor_wellness_logs a
USING public.donor_wellness_logs b
WHERE a.status = 'sent'
  AND b.status = 'sent'
  AND a.donor_id = b.donor_id
  AND a.notification_type = b.notification_type
  AND a.sent_date_mvt = b.sent_date_mvt
  AND a.id > b.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_donor_wellness_logs_daily_sent_dedupe
  ON public.donor_wellness_logs (donor_id, notification_type, sent_date_mvt)
  WHERE status = 'sent';

CREATE UNIQUE INDEX IF NOT EXISTS idx_donor_wellness_logs_avail_date_dedupe
  ON public.donor_wellness_logs (donor_id, notification_type, for_available_date)
  WHERE status = 'sent' AND for_available_date IS NOT NULL;

-- 4. L-05: Shared immutable location normalizer (strips apostrophes, trims, lowercases)
CREATE OR REPLACE FUNCTION public.normalize_location_name(val text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(lower(trim(COALESCE(val, ''))), '[''’`]+', '', 'g');
$$;

-- 5. H-05, H-03: Add structured location & SMS dispatch tracking to blood_requests
ALTER TABLE public.blood_requests
  ADD COLUMN IF NOT EXISTS atoll text,
  ADD COLUMN IF NOT EXISTS island text,
  ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospital_names(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sms_dispatched_at timestamptz,
  ADD COLUMN IF NOT EXISTS sms_dispatch_error text;

-- Backfill existing blood_requests from hospital_names
UPDATE public.blood_requests br
SET
  hospital_id = COALESCE(br.hospital_id, hn.id),
  atoll = COALESCE(br.atoll, hn.atoll),
  island = COALESCE(br.island, hn.island)
FROM public.hospital_names hn
WHERE public.normalize_location_name(br.hospital_name) = public.normalize_location_name(hn.name)
  AND (br.atoll IS NULL OR br.island IS NULL OR br.hospital_id IS NULL);

-- 6. M-03, L-04: Link sms_logs with batch_id & provider_message_id
ALTER TABLE public.sms_logs
  ADD COLUMN IF NOT EXISTS batch_id uuid,
  ADD COLUMN IF NOT EXISTS provider_message_id text;

CREATE INDEX IF NOT EXISTS idx_sms_logs_blood_request_id ON public.sms_logs (blood_request_id);
CREATE INDEX IF NOT EXISTS idx_sms_logs_batch_id ON public.sms_logs (batch_id);

-- 7. H-06, M-09, L-02: Track unavailable_reason, status_changed_at, and keep is_available synced
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS unavailable_reason text,
  ADD COLUMN IF NOT EXISTS status_changed_at timestamptz;

UPDATE public.profiles
SET status_changed_at = COALESCE(updated_at, created_at, now())
WHERE status_changed_at IS NULL;

-- Backfill unavailable_reason for existing unavailable donors
UPDATE public.profiles
SET unavailable_reason = CASE
  WHEN available_date IS NOT NULL
    AND unavailable_until IS NULL
    AND (status_note IS NULL OR trim(status_note) = '')
    THEN 'donation_cooldown'
  ELSE 'manual'
END
WHERE availability_status = 'unavailable'
  AND unavailable_reason IS NULL;

-- Update check_availability_date() to use Maldives time, inclusive 90-day boundary, and set unavailable_reason
CREATE OR REPLACE FUNCTION public.check_availability_date()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Indian/Maldives')::date;
  days_since_donation integer;
BEGIN
  IF NEW.last_donation_date IS NOT NULL THEN
    days_since_donation := v_today - NEW.last_donation_date;
    NEW.available_date := NEW.last_donation_date + INTERVAL '90 days';

    IF TG_OP = 'UPDATE' THEN
      -- Manual status change in this same update — respect it
      IF OLD.availability_status IS DISTINCT FROM NEW.availability_status THEN
        IF NEW.availability_status = 'unavailable' AND NEW.unavailable_reason IS NULL THEN
          NEW.unavailable_reason := CASE WHEN days_since_donation < 90 THEN 'donation_cooldown' ELSE 'manual' END;
        ELSIF NEW.availability_status = 'available' THEN
          NEW.unavailable_reason := NULL;
        END IF;
        RETURN NEW;
      END IF;

      -- Preserve "reserved" (manual choice)
      IF OLD.availability_status = 'reserved' THEN
        RETURN NEW;
      END IF;

      -- Only re-evaluate availability when last_donation_date itself changes
      IF OLD.last_donation_date IS DISTINCT FROM NEW.last_donation_date THEN
        IF days_since_donation < 90 THEN
          NEW.availability_status := 'unavailable';
          NEW.unavailable_reason := 'donation_cooldown';
        ELSE
          NEW.availability_status := 'available';
          NEW.unavailable_reason := NULL;
        END IF;
      END IF;
    ELSIF TG_OP = 'INSERT' THEN
      IF days_since_donation < 90 THEN
        NEW.availability_status := 'unavailable';
        NEW.unavailable_reason := 'donation_cooldown';
      ELSE
        NEW.availability_status := 'available';
        NEW.unavailable_reason := NULL;
      END IF;
    END IF;
  ELSE
    NEW.available_date := NULL;
    IF TG_OP = 'INSERT' THEN
      NEW.availability_status := COALESCE(NEW.availability_status, 'available');
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- Update clear_status_metadata() to also maintain status_changed_at and is_available
CREATE OR REPLACE FUNCTION public.clear_status_metadata()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.status_changed_at := COALESCE(NEW.status_changed_at, now());
  ELSIF OLD.availability_status IS DISTINCT FROM NEW.availability_status THEN
    NEW.status_changed_at := now();
  END IF;

  -- Clear reserved_until when not reserved
  IF NEW.availability_status != 'reserved' THEN
    NEW.reserved_until := NULL;
  END IF;

  -- Clear status_note, unavailable_until, and unavailable_reason when not unavailable
  IF NEW.availability_status != 'unavailable' THEN
    NEW.status_note := NULL;
    NEW.unavailable_until := NULL;
    NEW.unavailable_reason := NULL;
  END IF;

  -- L-02: Keep legacy boolean is_available in sync with availability_status
  NEW.is_available := (NEW.availability_status = 'available');

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS clear_status_metadata_trigger ON public.profiles;
CREATE TRIGGER clear_status_metadata_trigger
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.clear_status_metadata();

-- H-06: One-time restore of overdue 90-day cooldown donors whose wait has ended
UPDATE public.profiles
SET
  availability_status = 'available',
  unavailable_reason = NULL,
  is_available = true
WHERE availability_status = 'unavailable'
  AND available_date IS NOT NULL
  AND available_date <= (now() AT TIME ZONE 'Indian/Maldives')::date
  AND unavailable_until IS NULL
  AND (status_note IS NULL OR trim(status_note) = '')
  AND COALESCE(unavailable_reason, 'donation_cooldown') != 'manual';

-- Sync is_available across all profiles (L-02)
UPDATE public.profiles
SET is_available = (availability_status = 'available')
WHERE is_available IS DISTINCT FROM (availability_status = 'available');

-- 8. H-07: Drop redundant legacy blood_requests notification trigger
DROP TRIGGER IF EXISTS notify_matching_donors_trigger ON public.blood_requests;

-- 9. H-04, M-11, L-05: Rewrite find_matching_donors to use blood_requests.atoll/island + hospital_names + Maldives-time <= 90 days
CREATE OR REPLACE FUNCTION public.find_matching_donors(p_request_id uuid, p_limit integer DEFAULT 25)
RETURNS TABLE(donor_id uuid, full_name text, blood_group text, district text, atoll text, island text, match_score integer, proximity_rank text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_request blood_requests%ROWTYPE;
  v_compatible_groups text[];
  v_target_atoll text;
  v_target_island text;
  v_cutoff_date date := ((now() AT TIME ZONE 'Indian/Maldives')::date - 90);
BEGIN
  SELECT * INTO v_request FROM blood_requests WHERE id = p_request_id;
  IF NOT FOUND THEN RETURN; END IF;

  -- Resolve target atoll/island from blood_requests -> hospital_names -> hospitals
  SELECT
    COALESCE(
      NULLIF(trim(v_request.atoll), ''),
      (SELECT hn.atoll FROM hospital_names hn WHERE hn.id = v_request.hospital_id LIMIT 1),
      (SELECT hn.atoll FROM hospital_names hn WHERE normalize_location_name(hn.name) = normalize_location_name(v_request.hospital_name) LIMIT 1),
      (SELECT h.atoll FROM hospitals h WHERE normalize_location_name(h.name) = normalize_location_name(v_request.hospital_name) LIMIT 1)
    ),
    COALESCE(
      NULLIF(trim(v_request.island), ''),
      (SELECT hn.island FROM hospital_names hn WHERE hn.id = v_request.hospital_id LIMIT 1),
      (SELECT hn.island FROM hospital_names hn WHERE normalize_location_name(hn.name) = normalize_location_name(v_request.hospital_name) LIMIT 1),
      (SELECT h.island FROM hospitals h WHERE normalize_location_name(h.name) = normalize_location_name(v_request.hospital_name) LIMIT 1)
    )
  INTO v_target_atoll, v_target_island;

  SELECT array_agg(bc.donor_blood_group)
  INTO v_compatible_groups
  FROM blood_compatibility bc
  WHERE bc.recipient_blood_group = v_request.blood_group;

  IF v_compatible_groups IS NULL THEN
    v_compatible_groups := ARRAY[v_request.blood_group];
  END IF;

  RETURN QUERY
  SELECT
    p.id AS donor_id,
    p.full_name,
    p.blood_group,
    p.district,
    p.atoll,
    p.island,
    (
      CASE WHEN p.blood_group = v_request.blood_group THEN 50 ELSE 25 END
      + CASE
          WHEN v_target_island IS NOT NULL AND p.island IS NOT NULL
            AND normalize_location_name(p.island) = normalize_location_name(v_target_island) THEN 30
          WHEN v_target_atoll IS NOT NULL AND p.atoll IS NOT NULL
            AND normalize_location_name(p.atoll) = normalize_location_name(v_target_atoll) THEN 15
          WHEN v_target_atoll IS NOT NULL AND p.district IS NOT NULL
            AND normalize_location_name(split_part(p.district, ' - ', 1)) = normalize_location_name(v_target_atoll) THEN 10
          ELSE 0
        END
      + LEAST(COALESCE((SELECT COUNT(*) FROM donation_history dh WHERE dh.donor_id = p.id), 0) * 2, 20)::int
    )::integer AS match_score,
    CASE
      WHEN v_target_island IS NOT NULL AND p.island IS NOT NULL
        AND normalize_location_name(p.island) = normalize_location_name(v_target_island) THEN 'same_island'
      WHEN v_target_atoll IS NOT NULL AND p.atoll IS NOT NULL
        AND normalize_location_name(p.atoll) = normalize_location_name(v_target_atoll) THEN 'same_atoll'
      WHEN v_target_atoll IS NOT NULL AND p.district IS NOT NULL
        AND normalize_location_name(split_part(p.district, ' - ', 1)) = normalize_location_name(v_target_atoll) THEN 'same_atoll'
      ELSE 'other'
    END AS proximity_rank
  FROM profiles p
  WHERE p.blood_group = ANY(v_compatible_groups)
    AND p.user_type IN ('donor', 'both')
    AND p.availability_status = 'available'
    AND p.id != COALESCE(v_request.requested_by, '00000000-0000-0000-0000-000000000000'::uuid)
    AND (
      p.last_donation_date IS NULL
      OR p.last_donation_date <= v_cutoff_date
    )
  ORDER BY match_score DESC, p.full_name
  LIMIT p_limit;
END;
$function$;

-- 10. L-01: Live preview count RPC for RequestBlood form
CREATE OR REPLACE FUNCTION public.preview_matching_donor_count(
  p_blood_group text,
  p_atoll text DEFAULT NULL,
  p_island text DEFAULT NULL
)
RETURNS TABLE(total_compatible integer, same_island integer, same_atoll integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_compatible_groups text[];
  v_cutoff_date date := ((now() AT TIME ZONE 'Indian/Maldives')::date - 90);
BEGIN
  SELECT array_agg(bc.donor_blood_group)
  INTO v_compatible_groups
  FROM blood_compatibility bc
  WHERE bc.recipient_blood_group = p_blood_group;

  IF v_compatible_groups IS NULL THEN
    v_compatible_groups := ARRAY[p_blood_group];
  END IF;

  RETURN QUERY
  SELECT
    COUNT(*)::integer AS total_compatible,
    COUNT(*) FILTER (
      WHERE p_island IS NOT NULL AND p.island IS NOT NULL
        AND normalize_location_name(p.island) = normalize_location_name(p_island)
    )::integer AS same_island,
    COUNT(*) FILTER (
      WHERE p_atoll IS NOT NULL AND (
        (p.atoll IS NOT NULL AND normalize_location_name(p.atoll) = normalize_location_name(p_atoll))
        OR (p.district IS NOT NULL AND normalize_location_name(split_part(p.district, ' - ', 1)) = normalize_location_name(p_atoll))
      )
    )::integer AS same_atoll
  FROM profiles p
  WHERE p.blood_group = ANY(v_compatible_groups)
    AND p.user_type IN ('donor', 'both')
    AND p.availability_status = 'available'
    AND (p.last_donation_date IS NULL OR p.last_donation_date <= v_cutoff_date);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.preview_matching_donor_count(text, text, text) TO anon, authenticated;

-- 11. M-05: Update SMS template to crisp GSM-7 (no UCS-2 emoji bloat)
UPDATE public.sms_templates
SET
  template_body = 'URGENT {blood_group} blood needed at {hospital_name}. Patient: {patient_name}. Contact: {contact_name} ({contact_phone}). Thank you for saving a life. - LeyHadhiya',
  updated_at = now()
WHERE template_name = 'blood_request_notification';

-- 12. H-06 & C-01: Update pg_cron jobs (auto-revert-availability + donor-wellness-check-daily with x-cron-secret)
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'auto-revert-availability' LIMIT 1),
  command := $cron1$
    UPDATE public.profiles
    SET
      availability_status = CASE
        WHEN last_donation_date IS NOT NULL
          AND ((now() AT TIME ZONE 'Indian/Maldives')::date - last_donation_date) < 90
        THEN 'unavailable'
        ELSE 'available'
      END,
      unavailable_reason = CASE
        WHEN last_donation_date IS NOT NULL
          AND ((now() AT TIME ZONE 'Indian/Maldives')::date - last_donation_date) < 90
        THEN 'donation_cooldown'
        ELSE NULL
      END,
      reserved_until = NULL,
      unavailable_until = NULL,
      status_note = NULL
    WHERE (
      (availability_status = 'reserved' AND reserved_until IS NOT NULL AND reserved_until < (now() AT TIME ZONE 'Indian/Maldives')::date)
      OR (availability_status = 'unavailable' AND unavailable_until IS NOT NULL AND unavailable_until < (now() AT TIME ZONE 'Indian/Maldives')::date)
      OR (
        availability_status = 'unavailable'
        AND available_date IS NOT NULL
        AND available_date <= (now() AT TIME ZONE 'Indian/Maldives')::date
        AND unavailable_until IS NULL
        AND COALESCE(unavailable_reason, 'donation_cooldown') != 'manual'
      )
    );
  $cron1$
);

SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'donor-wellness-check-daily' LIMIT 1),
  command := $cron2$
    SELECT net.http_post(
      url := 'https://kqloocbptjjjwcnmlxgi.supabase.co/functions/v1/donor-wellness-check',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', public.get_app_secret('WELLNESS_CRON_SECRET')
      ),
      body := '{}'::jsonb
    ) AS request_id;
  $cron2$
);
