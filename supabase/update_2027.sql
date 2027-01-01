-- รันใน Supabase SQL Editor หนึ่งครั้ง (รันซ้ำได้)
ALTER TABLE public.population ADD COLUMN IF NOT EXISTS pos_level TEXT NOT NULL DEFAULT '';
ALTER TABLE public.population ADD COLUMN IF NOT EXISTS pos_area_id TEXT NOT NULL DEFAULT '';

INSERT INTO public.role_permissions (role_name, population, idcard, grouping, finance, report)
VALUES ('Timbalan Admin', true, true, true, true, true) ON CONFLICT (role_name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.sm_pins (
  uid UUID PRIMARY KEY, pin_hash TEXT NOT NULL, fails INT NOT NULL DEFAULT 0, locked_until TIMESTAMPTZ
);
ALTER TABLE public.sm_pins ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.sm_pin_status() RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT EXISTS (SELECT 1 FROM sm_pins WHERE uid = auth.uid()) $$;

CREATE OR REPLACE FUNCTION public.sm_pin_set(p_pin TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF p_pin !~ '^[0-9]{4}$' OR NOT is_sm_user() THEN RETURN FALSE; END IF;
  INSERT INTO sm_pins (uid, pin_hash) VALUES (auth.uid(), crypt(p_pin, gen_salt('bf')))
  ON CONFLICT (uid) DO NOTHING;
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.sm_pin_verify(p_pin TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE r sm_pins;
BEGIN
  SELECT * INTO r FROM sm_pins WHERE uid = auth.uid() FOR UPDATE;
  IF r.locked_until > now() THEN RAISE EXCEPTION 'Terlalu banyak percubaan, cuba lagi dalam 15 minit'; END IF;
  IF r.pin_hash = crypt(p_pin, r.pin_hash) THEN
    UPDATE sm_pins SET fails = 0, locked_until = NULL WHERE uid = auth.uid(); RETURN TRUE;
  END IF;
  UPDATE sm_pins SET fails = (fails + 1) % 5,
    locked_until = CASE WHEN fails >= 4 THEN now() + interval '15 minutes' END WHERE uid = auth.uid();
  RETURN FALSE;
END $$;

-- เฉพาะแอดมินหลักส่วนกลางรีเซ็ต PIN ได้
CREATE OR REPLACE FUNCTION public.sm_pin_reset(p_username TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE auth_user_id = auth.uid() AND role = 'Admin' AND level = 'Central') THEN
    RAISE EXCEPTION 'Tiada kebenaran';
  END IF;
  DELETE FROM sm_pins WHERE uid = (SELECT auth_user_id FROM users WHERE username = p_username);
  RETURN TRUE;
END $$;
