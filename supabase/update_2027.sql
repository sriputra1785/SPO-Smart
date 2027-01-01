-- รันใน Supabase SQL Editor หนึ่งครั้ง (รันซ้ำได้)
ALTER TABLE public.population ADD COLUMN IF NOT EXISTS pos_level TEXT NOT NULL DEFAULT '';
ALTER TABLE public.population ADD COLUMN IF NOT EXISTS pos_area_id TEXT NOT NULL DEFAULT '';

INSERT INTO public.role_permissions (role_name, population, idcard, grouping, finance, report)
VALUES ('Timbalan Admin', true, true, true, true, true) ON CONFLICT (role_name) DO NOTHING;

DROP INDEX IF EXISTS public.users_email_partial_key;
CREATE UNIQUE INDEX users_email_partial_key ON public.users (email) WHERE email <> '';

-- ลบตาราง/ฟังก์ชัน PIN แบบเดิม (ผู้ใช้ตั้งเอง) ถ้าเคยรันแล้ว
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sm_pins' AND column_name = 'uid') THEN
    DROP TABLE public.sm_pins;
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.sm_pin_set(TEXT);
DROP FUNCTION IF EXISTS public.sm_pin_reset(TEXT);

CREATE TABLE IF NOT EXISTS public.sm_pins (
  username TEXT PRIMARY KEY REFERENCES public.users(username) ON UPDATE CASCADE ON DELETE CASCADE,
  pin_hash TEXT NOT NULL, fails INT NOT NULL DEFAULT 0, locked_until TIMESTAMPTZ
);
ALTER TABLE public.sm_pins ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.sm_pin_status() RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT EXISTS (SELECT 1 FROM sm_pins p JOIN users u USING (username) WHERE u.auth_user_id = auth.uid()) $$;

CREATE OR REPLACE FUNCTION public.sm_pin_admin_set(p_username TEXT, p_pin TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE auth_user_id = auth.uid() AND role = 'Admin' AND level = 'Central') THEN
    RAISE EXCEPTION 'Tiada kebenaran';
  END IF;
  IF p_pin !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'PIN mestilah 4 digit'; END IF;
  INSERT INTO sm_pins (username, pin_hash) VALUES (p_username, crypt(p_pin, gen_salt('bf')))
  ON CONFLICT (username) DO UPDATE SET pin_hash = EXCLUDED.pin_hash, fails = 0, locked_until = NULL;
  RETURN TRUE;
END $$;

CREATE OR REPLACE FUNCTION public.sm_pin_verify(p_pin TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE r sm_pins;
BEGIN
  SELECT p.* INTO r FROM sm_pins p JOIN users u USING (username) WHERE u.auth_user_id = auth.uid() FOR UPDATE OF p;
  IF r.locked_until > now() THEN RAISE EXCEPTION 'Terlalu banyak percubaan, cuba lagi dalam 15 minit'; END IF;
  IF r.pin_hash = crypt(p_pin, r.pin_hash) THEN
    UPDATE sm_pins SET fails = 0, locked_until = NULL WHERE username = r.username; RETURN TRUE;
  END IF;
  UPDATE sm_pins SET fails = (fails + 1) % 5,
    locked_until = CASE WHEN fails >= 4 THEN now() + interval '15 minutes' END WHERE username = r.username;
  RETURN FALSE;
END $$;
