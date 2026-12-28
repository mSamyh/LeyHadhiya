-- Strict DB-backed rate limiting for login / verification OTP (send-otp + verify-otp)

-- 1) Per-OTP failed attempt counter
ALTER TABLE public.otp_verifications
  ADD COLUMN IF NOT EXISTS failed_attempts integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_otp_verifications_phone_created
  ON public.otp_verifications (phone, created_at DESC);

-- 2) Private event log (not exposed via the Data API; RLS on, no policies => service access only via SECURITY DEFINER RPCs)
CREATE TABLE IF NOT EXISTS private.otp_rate_limit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('send_phone', 'send_ip', 'verify_fail_phone', 'verify_lock_phone')),
  subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_otp_rate_limit_events_lookup
  ON private.otp_rate_limit_events (kind, subject, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_rate_limit_events_created
  ON private.otp_rate_limit_events (created_at);

ALTER TABLE private.otp_rate_limit_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.otp_rate_limit_events FROM PUBLIC, anon, authenticated;

-- 3) Send-side limiter: checks all limits atomically and records the request only if allowed.
--    Per phone: 60s cooldown, 3 / 15 min, 5 / hour, 10 / 24 h.  Per IP: 10 / hour.
CREATE OR REPLACE FUNCTION public.enforce_otp_send_rate_limit(p_phone text, p_ip text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_ip text := left(coalesce(nullif(btrim(p_ip), ''), 'unknown'), 64);
  v_retry integer := 0;
  v_reason text := NULL;
  v_count integer;
  v_oldest timestamptz;
  v_last timestamptz;
  v_wait integer;
BEGIN
  IF p_phone IS NULL OR p_phone !~ '^[79][0-9]{6}$' THEN
    RETURN jsonb_build_object('allowed', false, 'retry_after', 0, 'reason', 'invalid_phone');
  END IF;

  -- Serialize all OTP send decisions so concurrent bursts cannot slip past the counters.
  PERFORM pg_advisory_xact_lock(87236401);

  DELETE FROM private.otp_rate_limit_events
  WHERE created_at < v_now - interval '48 hours';

  -- 60 second cooldown per phone
  SELECT max(created_at) INTO v_last
  FROM private.otp_rate_limit_events
  WHERE kind = 'send_phone' AND subject = p_phone;

  IF v_last IS NOT NULL AND v_last > v_now - interval '60 seconds' THEN
    v_wait := GREATEST(1, ceil(extract(epoch FROM (v_last + interval '60 seconds' - v_now)))::int);
    v_retry := v_wait;
    v_reason := 'cooldown';
  END IF;

  -- 3 per rolling 15 minutes per phone
  SELECT count(*), min(created_at) INTO v_count, v_oldest
  FROM private.otp_rate_limit_events
  WHERE kind = 'send_phone' AND subject = p_phone
    AND created_at > v_now - interval '15 minutes';
  IF v_count >= 3 THEN
    v_wait := GREATEST(1, ceil(extract(epoch FROM (v_oldest + interval '15 minutes' - v_now)))::int);
    IF v_wait > v_retry THEN v_retry := v_wait; v_reason := 'phone_15m'; END IF;
  END IF;

  -- 5 per rolling hour per phone
  SELECT count(*), min(created_at) INTO v_count, v_oldest
  FROM private.otp_rate_limit_events
  WHERE kind = 'send_phone' AND subject = p_phone
    AND created_at > v_now - interval '1 hour';
  IF v_count >= 5 THEN
    v_wait := GREATEST(1, ceil(extract(epoch FROM (v_oldest + interval '1 hour' - v_now)))::int);
    IF v_wait > v_retry THEN v_retry := v_wait; v_reason := 'phone_hour'; END IF;
  END IF;

  -- 10 per rolling 24 hours per phone
  SELECT count(*), min(created_at) INTO v_count, v_oldest
  FROM private.otp_rate_limit_events
  WHERE kind = 'send_phone' AND subject = p_phone
    AND created_at > v_now - interval '24 hours';
  IF v_count >= 10 THEN
    v_wait := GREATEST(1, ceil(extract(epoch FROM (v_oldest + interval '24 hours' - v_now)))::int);
    IF v_wait > v_retry THEN v_retry := v_wait; v_reason := 'phone_day'; END IF;
  END IF;

  -- 10 per rolling hour per client IP
  SELECT count(*), min(created_at) INTO v_count, v_oldest
  FROM private.otp_rate_limit_events
  WHERE kind = 'send_ip' AND subject = v_ip
    AND created_at > v_now - interval '1 hour';
  IF v_count >= 10 THEN
    v_wait := GREATEST(1, ceil(extract(epoch FROM (v_oldest + interval '1 hour' - v_now)))::int);
    IF v_wait > v_retry THEN v_retry := v_wait; v_reason := 'ip_hour'; END IF;
  END IF;

  IF v_retry > 0 THEN
    RETURN jsonb_build_object('allowed', false, 'retry_after', v_retry, 'reason', v_reason);
  END IF;

  INSERT INTO private.otp_rate_limit_events (kind, subject, created_at)
  VALUES ('send_phone', p_phone, v_now), ('send_ip', v_ip, v_now);

  RETURN jsonb_build_object('allowed', true, 'retry_after', 60, 'reason', 'ok');
END;
$$;

-- 4) Verify-side check: validates the code, counts failures per OTP (max 5 => code invalidated)
--    and per phone (5 failures / 15 min => 15 min lock). Returns a status for the edge function.
CREATE OR REPLACE FUNCTION public.check_otp_verification(p_phone text, p_otp text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_lock_until timestamptz;
  v_row public.otp_verifications%ROWTYPE;
  v_fails integer;
  v_attempts integer;
  v_retry integer;
BEGIN
  IF p_phone IS NULL OR p_phone !~ '^[79][0-9]{6}$' OR p_otp IS NULL OR p_otp !~ '^[0-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'invalid_input');
  END IF;

  PERFORM pg_advisory_xact_lock(87236402);

  DELETE FROM private.otp_rate_limit_events
  WHERE created_at < v_now - interval '48 hours';

  -- Active per-phone lock?
  SELECT max(created_at) + interval '15 minutes' INTO v_lock_until
  FROM private.otp_rate_limit_events
  WHERE kind = 'verify_lock_phone' AND subject = p_phone
    AND created_at > v_now - interval '15 minutes';

  IF v_lock_until IS NOT NULL AND v_lock_until > v_now THEN
    v_retry := GREATEST(1, ceil(extract(epoch FROM (v_lock_until - v_now)))::int);
    RETURN jsonb_build_object('status', 'locked', 'retry_after', v_retry);
  END IF;

  SELECT * INTO v_row
  FROM public.otp_verifications
  WHERE phone = p_phone AND coalesce(verified, false) = false
  ORDER BY created_at DESC NULLS LAST
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'no_code');
  END IF;

  IF v_row.expires_at < v_now THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  IF v_row.failed_attempts >= 5 THEN
    DELETE FROM public.otp_verifications WHERE id = v_row.id;
    RETURN jsonb_build_object('status', 'locked', 'retry_after', 900);
  END IF;

  IF v_row.otp = p_otp THEN
    UPDATE public.otp_verifications SET verified = true WHERE id = v_row.id;
    -- Successful verification clears this phone's recent failure history.
    DELETE FROM private.otp_rate_limit_events
    WHERE kind = 'verify_fail_phone' AND subject = p_phone;
    RETURN jsonb_build_object('status', 'ok', 'otp_id', v_row.id);
  END IF;

  -- Wrong code
  v_attempts := v_row.failed_attempts + 1;
  INSERT INTO private.otp_rate_limit_events (kind, subject, created_at)
  VALUES ('verify_fail_phone', p_phone, v_now);

  SELECT count(*) INTO v_fails
  FROM private.otp_rate_limit_events
  WHERE kind = 'verify_fail_phone' AND subject = p_phone
    AND created_at > v_now - interval '15 minutes';

  IF v_attempts >= 5 OR v_fails >= 5 THEN
    -- Invalidate every outstanding code for this phone and lock verification for 15 minutes.
    DELETE FROM public.otp_verifications
    WHERE phone = p_phone AND coalesce(verified, false) = false;
    INSERT INTO private.otp_rate_limit_events (kind, subject, created_at)
    VALUES ('verify_lock_phone', p_phone, v_now);
    RETURN jsonb_build_object('status', 'locked', 'retry_after', 900, 'invalidated', true);
  END IF;

  UPDATE public.otp_verifications SET failed_attempts = v_attempts WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'status', 'mismatch',
    'remaining_attempts', GREATEST(0, LEAST(5 - v_attempts, 5 - v_fails))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_otp_send_rate_limit(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_otp_verification(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_otp_send_rate_limit(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.check_otp_verification(text, text) TO service_role;
