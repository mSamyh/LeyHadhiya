-- Ensure every row has an up-to-date bcrypt pin_hash matching its current plaintext pin
UPDATE public.merchant_accounts
SET pin_hash = extensions.crypt(trim(pin), extensions.gen_salt('bf', 10))
WHERE pin IS NOT NULL
  AND trim(pin) <> ''
  AND (pin_hash IS NULL OR extensions.crypt(trim(pin), pin_hash) IS DISTINCT FROM pin_hash);

-- Drop unique constraint on plaintext pin so plaintext values can be cleared to ''
ALTER TABLE public.merchant_accounts
  DROP CONSTRAINT IF EXISTS merchant_accounts_pin_key;

-- Trigger function to automatically bcrypt-hash merchant PINs and never persist plaintext PINs
CREATE OR REPLACE FUNCTION public.hash_merchant_pin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_clean_pin text := COALESCE(trim(NEW.pin), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_clean_pin <> '' THEN
      IF EXISTS (
        SELECT 1 FROM public.merchant_accounts m
        WHERE m.pin_hash IS NOT NULL
          AND extensions.crypt(v_clean_pin, m.pin_hash) = m.pin_hash
      ) THEN
        RAISE EXCEPTION 'duplicate merchant PIN' USING ERRCODE = '23505';
      END IF;
      NEW.pin_hash := extensions.crypt(v_clean_pin, extensions.gen_salt('bf', 10));
    END IF;
    NEW.pin := '';
  ELSIF TG_OP = 'UPDATE' THEN
    IF v_clean_pin <> '' THEN
      IF EXISTS (
        SELECT 1 FROM public.merchant_accounts m
        WHERE m.id <> NEW.id
          AND m.pin_hash IS NOT NULL
          AND extensions.crypt(v_clean_pin, m.pin_hash) = m.pin_hash
      ) THEN
        RAISE EXCEPTION 'duplicate merchant PIN' USING ERRCODE = '23505';
      END IF;
      NEW.pin_hash := extensions.crypt(v_clean_pin, extensions.gen_salt('bf', 10));
    ELSE
      NEW.pin_hash := OLD.pin_hash;
    END IF;
    NEW.pin := '';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hash_merchant_pin_trigger ON public.merchant_accounts;
CREATE TRIGGER hash_merchant_pin_trigger
  BEFORE INSERT OR UPDATE ON public.merchant_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.hash_merchant_pin();

-- Clear all existing plaintext PINs now that pin_hash is verified and trigger is active
UPDATE public.merchant_accounts SET pin = '' WHERE pin <> '';

-- Service-role-only helper to verify merchant PIN against bcrypt pin_hash
CREATE OR REPLACE FUNCTION public.verify_merchant_pin_hash(p_pin text)
RETURNS TABLE (id uuid, name text, is_active boolean)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT m.id, m.name, m.is_active
  FROM public.merchant_accounts m
  WHERE m.is_active = true
    AND m.pin_hash IS NOT NULL
    AND extensions.crypt(trim(p_pin), m.pin_hash) = m.pin_hash
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.verify_merchant_pin_hash(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_merchant_pin_hash(text) TO service_role;
