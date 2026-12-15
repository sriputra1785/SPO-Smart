-- ============================================================================
-- SPO-Smart — Supabase (PostgreSQL) Complete Database Schema & Seed Script
-- ============================================================================
-- สคริปต์ SQL สำหรับสร้างฐานข้อมูลระบบ SPO-Smart บน Supabase (PostgreSQL 15+)
-- ออกแบบให้ตรงกับโครงสร้างข้อมูลและ Business Logic ทั้งหมดของระบบในปัจจุบัน
-- วิธีใช้งาน: คัดลอกทั้งหมดไปวางใน Supabase Dashboard > SQL Editor แล้วกด Run
-- หมายเหตุ: สคริปต์นี้เป็นแบบ Idempotent (สามารถรันซ้ำได้โดยไม่ทำลายข้อมูลเดิม)
-- ============================================================================

-- 0. เปิดใช้งาน Extensions ที่จำเป็นบน Supabase
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Helper Trigger Function: อัปเดตคอลัมน์ updated_at / last_update อัตโนมัติ
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sm_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sm_set_last_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.last_update = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. โครงสร้างลำดับชั้นพื้นที่ (Area Hierarchy: Y -> Z -> R -> KP)
-- ============================================================================

-- 1.1 ระดับจังหวัด / เขต (Y - Province)
CREATE TABLE IF NOT EXISTS public.provinces (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  last_update TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.provinces IS 'ข้อมูลพื้นที่ระดับจังหวัด/เขต (รหัส Y)';

DROP TRIGGER IF EXISTS trg_provinces_last_update ON public.provinces;
CREATE TRIGGER trg_provinces_last_update
  BEFORE UPDATE ON public.provinces
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_last_update();

-- 1.2 ระดับอำเภอ (Z - District)
CREATE TABLE IF NOT EXISTS public.districts (
  id          TEXT PRIMARY KEY,
  prov_id     TEXT NOT NULL REFERENCES public.provinces(id) ON UPDATE CASCADE ON DELETE CASCADE,
  name        TEXT NOT NULL,
  last_update TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.districts IS 'ข้อมูลพื้นที่ระดับอำเภอ (รหัส Z) ผูกกับ provinces';
CREATE INDEX IF NOT EXISTS idx_districts_prov_id ON public.districts(prov_id);

DROP TRIGGER IF EXISTS trg_districts_last_update ON public.districts;
CREATE TRIGGER trg_districts_last_update
  BEFORE UPDATE ON public.districts
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_last_update();

-- 1.3 ระดับตำบล / Mukim (R - SubDistrict)
CREATE TABLE IF NOT EXISTS public.sub_districts (
  id          TEXT PRIMARY KEY,
  dist_id     TEXT NOT NULL REFERENCES public.districts(id) ON UPDATE CASCADE ON DELETE CASCADE,
  name        TEXT NOT NULL UNIQUE,
  last_update TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.sub_districts IS 'ข้อมูลพื้นที่ระดับตำบล/มูกิม (รหัส R) ผูกกับ districts';
CREATE INDEX IF NOT EXISTS idx_sub_districts_dist_id ON public.sub_districts(dist_id);

DROP TRIGGER IF EXISTS trg_sub_districts_last_update ON public.sub_districts;
CREATE TRIGGER trg_sub_districts_last_update
  BEFORE UPDATE ON public.sub_districts
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_last_update();

-- 1.4 ระดับหมู่บ้าน / Kampung (KP - Village)
CREATE TABLE IF NOT EXISTS public.villages (
  id          TEXT PRIMARY KEY,
  sub_dist_id TEXT NOT NULL REFERENCES public.sub_districts(id) ON UPDATE CASCADE ON DELETE CASCADE,
  no          TEXT NOT NULL DEFAULT '',
  name        TEXT NOT NULL,
  last_update TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.villages IS 'ข้อมูลพื้นที่ระดับหมู่บ้าน/กัมปง (รหัส KP) ผูกกับ sub_districts';

-- อัปเกรด Foreign Key ของฐานข้อมูลเดิมให้รองรับการลบพื้นที่แบบ Cascade
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'districts_prov_id_fkey') THEN
    ALTER TABLE public.districts DROP CONSTRAINT districts_prov_id_fkey;
  END IF;
  ALTER TABLE public.districts
    ADD CONSTRAINT districts_prov_id_fkey
    FOREIGN KEY (prov_id) REFERENCES public.provinces(id) ON UPDATE CASCADE ON DELETE CASCADE;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sub_districts_dist_id_fkey') THEN
    ALTER TABLE public.sub_districts DROP CONSTRAINT sub_districts_dist_id_fkey;
  END IF;
  ALTER TABLE public.sub_districts
    ADD CONSTRAINT sub_districts_dist_id_fkey
    FOREIGN KEY (dist_id) REFERENCES public.districts(id) ON UPDATE CASCADE ON DELETE CASCADE;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'villages_sub_dist_id_fkey') THEN
    ALTER TABLE public.villages DROP CONSTRAINT villages_sub_dist_id_fkey;
  END IF;
  ALTER TABLE public.villages
    ADD CONSTRAINT villages_sub_dist_id_fkey
    FOREIGN KEY (sub_dist_id) REFERENCES public.sub_districts(id) ON UPDATE CASCADE ON DELETE CASCADE;
END $$;
CREATE INDEX IF NOT EXISTS idx_villages_sub_dist_id ON public.villages(sub_dist_id);

DROP TRIGGER IF EXISTS trg_villages_last_update ON public.villages;
CREATE TRIGGER trg_villages_last_update
  BEFORE UPDATE ON public.villages
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_last_update();

-- ============================================================================
-- 2. ระบบผู้ใช้งาน บทบาท และสิทธิ์เมนู (Users & RBAC Permissions)
-- ============================================================================

-- 2.1 ตารางสิทธิ์เมนูเริ่มต้นตามบทบาท (Role Menu Permissions)
CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_name   TEXT PRIMARY KEY,
  population  BOOLEAN NOT NULL DEFAULT FALSE,
  idcard      BOOLEAN NOT NULL DEFAULT FALSE,
  grouping    BOOLEAN NOT NULL DEFAULT FALSE,
  finance     BOOLEAN NOT NULL DEFAULT FALSE,
  report      BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.role_permissions IS 'ตารางกำหนดสิทธิ์การเข้าถึงเมนูแต่ละหน้าแยกตามบทบาท (Admin, Officer, Viewer หรือบทบาทที่เพิ่มเอง)';

DROP TRIGGER IF EXISTS trg_role_permissions_updated_at ON public.role_permissions;
CREATE TRIGGER trg_role_permissions_updated_at
  BEFORE UPDATE ON public.role_permissions
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 2.2 ตารางบัญชีผู้ใช้งาน (System Users)
CREATE TABLE IF NOT EXISTS public.users (
  username         TEXT PRIMARY KEY,
  auth_user_id     UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  password_hash    TEXT NOT NULL,
  name             TEXT NOT NULL DEFAULT 'Pengguna',
  email            TEXT NOT NULL DEFAULT '',
  role             TEXT NOT NULL DEFAULT 'Officer',
  level            TEXT NOT NULL DEFAULT 'SubDistrict'
                   CHECK (level IN ('Central', 'Province', 'District', 'SubDistrict', 'Village')),
  area_id          TEXT NOT NULL DEFAULT '',
  require_2fa      BOOLEAN NOT NULL DEFAULT FALSE,
  menu_permissions JSONB NOT NULL DEFAULT '{"population": true, "idcard": true, "grouping": true, "finance": true, "report": true}'::jsonb,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- กรณีรันสคริปต์เวอร์ชันก่อนหน้าไปแล้ว ให้เพิ่มคอลัมน์ auth_user_id ให้อัตโนมัติ
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON TABLE public.users IS 'บัญชีผู้ใช้งานระบบ (เก็บรหัสผ่านแบบ Hash เท่านั้น หรือเชื่อมกับ auth.users)';
CREATE INDEX IF NOT EXISTS idx_users_level_area ON public.users(level, area_id);
CREATE INDEX IF NOT EXISTS idx_users_role ON public.users(role);
CREATE INDEX IF NOT EXISTS idx_users_auth_user_id ON public.users(auth_user_id);

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 2.3 ฟังก์ชันสร้างผู้ใช้ใน public.users พร้อมเข้ารหัสรหัสผ่านด้วย pgcrypto (bcrypt)
CREATE OR REPLACE FUNCTION public.create_sm_user(
  p_username TEXT,
  p_password TEXT,
  p_name     TEXT DEFAULT 'Pentadbir Pusat',
  p_email    TEXT DEFAULT '',
  p_role     TEXT DEFAULT 'Admin',
  p_level    TEXT DEFAULT 'Central',
  p_area_id  TEXT DEFAULT ''
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_perms JSONB;
  v_user  public.users;
BEGIN
  IF LENGTH(TRIM(COALESCE(p_username, ''))) < 3 THEN
    RAISE EXCEPTION 'Username must be at least 3 characters';
  END IF;
  IF LENGTH(COALESCE(p_password, '')) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters';
  END IF;

  SELECT jsonb_build_object(
    'population', rp.population,
    'idcard',     rp.idcard,
    'grouping',   rp.grouping,
    'finance',    rp.finance,
    'report',     rp.report
  )
  INTO v_perms
  FROM public.role_permissions rp
  WHERE rp.role_name = p_role;

  IF v_perms IS NULL THEN
    v_perms := '{"population": true, "idcard": true, "grouping": true, "finance": true, "report": true}'::jsonb;
  END IF;

  INSERT INTO public.users (
    username, password_hash, name, email, role, level, area_id, require_2fa, menu_permissions
  )
  VALUES (
    TRIM(p_username),
    crypt(p_password, gen_salt('bf', 10)),
    COALESCE(NULLIF(TRIM(p_name), ''), TRIM(p_username)),
    TRIM(COALESCE(p_email, '')),
    COALESCE(NULLIF(TRIM(p_role), ''), 'Officer'),
    CASE
      WHEN p_level IN ('Central', 'Province', 'District', 'SubDistrict', 'Village') THEN p_level
      ELSE 'SubDistrict'
    END,
    TRIM(COALESCE(p_area_id, '')),
    FALSE,
    v_perms
  )
  ON CONFLICT (username) DO UPDATE SET
    password_hash    = EXCLUDED.password_hash,
    name             = EXCLUDED.name,
    email            = EXCLUDED.email,
    role             = EXCLUDED.role,
    level            = EXCLUDED.level,
    area_id          = EXCLUDED.area_id,
    menu_permissions = EXCLUDED.menu_permissions,
    updated_at       = NOW()
  RETURNING * INTO v_user;

  RETURN v_user;
END;
$$;

-- 2.4 ฟังก์ชันตรวจสอบรหัสผ่านสำหรับระบบ Login (ใช้ร่วมกับ create_sm_user)
CREATE OR REPLACE FUNCTION public.verify_sm_user_password(
  p_username TEXT,
  p_password TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
BEGIN
  SELECT password_hash INTO v_hash
  FROM public.users
  WHERE LOWER(username) = LOWER(TRIM(COALESCE(p_username, '')))
  LIMIT 1;

  IF v_hash IS NULL OR v_hash = 'supabase_auth' THEN
    RETURN FALSE;
  END IF;

  RETURN v_hash = crypt(COALESCE(p_password, ''), v_hash);
END;
$$;

-- จำกัดสิทธิ์เรียกใช้ฟังก์ชันรหัสผ่านเฉพาะ SQL Editor / service_role เท่านั้น
REVOKE ALL ON FUNCTION public.create_sm_user(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_sm_user_password(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- 2.5 Trigger อัตโนมัติ: เมื่อสร้างผู้ใช้ใน Supabase Authentication (auth.users) ให้สร้างข้อมูลใน public.users ด้วย
-- (ป้องกันการสวมรอยบัญชีเดิมและป้องกันการยกระดับสิทธิ์ Admin หลังมี Admin คนแรกแล้ว)
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_username    TEXT;
  v_has_admin   BOOLEAN;
  v_role        TEXT;
  v_level       TEXT;
  v_permissions JSONB;
BEGIN
  v_username := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'username'), ''),
    SPLIT_PART(COALESCE(NEW.email, NEW.id::TEXT), '@', 1)
  );

  SELECT EXISTS (
    SELECT 1 FROM public.users WHERE role = 'Admin' AND password_hash <> ''
  ) INTO v_has_admin;

  IF NOT v_has_admin THEN
    v_role := 'Admin';
    v_level := 'Central';
    v_permissions := '{"population": true, "idcard": true, "grouping": true, "finance": true, "report": true}'::jsonb;
  ELSE
    -- เมื่อมี Admin แล้ว ให้ผู้ใช้ที่สมัครเองได้สิทธิ์ Viewer/Village เท่านั้น (Admin สามารถปรับสิทธิ์ต่อจากหน้า Settings)
    v_role := 'Viewer';
    v_level := 'Village';
    v_permissions := '{"population": false, "idcard": false, "grouping": false, "finance": false, "report": true}'::jsonb;
  END IF;

  INSERT INTO public.users (
    username,
    auth_user_id,
    password_hash,
    name,
    email,
    role,
    level,
    area_id,
    require_2fa,
    menu_permissions
  )
  VALUES (
    v_username,
    NEW.id,
    'supabase_auth',
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''), v_username),
    COALESCE(NEW.email, ''),
    v_role,
    v_level,
    COALESCE(TRIM(NEW.raw_user_meta_data->>'area_id'), ''),
    FALSE,
    v_permissions
  )
  ON CONFLICT (username) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 2.6 RPC สำหรับโหมด Static / GitHub Pages (ตรวจสอบสถานะ First-Run Setup โดยไม่เปิดเผยข้อมูลผู้ใช้)
CREATE OR REPLACE FUNCTION public.sm_setup_required()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.users WHERE role = 'Admin' AND password_hash <> ''
  );
$$;

GRANT EXECUTE ON FUNCTION public.sm_setup_required() TO anon, authenticated;

-- 2.7 RPC สำหรับแปลง Username เป็นอีเมลที่ใช้ล็อกอินใน Supabase Auth
CREATE OR REPLACE FUNCTION public.sm_resolve_login_email(p_username TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean      TEXT := LOWER(TRIM(COALESCE(p_username, '')));
  v_auth_email TEXT;
  v_pub_email  TEXT;
  v_has_legacy BOOLEAN := FALSE;
BEGIN
  IF v_clean = '' THEN
    RETURN '';
  END IF;

  SELECT au.email
  INTO v_auth_email
  FROM public.users pu
  JOIN auth.users au ON au.id = pu.auth_user_id
  WHERE LOWER(pu.username) = v_clean
     OR LOWER(au.email) = v_clean
  LIMIT 1;

  IF v_auth_email IS NOT NULL AND v_auth_email <> '' THEN
    RETURN v_auth_email;
  END IF;

  SELECT u.email, (u.auth_user_id IS NULL AND u.password_hash LIKE '$2%')
  INTO v_pub_email, v_has_legacy
  FROM public.users u
  WHERE LOWER(u.username) = v_clean
  LIMIT 1;

  IF v_has_legacy THEN
    RETURN '__LEGACY_SQL_USER__';
  END IF;

  IF v_pub_email IS NOT NULL AND v_pub_email LIKE '%@%' THEN
    RETURN v_pub_email;
  END IF;

  RETURN REGEXP_REPLACE(v_clean, '[^a-z0-9._-]', '', 'g') || '@sm-smart.local';
END;
$$;

GRANT EXECUTE ON FUNCTION public.sm_resolve_login_email(TEXT) TO anon, authenticated;

-- 2.8 RPC เชื่อมบัญชีที่เคยสร้างด้วย SQL create_sm_user() เข้ากับ Supabase Auth อย่างปลอดภัย
CREATE OR REPLACE FUNCTION public.sm_link_legacy_user(
  p_username TEXT,
  p_password TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid   UUID := auth.uid();
  v_clean TEXT := LOWER(TRIM(COALESCE(p_username, '')));
BEGIN
  IF v_uid IS NULL OR v_clean = '' THEN
    RETURN FALSE;
  END IF;

  UPDATE public.users
  SET auth_user_id = v_uid,
      updated_at = NOW()
  WHERE LOWER(username) = v_clean
    AND auth_user_id IS NULL
    AND password_hash LIKE '$2%'
    AND password_hash = crypt(COALESCE(p_password, ''), password_hash);

  RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sm_link_legacy_user(TEXT, TEXT) TO authenticated;

-- 2.9 RPC ตรวจสอบรหัสผ่านผู้ใช้ที่สร้างจาก SQL create_sm_user() ก่อนย้ายเข้าสู่ Supabase Auth
CREATE OR REPLACE FUNCTION public.sm_verify_legacy_sql_password(
  p_username TEXT,
  p_password TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
BEGIN
  SELECT password_hash INTO v_hash
  FROM public.users
  WHERE LOWER(username) = LOWER(TRIM(COALESCE(p_username, '')))
    AND auth_user_id IS NULL
    AND password_hash LIKE '$2%'
  LIMIT 1;

  IF v_hash IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN v_hash = crypt(COALESCE(p_password, ''), v_hash);
END;
$$;

GRANT EXECUTE ON FUNCTION public.sm_verify_legacy_sql_password(TEXT, TEXT) TO anon, authenticated;

-- 2.10 RPC สำหรับ Admin เพิ่มผู้ใช้ใหม่โดยไม่ต้องใช้อีเมลและไม่ติด Email Rate Limit
CREATE OR REPLACE FUNCTION public.sm_admin_create_user(
  p_username         TEXT,
  p_password         TEXT,
  p_name             TEXT DEFAULT 'Pengguna',
  p_role             TEXT DEFAULT 'Officer',
  p_level            TEXT DEFAULT 'SubDistrict',
  p_area_id          TEXT DEFAULT '',
  p_menu_permissions JSONB DEFAULT '{"population": true, "idcard": true, "grouping": true, "finance": true, "report": true}'::jsonb
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_clean_user TEXT := TRIM(COALESCE(p_username, ''));
BEGIN
  IF NOT public.is_sm_admin_or_central() THEN
    RAISE EXCEPTION 'Tiada kebenaran pentadbir';
  END IF;

  IF LENGTH(v_clean_user) < 3 THEN
    RAISE EXCEPTION 'Username mestilah sekurang-kurangnya 3 aksara';
  END IF;
  IF LENGTH(COALESCE(p_password, '')) < 6 THEN
    RAISE EXCEPTION 'Kata laluan mestilah sekurang-kurangnya 6 aksara';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE LOWER(username) = LOWER(v_clean_user)) THEN
    RAISE EXCEPTION 'Nama pengguna ini sudah wujud dalam sistem';
  END IF;

  INSERT INTO public.users (
    username,
    password_hash,
    name,
    email,
    role,
    level,
    area_id,
    require_2fa,
    menu_permissions
  )
  VALUES (
    v_clean_user,
    crypt(p_password, gen_salt('bf')),
    COALESCE(NULLIF(TRIM(p_name), ''), v_clean_user),
    '',
    COALESCE(NULLIF(TRIM(p_role), ''), 'Officer'),
    COALESCE(NULLIF(TRIM(p_level), ''), 'SubDistrict'),
    COALESCE(TRIM(p_area_id), ''),
    FALSE,
    COALESCE(p_menu_permissions, '{"population": true, "idcard": true, "grouping": true, "finance": true, "report": true}'::jsonb)
  );

  RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sm_admin_create_user(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

-- ============================================================================
-- 3. ข้อมูลอ้างอิงหน้าที่ Kader (Tugas List)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.tugas_list (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  number     TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.tugas_list IS 'รายการตำแหน่ง/หน้าที่ (Tugas) สำหรับกำหนดสถานะบุคคลและส่งออกฟอร์ม Kader Excel';

DROP TRIGGER IF EXISTS trg_tugas_list_updated_at ON public.tugas_list;
CREATE TRIGGER trg_tugas_list_updated_at
  BEFORE UPDATE ON public.tugas_list
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- ----------------------------------------------------------------------------
-- 3.1 เช็กลิสต์ความครบถ้วนของพนักงานในแต่ละพื้นที่ (Y / Z / R)
--     - staff_checklist_types : ประเภทตำแหน่งที่ให้ติ๊ก (ส่วนกลางเพิ่ม/แก้/ลบเอง)
--     - staff_checklist_status: ผลการติ๊กต่อพื้นที่ x ประเภท
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_checklist_types (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  levels     TEXT[] NOT NULL DEFAULT ARRAY['Province', 'District', 'SubDistrict'],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- สำหรับฐานข้อมูลที่สร้างตารางไว้แล้ว: เพิ่มคอลัมน์ระดับที่แสดง (Y/Z/R) ของแต่ละประเภท
ALTER TABLE public.staff_checklist_types
  ADD COLUMN IF NOT EXISTS levels TEXT[] NOT NULL DEFAULT ARRAY['Province', 'District', 'SubDistrict'];

COMMENT ON TABLE public.staff_checklist_types IS 'ประเภทพนักงาน/ตำแหน่งที่ใช้ติ๊กตรวจความครบถ้วนในแต่ละ Y/Z/R (เพิ่มได้โดยส่วนกลาง)';

DROP TRIGGER IF EXISTS trg_staff_checklist_types_updated_at ON public.staff_checklist_types;
CREATE TRIGGER trg_staff_checklist_types_updated_at
  BEFORE UPDATE ON public.staff_checklist_types
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

CREATE TABLE IF NOT EXISTS public.staff_checklist_status (
  area_level  TEXT NOT NULL CHECK (area_level IN ('Province', 'District', 'SubDistrict')),
  area_id     TEXT NOT NULL,
  type_id     TEXT NOT NULL REFERENCES public.staff_checklist_types(id) ON UPDATE CASCADE ON DELETE CASCADE,
  is_complete BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by  TEXT NOT NULL DEFAULT 'system',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (area_level, area_id, type_id)
);

COMMENT ON TABLE public.staff_checklist_status IS 'ผลติ๊กว่าแต่ละ Y (Province) / Z (District) / R (SubDistrict) มีพนักงานครบในแต่ละประเภทหรือไม่';
CREATE INDEX IF NOT EXISTS idx_staff_checklist_status_type ON public.staff_checklist_status(type_id);

-- ============================================================================
-- 4. ทะเบียนราษฎร์และข้อมูลนักเรียน/ประชากร (Population & ID Card)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.population (
  uuid         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_card      TEXT NOT NULL DEFAULT '',
  full_name    TEXT NOT NULL,
  dob          DATE,
  subdistrict  TEXT NOT NULL DEFAULT '',
  sub_dist_id  TEXT REFERENCES public.sub_districts(id) ON UPDATE CASCADE ON DELETE SET NULL,
  gender       TEXT NOT NULL DEFAULT 'Lelaki' CHECK (gender IN ('Lelaki', 'Perempuan')),
  nationality  TEXT NOT NULL DEFAULT 'Tidak sk.',
  marital      TEXT NOT NULL DEFAULT 'Belum' CHECK (marital IN ('Belum', 'Kahwin')),
  address      TEXT NOT NULL DEFAULT '',
  job          TEXT NOT NULL DEFAULT '',
  children     INTEGER NOT NULL DEFAULT 0 CHECK (children >= 0),
  status       TEXT NOT NULL DEFAULT 'Ahli Biasa',
  recorder     TEXT NOT NULL DEFAULT 'system',
  level        TEXT NOT NULL DEFAULT 'Central'
               CHECK (level IN ('Central', 'Province', 'District', 'SubDistrict', 'Village')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.population IS 'ทะเบียนประชากร/นักเรียนรายบุคคล ใช้สำหรับทะเบียนราษฎร์, บัตร ID Card และรายงาน Kader';
CREATE INDEX IF NOT EXISTS idx_population_id_card ON public.population(id_card);
CREATE INDEX IF NOT EXISTS idx_population_subdistrict ON public.population(subdistrict);
CREATE INDEX IF NOT EXISTS idx_population_sub_dist_id ON public.population(sub_dist_id);
CREATE INDEX IF NOT EXISTS idx_population_created_at ON public.population(created_at DESC);

DROP TRIGGER IF EXISTS trg_population_updated_at ON public.population;
CREATE TRIGGER trg_population_updated_at
  BEFORE UPDATE ON public.population
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- ============================================================================
-- 5. ระบบจัดกลุ่มประชากรและสมาชิกกลุ่ม (Population Groups & Members)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.pop_groups (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  created_by   TEXT NOT NULL DEFAULT 'system',
  province     TEXT NOT NULL DEFAULT '',
  district     TEXT NOT NULL DEFAULT '',
  subdistrict  TEXT NOT NULL DEFAULT '',
  village      TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.pop_groups IS 'กลุ่มเป้าหมาย/คณะทำงานที่ผูกขอบเขตสิทธิ์ระดับ Y / Z / R / KP';
CREATE INDEX IF NOT EXISTS idx_pop_groups_area ON public.pop_groups(province, district, subdistrict, village);

DROP TRIGGER IF EXISTS trg_pop_groups_updated_at ON public.pop_groups;
CREATE TRIGGER trg_pop_groups_updated_at
  BEFORE UPDATE ON public.pop_groups
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

CREATE TABLE IF NOT EXISTS public.pop_group_members (
  group_id     TEXT NOT NULL REFERENCES public.pop_groups(id) ON UPDATE CASCADE ON DELETE CASCADE,
  member_uuid  UUID NOT NULL REFERENCES public.population(uuid) ON UPDATE CASCADE ON DELETE CASCADE,
  added_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, member_uuid)
);

COMMENT ON TABLE public.pop_group_members IS 'ตารางเชื่อมสมาชิกประชากรเข้ากับกลุ่มเป้าหมาย (Many-to-Many)';
CREATE INDEX IF NOT EXISTS idx_pop_group_members_uuid ON public.pop_group_members(member_uuid);

-- ============================================================================
-- 6. ระบบการเงินและงบประมาณ (Finance Years, Types & Monthly Records)
-- ============================================================================

-- 6.1 ปีงบประมาณ (เช่น ปี พ.ศ. 2568, 2569, 2570)
CREATE TABLE IF NOT EXISTS public.finance_years (
  year       INTEGER PRIMARY KEY CHECK (year >= 2500 AND year <= 3000),
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.finance_years IS 'ปีงบประมาณที่เปิดใช้งานในหน้าบันทึกการเงิน';

DROP TRIGGER IF EXISTS trg_finance_years_updated_at ON public.finance_years;
CREATE TRIGGER trg_finance_years_updated_at
  BEFORE UPDATE ON public.finance_years
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 6.2 ประเภทงบประมาณ / การเงิน (1 คอลัมน์: รายรับ-รายจ่าย, 2 คอลัมน์: 2 ช่องรายรับ)
CREATE TABLE IF NOT EXISTS public.finance_types (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  cols_count SMALLINT NOT NULL DEFAULT 1 CHECK (cols_count IN (1, 2)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.finance_types IS 'ประเภทบัญชีการเงิน (cols_count=1 คืองบ/รายจ่าย, cols_count=2 คือสองช่องรายรับ)';

DROP TRIGGER IF EXISTS trg_finance_types_updated_at ON public.finance_types;
CREATE TRIGGER trg_finance_types_updated_at
  BEFORE UPDATE ON public.finance_types
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 6.3 รายการบันทึกตัวเลขการเงินรายเดือนแยกตาม R (Mukim)
CREATE TABLE IF NOT EXISTS public.finance_records (
  record_id   TEXT PRIMARY KEY,
  year        TEXT NOT NULL,
  month       TEXT NOT NULL CHECK (month IN ('01','02','03','04','05','06','07','08','09','10','11','12')),
  type        TEXT NOT NULL,
  subdistrict TEXT NOT NULL,
  val1        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  val2        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  updated_by  TEXT NOT NULL DEFAULT 'system',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_finance_period_type_sub UNIQUE (year, month, type, subdistrict)
);

COMMENT ON TABLE public.finance_records IS 'รายการบันทึกการเงินรายเดือนของแต่ละ R แยกตามปี เดือน และประเภทงบประมาณ';
CREATE INDEX IF NOT EXISTS idx_finance_records_lookup ON public.finance_records(year, month, type);
CREATE INDEX IF NOT EXISTS idx_finance_records_subdistrict ON public.finance_records(subdistrict);

DROP TRIGGER IF EXISTS trg_finance_records_updated_at ON public.finance_records;
CREATE TRIGGER trg_finance_records_updated_at
  BEFORE UPDATE ON public.finance_records
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- ============================================================================
-- 7. บันทึกกิจกรรมและการแจ้งเตือนความปลอดภัย (Logs & Notification Settings)
-- ============================================================================

-- 7.1 ประวัติการใช้งาน (Activity Logs)
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id              BIGSERIAL PRIMARY KEY,
  logged_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  timestamp_label TEXT NOT NULL DEFAULT '',
  username        TEXT NOT NULL,
  action          TEXT NOT NULL,
  level           TEXT NOT NULL DEFAULT 'Central',
  details         TEXT NOT NULL DEFAULT ''
);

COMMENT ON TABLE public.activity_logs IS 'บันทึกประวัติการเข้าสู่ระบบและการแก้ไขข้อมูลทั้งหมด (Audit Trail)';
CREATE INDEX IF NOT EXISTS idx_activity_logs_logged_at ON public.activity_logs(logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_username ON public.activity_logs(username);

-- 7.2 การตั้งค่าแจ้งเตือน Telegram / Email แยกตามระดับพื้นที่
CREATE TABLE IF NOT EXISTS public.notification_configs (
  level            TEXT PRIMARY KEY
                   CHECK (level IN ('Central', 'Province', 'District', 'SubDistrict', 'Village')),
  email_enabled    BOOLEAN NOT NULL DEFAULT FALSE,
  email_recipient  TEXT NOT NULL DEFAULT '',
  telegram_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  telegram_token   TEXT NOT NULL DEFAULT '',
  telegram_chat_id TEXT NOT NULL DEFAULT '',
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.notification_configs IS 'ตั้งค่าการแจ้งเตือนความปลอดภัยผ่าน Telegram Bot และ Email แยกตามระดับพื้นที่';

DROP TRIGGER IF EXISTS trg_notification_configs_updated_at ON public.notification_configs;
CREATE TRIGGER trg_notification_configs_updated_at
  BEFORE UPDATE ON public.notification_configs
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- ============================================================================
-- 8. VIEWS สำหรับดึงข้อมูล Dashboard และรายงานอย่างรวดเร็ว
-- ============================================================================

-- 8.1 View ประชากรพร้อมข้อมูลรหัสเขต Z และ Y
CREATE OR REPLACE VIEW public.v_population_with_area AS
SELECT
  p.uuid,
  p.id_card,
  p.full_name,
  p.dob,
  p.subdistrict,
  sd.id AS sub_dist_id,
  d.id AS dist_id,
  d.name AS district_name,
  pr.id AS prov_id,
  pr.name AS province_name,
  p.gender,
  p.nationality,
  p.marital,
  p.address,
  p.job,
  p.children,
  p.status,
  p.recorder,
  p.level,
  p.created_at,
  p.updated_at
FROM public.population p
LEFT JOIN public.sub_districts sd
  ON sd.id = p.sub_dist_id OR sd.name = p.subdistrict
LEFT JOIN public.districts d ON d.id = sd.dist_id
LEFT JOIN public.provinces pr ON pr.id = d.prov_id;

-- 8.2 View สรุปจำนวนสมาชิกในแต่ละกลุ่มเป้าหมาย
CREATE OR REPLACE VIEW public.v_pop_group_summary AS
SELECT
  g.id,
  g.name,
  g.description,
  g.province,
  g.district,
  g.subdistrict,
  g.village,
  g.created_by,
  g.created_at,
  COUNT(m.member_uuid)::INT AS member_count
FROM public.pop_groups g
LEFT JOIN public.pop_group_members m ON m.group_id = g.id
GROUP BY g.id;

-- 8.3 View สรุปรายรับ-รายจ่ายทางการเงินตามหลักเกณฑ์ cols_count
CREATE OR REPLACE VIEW public.v_finance_summary AS
SELECT
  fr.record_id,
  fr.year,
  fr.month,
  fr.type,
  fr.subdistrict,
  sd.dist_id,
  d.prov_id,
  COALESCE(ft.cols_count, 1) AS cols_count,
  CASE WHEN COALESCE(ft.cols_count, 1) = 2 THEN fr.val1 + fr.val2 ELSE fr.val1 END AS budget_amount,
  0::NUMERIC AS expense_amount,  -- ระบบบันทึกเฉพาะรายรับ ไม่มีรายจ่าย
  (CASE WHEN COALESCE(ft.cols_count, 1) = 2 THEN fr.val1 + fr.val2 ELSE fr.val1 END) AS net_balance,
  fr.updated_by,
  fr.updated_at
FROM public.finance_records fr
LEFT JOIN public.finance_types ft ON ft.id = fr.type OR ft.name = fr.type
LEFT JOIN public.sub_districts sd ON sd.name = fr.subdistrict
LEFT JOIN public.districts d ON d.id = sd.dist_id;

-- ============================================================================
-- 9. ROW LEVEL SECURITY (RLS) สำหรับ Supabase
-- ============================================================================
-- หมายเหตุ:
-- 1) หาก Express Server เชื่อมต่อผ่าน SUPABASE_SERVICE_ROLE_KEY (แนะนำสำหรับระบบ Login ปัจจุบัน)
--    Service Role จะสามารถอ่าน/เขียนได้ทุกตารางโดยอัตโนมัติ (Bypass RLS)
-- 2) เปิดใช้ RLS เพื่อป้องกันการเข้าถึงข้อมูลโดยตรงจาก anon key ฝั่ง Browser
-- ============================================================================
ALTER TABLE public.provinces            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.districts            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sub_districts        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.villages             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tugas_list           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_checklist_types  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_checklist_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.population           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pop_groups           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pop_group_members    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_years        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_types        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_records      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_configs ENABLE ROW LEVEL SECURITY;

-- Helper functions สำหรับตรวจสอบสิทธิ์ใน RLS (ป้องกัน Infinite Recursion บน public.users)
CREATE OR REPLACE FUNCTION public.is_sm_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users WHERE auth_user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_sm_admin_or_central()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE auth_user_id = auth.uid()
      AND (role = 'Admin' OR level = 'Central')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_sm_central()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE auth_user_id = auth.uid()
      AND level = 'Central'
  );
$$;

-- Policies สำหรับพื้นที่ (Provinces / Districts / SubDistricts / Villages)
DROP POLICY IF EXISTS "Allow authenticated read reference areas" ON public.provinces;
CREATE POLICY "Allow authenticated read reference areas"
  ON public.provinces FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow authenticated write provinces" ON public.provinces;
CREATE POLICY "Allow authenticated write provinces"
  ON public.provinces FOR ALL TO authenticated
  USING (public.is_sm_admin_or_central()) WITH CHECK (public.is_sm_admin_or_central());

DROP POLICY IF EXISTS "Allow authenticated read districts" ON public.districts;
CREATE POLICY "Allow authenticated read districts"
  ON public.districts FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow authenticated write districts" ON public.districts;
CREATE POLICY "Allow authenticated write districts"
  ON public.districts FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

DROP POLICY IF EXISTS "Allow authenticated read sub_districts" ON public.sub_districts;
CREATE POLICY "Allow authenticated read sub_districts"
  ON public.sub_districts FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow authenticated write sub_districts" ON public.sub_districts;
CREATE POLICY "Allow authenticated write sub_districts"
  ON public.sub_districts FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

DROP POLICY IF EXISTS "Allow authenticated read villages" ON public.villages;
CREATE POLICY "Allow authenticated read villages"
  ON public.villages FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow authenticated write villages" ON public.villages;
CREATE POLICY "Allow authenticated write villages"
  ON public.villages FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

-- Policies สำหรับ Tugas, Role Permissions, Finance Years & Types
DROP POLICY IF EXISTS "Allow authenticated read tugas_list" ON public.tugas_list;
CREATE POLICY "Allow authenticated read tugas_list"
  ON public.tugas_list FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow central write tugas_list" ON public.tugas_list;
CREATE POLICY "Allow central write tugas_list"
  ON public.tugas_list FOR ALL TO authenticated
  USING (public.is_sm_admin_or_central()) WITH CHECK (public.is_sm_admin_or_central());

-- Policies สำหรับเช็กลิสต์พนักงาน: ทุกคนอ่านได้ / เฉพาะส่วนกลางจัดการประเภท / ติ๊กได้เฉพาะพื้นที่ในขอบเขตตัวเอง
CREATE OR REPLACE FUNCTION public.sm_can_edit_staff_area(p_level TEXT, p_area_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.auth_user_id = auth.uid()
      AND u.role <> 'Viewer'
      AND (
        u.level = 'Central'
        OR (u.level = 'Province' AND (
              (p_level = 'Province' AND p_area_id = u.area_id)
           OR (p_level = 'District' AND EXISTS (
                 SELECT 1 FROM public.districts d WHERE d.id = p_area_id AND d.prov_id = u.area_id))
           OR (p_level = 'SubDistrict' AND EXISTS (
                 SELECT 1 FROM public.sub_districts sd JOIN public.districts d ON d.id = sd.dist_id
                 WHERE sd.id = p_area_id AND d.prov_id = u.area_id))
        ))
        OR (u.level = 'District' AND (
              (p_level = 'District' AND p_area_id = u.area_id)
           OR (p_level = 'SubDistrict' AND EXISTS (
                 SELECT 1 FROM public.sub_districts sd WHERE sd.id = p_area_id AND sd.dist_id = u.area_id))
        ))
        OR (u.level = 'SubDistrict' AND p_level = 'SubDistrict' AND p_area_id = u.area_id)
      )
  );
$$;

DROP POLICY IF EXISTS "Allow authenticated read staff_checklist_types" ON public.staff_checklist_types;
CREATE POLICY "Allow authenticated read staff_checklist_types"
  ON public.staff_checklist_types FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow central write staff_checklist_types" ON public.staff_checklist_types;
CREATE POLICY "Allow central write staff_checklist_types"
  ON public.staff_checklist_types FOR ALL TO authenticated
  USING (public.is_sm_central()) WITH CHECK (public.is_sm_central());

DROP POLICY IF EXISTS "Allow authenticated read staff_checklist_status" ON public.staff_checklist_status;
CREATE POLICY "Allow authenticated read staff_checklist_status"
  ON public.staff_checklist_status FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow scoped write staff_checklist_status" ON public.staff_checklist_status;
CREATE POLICY "Allow scoped write staff_checklist_status"
  ON public.staff_checklist_status FOR ALL TO authenticated
  USING (public.sm_can_edit_staff_area(area_level, area_id))
  WITH CHECK (public.sm_can_edit_staff_area(area_level, area_id));

DROP POLICY IF EXISTS "Allow authenticated read role_permissions" ON public.role_permissions;
CREATE POLICY "Allow authenticated read role_permissions"
  ON public.role_permissions FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow admin write role_permissions" ON public.role_permissions;
CREATE POLICY "Allow admin write role_permissions"
  ON public.role_permissions FOR ALL TO authenticated
  USING (public.is_sm_admin_or_central()) WITH CHECK (public.is_sm_admin_or_central());

DROP POLICY IF EXISTS "Allow authenticated read finance_years" ON public.finance_years;
CREATE POLICY "Allow authenticated read finance_years"
  ON public.finance_years FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow central write finance_years" ON public.finance_years;
CREATE POLICY "Allow central write finance_years"
  ON public.finance_years FOR ALL TO authenticated
  USING (public.is_sm_admin_or_central()) WITH CHECK (public.is_sm_admin_or_central());

DROP POLICY IF EXISTS "Allow authenticated read finance_types" ON public.finance_types;
CREATE POLICY "Allow authenticated read finance_types"
  ON public.finance_types FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow central write finance_types" ON public.finance_types;
CREATE POLICY "Allow central write finance_types"
  ON public.finance_types FOR ALL TO authenticated
  USING (public.is_sm_admin_or_central()) WITH CHECK (public.is_sm_admin_or_central());

-- Policies สำหรับ Users (อ่าน/แก้ไขโปรไฟล์ตัวเอง หรือ Admin/Central จัดการผู้ใช้)
DROP POLICY IF EXISTS "Allow users read own profile" ON public.users;
CREATE POLICY "Allow users read own profile"
  ON public.users FOR SELECT TO authenticated
  USING (auth.uid() = auth_user_id OR public.is_sm_user());

DROP POLICY IF EXISTS "Allow users update own profile" ON public.users;
CREATE POLICY "Allow users update own profile"
  ON public.users FOR UPDATE TO authenticated
  USING (auth.uid() = auth_user_id OR public.is_sm_admin_or_central())
  WITH CHECK (auth.uid() = auth_user_id OR public.is_sm_admin_or_central());

DROP POLICY IF EXISTS "Allow admin delete users" ON public.users;
CREATE POLICY "Allow admin delete users"
  ON public.users FOR DELETE TO authenticated
  USING (public.is_sm_admin_or_central());

-- Policies สำหรับ Population, Pop Groups, Group Members, Finance Records & Activity Logs
DROP POLICY IF EXISTS "Allow sm users access population" ON public.population;
CREATE POLICY "Allow sm users access population"
  ON public.population FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

DROP POLICY IF EXISTS "Allow sm users access pop_groups" ON public.pop_groups;
CREATE POLICY "Allow sm users access pop_groups"
  ON public.pop_groups FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

DROP POLICY IF EXISTS "Allow sm users access pop_group_members" ON public.pop_group_members;
CREATE POLICY "Allow sm users access pop_group_members"
  ON public.pop_group_members FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

DROP POLICY IF EXISTS "Allow sm users access finance_records" ON public.finance_records;
CREATE POLICY "Allow sm users access finance_records"
  ON public.finance_records FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

DROP POLICY IF EXISTS "Allow sm users access activity_logs" ON public.activity_logs;
CREATE POLICY "Allow sm users access activity_logs"
  ON public.activity_logs FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

-- Policy สำหรับ notification_configs (จำกัดเฉพาะระดับ Central เพื่อความปลอดภัยของ Telegram Token)
DROP POLICY IF EXISTS "Allow central access notification_configs" ON public.notification_configs;
CREATE POLICY "Allow central access notification_configs"
  ON public.notification_configs FOR ALL TO authenticated
  USING (public.is_sm_central()) WITH CHECK (public.is_sm_central());

-- ============================================================================
-- 10. ข้อมูลตั้งต้น (INITIAL SEED DATA) ตรงตามระบบ SPO-Smart
-- ============================================================================
-- หมายเหตุ: หากต้องการสร้างบัญชี Admin คนแรกในตาราง public.users ผ่าน SQL Editor
-- ให้รันคำสั่งนี้โดยเปลี่ยนรหัสผ่านเป็นรหัสของคุณเอง:
--   SELECT public.create_sm_user('admin', 'รหัสผ่านของคุณอย่างน้อย6ตัว', 'Pentadbir Pusat', '', 'Admin', 'Central', '');

-- 10.1 สิทธิ์เมนูเริ่มต้นของแต่ละ Role
INSERT INTO public.role_permissions (role_name, population, idcard, grouping, finance, report)
VALUES
  ('Admin',   TRUE,  TRUE,  TRUE,  TRUE,  TRUE),
  ('Officer', TRUE,  TRUE,  TRUE,  TRUE,  TRUE),
  ('Viewer',  FALSE, FALSE, FALSE, FALSE, TRUE)
ON CONFLICT (role_name) DO NOTHING;

-- 10.2 โครงสร้างพื้นที่เริ่มต้น (Y -> Z -> R -> KP)
INSERT INTO public.provinces (id, name) VALUES
  ('Y-01', 'Wilayah Yala (Pusat)'),
  ('Y-02', 'Wilayah Pattani')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.districts (id, prov_id, name) VALUES
  ('Z-01', 'Y-01', 'Daerah Betong'),
  ('Z-02', 'Y-01', 'Daerah Bannang Sata'),
  ('Z-03', 'Y-02', 'Daerah Saiburi')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.sub_districts (id, dist_id, name) VALUES
  ('R-01', 'Z-01', 'Mukim Yarom'),
  ('R-02', 'Z-01', 'Mukim Tano Maero'),
  ('R-03', 'Z-02', 'Mukim Bacho'),
  ('R-04', 'Z-03', 'Mukim Taluban')
ON CONFLICT DO NOTHING;

INSERT INTO public.villages (id, sub_dist_id, no, name) VALUES
  ('KP-01', 'R-01', '1', 'Kampung Yarom'),
  ('KP-02', 'R-01', '2', 'Kampung Chantharat'),
  ('KP-03', 'R-02', '1', 'Kampung Tano Maero'),
  ('KP-04', 'R-03', '3', 'Kampung Bacho')
ON CONFLICT (id) DO NOTHING;

-- 10.3 รายการหน้าที่ (Tugas)
INSERT INTO public.tugas_list (id, name, number) VALUES
  ('T1', 'AJK', '1'),
  ('T2', 'Ahli Biasa', '2'),
  ('T3', 'Ketua', '3'),
  ('T4', 'Setiausaha', '4'),
  ('T5', 'Bendahari', '5')
ON CONFLICT DO NOTHING;

-- 10.3.1 ประเภทพนักงานสำหรับเช็กลิสต์ความครบถ้วน (ส่วนกลางเพิ่มเองได้ภายหลัง)
INSERT INTO public.staff_checklist_types (id, name, sort_order) VALUES
  ('SC1', 'Pengerusi', 1),
  ('SC2', 'Setiausaha', 2),
  ('SC3', 'Bendahari', 3)
ON CONFLICT DO NOTHING;

-- 10.4 ประเภทและปีงบประมาณ (พ.ศ.)
INSERT INTO public.finance_types (id, name, cols_count) VALUES
  ('FT1', 'Belanjawanpada', 1),
  ('FT2', 'Rahmat/Dana', 2)
ON CONFLICT DO NOTHING;

INSERT INTO public.finance_years (year, is_active) VALUES
  ((EXTRACT(YEAR FROM NOW())::INT + 543) - 1, TRUE),
  ((EXTRACT(YEAR FROM NOW())::INT + 543),     TRUE),
  ((EXTRACT(YEAR FROM NOW())::INT + 543) + 1, TRUE)
ON CONFLICT (year) DO NOTHING;

-- 10.5 ตัวอย่างข้อมูลประชากร กลุ่ม และรายการการเงินเริ่มต้น
INSERT INTO public.population (
  uuid, id_card, full_name, dob, subdistrict, sub_dist_id, gender,
  nationality, marital, address, job, children, status, recorder, level
) VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    '1950100123451',
    'Ahmad bin Hassan',
    '1998-04-14',
    'Mukim Yarom',
    'R-01',
    'Lelaki',
    'BA.',
    'Kahwin',
    '42 Kampung Yarom, Betong',
    'Guru',
    2,
    'Ketua',
    'system',
    'Central'
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    '1950200456782',
    'Nurul Huda binti Ismail',
    '2001-08-22',
    'Mukim Tano Maero',
    'R-02',
    'Perempuan',
    'BA.',
    'Belum',
    '18 Kampung Tano Maero, Betong',
    'Setiausaha Sekolah',
    0,
    'Setiausaha',
    'system',
    'Central'
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    '1940300789123',
    'Hakim bin Yusof',
    '1995-11-03',
    'Mukim Taluban',
    'R-04',
    'Lelaki',
    'sk.Menengah',
    'Kahwin',
    '99 Mukim Taluban, Saiburi',
    'Peniaga',
    1,
    'Bendahari',
    'system',
    'Central'
  )
ON CONFLICT (uuid) DO NOTHING;

INSERT INTO public.pop_groups (id, name, description, created_by, province, district, subdistrict, village) VALUES
  ('G1001', 'Jawatankuasa Pendidikan Mukim', 'Kumpulan penyelaras pendidikan peringkat R dan KP', 'system', 'Y-01', 'Z-01', 'R-01', 'KP-01'),
  ('G1002', 'Kumpulan Kader Muda', 'Pelajar dan sukarelawan aktif peringkat daerah', 'system', 'Y-01', 'Z-01', '', '')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.pop_group_members (group_id, member_uuid) VALUES
  ('G1001', '11111111-1111-4111-8111-111111111101')
ON CONFLICT (group_id, member_uuid) DO NOTHING;

INSERT INTO public.finance_records (record_id, year, month, type, subdistrict, val1, val2, updated_by) VALUES
  ('FR1001', ((EXTRACT(YEAR FROM NOW())::INT + 543))::TEXT, TO_CHAR(NOW(), 'MM'), 'Belanjawanpada', 'Mukim Yarom', 25000.00, 0.00, 'system'),
  ('FR1002', ((EXTRACT(YEAR FROM NOW())::INT + 543))::TEXT, TO_CHAR(NOW(), 'MM'), 'Rahmat/Dana', 'Mukim Tano Maero', 12000.00, 6000.00, 'system')
ON CONFLICT DO NOTHING;

INSERT INTO public.notification_configs (level, email_enabled, email_recipient, telegram_enabled, telegram_token, telegram_chat_id) VALUES
  ('Central', FALSE, '', FALSE, '', '')
ON CONFLICT (level) DO NOTHING;

-- ============================================================================
-- E-MS — Sistem Rekod Mesyuarat
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.meeting_types (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.meeting_types IS 'Jenis mesyuarat (ditambah/urus oleh admin Pusat)';

DROP TRIGGER IF EXISTS trg_meeting_types_updated_at ON public.meeting_types;
CREATE TRIGGER trg_meeting_types_updated_at
  BEFORE UPDATE ON public.meeting_types
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

CREATE TABLE IF NOT EXISTS public.meeting_type_roles (
  meeting_type_id TEXT NOT NULL REFERENCES public.meeting_types(id) ON UPDATE CASCADE ON DELETE CASCADE,
  area_level      TEXT NOT NULL CHECK (area_level IN ('Province', 'District', 'SubDistrict')),
  staff_type_id   TEXT NOT NULL REFERENCES public.staff_checklist_types(id) ON UPDATE CASCADE ON DELETE CASCADE,
  PRIMARY KEY (meeting_type_id, area_level, staff_type_id)
);

COMMENT ON TABLE public.meeting_type_roles IS 'Senarai jawatan (dari Senarai Semak Kakitangan) yang wajib hadir bagi setiap jenis mesyuarat mengikut peringkat Y/Z/R';

CREATE TABLE IF NOT EXISTS public.meetings (
  id              TEXT PRIMARY KEY,
  area_level      TEXT NOT NULL CHECK (area_level IN ('Province', 'District', 'SubDistrict')),
  area_id         TEXT NOT NULL,
  meeting_type_id TEXT NOT NULL REFERENCES public.meeting_types(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  meeting_date    DATE NOT NULL,
  sequence_no     INTEGER NOT NULL,
  code            TEXT NOT NULL,
  details         TEXT NOT NULL DEFAULT '',
  created_by      TEXT NOT NULL DEFAULT 'system',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (area_level, area_id, sequence_no)
);

COMMENT ON TABLE public.meetings IS 'Rekod mesyuarat setiap sesi mengikut kawasan Y/Z/R';
CREATE INDEX IF NOT EXISTS idx_meetings_area ON public.meetings(area_level, area_id);
CREATE INDEX IF NOT EXISTS idx_meetings_date ON public.meetings(meeting_date);
CREATE INDEX IF NOT EXISTS idx_meetings_type ON public.meetings(meeting_type_id);

DROP TRIGGER IF EXISTS trg_meetings_updated_at ON public.meetings;
CREATE TRIGGER trg_meetings_updated_at
  BEFORE UPDATE ON public.meetings
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

CREATE TABLE IF NOT EXISTS public.meeting_attendees (
  meeting_id    TEXT NOT NULL REFERENCES public.meetings(id) ON UPDATE CASCADE ON DELETE CASCADE,
  staff_type_id TEXT NOT NULL REFERENCES public.staff_checklist_types(id) ON UPDATE CASCADE ON DELETE CASCADE,
  attended      BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (meeting_id, staff_type_id)
);

COMMENT ON TABLE public.meeting_attendees IS 'Kehadiran jawatan bagi setiap rekod mesyuarat';

ALTER TABLE public.meeting_types       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_type_roles  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meetings            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_attendees   ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated read meeting_types" ON public.meeting_types;
CREATE POLICY "Allow authenticated read meeting_types"
  ON public.meeting_types FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow central write meeting_types" ON public.meeting_types;
CREATE POLICY "Allow central write meeting_types"
  ON public.meeting_types FOR ALL TO authenticated
  USING (public.is_central_user()) WITH CHECK (public.is_central_user());

DROP POLICY IF EXISTS "Allow authenticated read meeting_type_roles" ON public.meeting_type_roles;
CREATE POLICY "Allow authenticated read meeting_type_roles"
  ON public.meeting_type_roles FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow central write meeting_type_roles" ON public.meeting_type_roles;
CREATE POLICY "Allow central write meeting_type_roles"
  ON public.meeting_type_roles FOR ALL TO authenticated
  USING (public.is_central_user()) WITH CHECK (public.is_central_user());

DROP POLICY IF EXISTS "Allow authenticated read meetings" ON public.meetings;
CREATE POLICY "Allow authenticated read meetings"
  ON public.meetings FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow scoped write meetings" ON public.meetings;
CREATE POLICY "Allow scoped write meetings"
  ON public.meetings FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

DROP POLICY IF EXISTS "Allow authenticated read meeting_attendees" ON public.meeting_attendees;
CREATE POLICY "Allow authenticated read meeting_attendees"
  ON public.meeting_attendees FOR SELECT TO authenticated USING (public.is_sm_user());

DROP POLICY IF EXISTS "Allow scoped write meeting_attendees" ON public.meeting_attendees;
CREATE POLICY "Allow scoped write meeting_attendees"
  ON public.meeting_attendees FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());

-- ============================================================================
-- E-Budget — Sistem Anggaran Belanja (ย้ายจาก Google Apps Script "SAB D.Betong")
-- ============================================================================
-- ใช้ได้ทั้งแบบรันเดี่ยว (ฐานข้อมูลที่มีอยู่แล้ว) และเป็นส่วนท้ายของ schema.sql
-- Idempotent: รันซ้ำได้ ไม่ลบข้อมูลเดิม
-- ต้องรัน schema.sql หลักก่อน (ใช้ sm_set_updated_at, is_sm_user, is_sm_admin_or_central)
-- ============================================================================

-- 1) สิทธิ์เมนู E-Budget ตามบทบาท
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'role_permissions' AND column_name = 'ebudget'
  ) THEN
    ALTER TABLE public.role_permissions ADD COLUMN ebudget BOOLEAN NOT NULL DEFAULT TRUE;
    UPDATE public.role_permissions SET ebudget = FALSE WHERE role_name = 'Viewer';
  END IF;
END $$;

-- 2) หมวดงบประมาณหลัก (ชื่อหมวดเป็น PK: เปลี่ยนชื่อแล้วอัปเดตต่อเนื่องทุกตาราง)
CREATE TABLE IF NOT EXISTS public.eb_budget_types (
  name       TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE public.eb_budget_types IS 'E-Budget: หมวดงบประมาณหลัก (เดิมชีต "ประเภทงบประมาณ")';

-- 3) รายการงบประมาณย่อยในแต่ละหมวด
CREATE TABLE IF NOT EXISTS public.eb_categories (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  budget_type TEXT NOT NULL REFERENCES public.eb_budget_types(name) ON UPDATE CASCADE ON DELETE CASCADE,
  item_name   TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (budget_type, item_name)
);
COMMENT ON TABLE public.eb_categories IS 'E-Budget: รายการงบประมาณย่อยรายหมวด (เดิมชีต "หมวดหมู่รายการ")';

-- 4) รายรับ = งบที่ได้รับจัดสรร (หนึ่งรายการต่อหนึ่งหมวด/รายการ)
CREATE TABLE IF NOT EXISTS public.eb_income (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  budget_type TEXT NOT NULL,
  item        TEXT NOT NULL,
  allocated   NUMERIC(16,2) NOT NULL DEFAULT 0,
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (budget_type, item),
  FOREIGN KEY (budget_type, item) REFERENCES public.eb_categories(budget_type, item_name)
    ON UPDATE CASCADE ON DELETE RESTRICT
);
COMMENT ON TABLE public.eb_income IS 'E-Budget: งบที่ได้รับจัดสรร (เดิมชีต "บันทึกรายรับ")';

DROP TRIGGER IF EXISTS trg_eb_income_updated_at ON public.eb_income;
CREATE TRIGGER trg_eb_income_updated_at
  BEFORE UPDATE ON public.eb_income
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 5) รายจ่าย = รายการเบิกจ่าย
CREATE TABLE IF NOT EXISTS public.eb_expenses (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  budget_type TEXT NOT NULL,
  item        TEXT NOT NULL,
  amount      NUMERIC(16,2) NOT NULL,
  quarter     SMALLINT NOT NULL CHECK (quarter BETWEEN 1 AND 4),
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (budget_type, item) REFERENCES public.eb_categories(budget_type, item_name)
    ON UPDATE CASCADE ON DELETE RESTRICT
);
COMMENT ON TABLE public.eb_expenses IS 'E-Budget: รายการเบิกจ่าย (เดิมชีต "บันทึกรายจ่าย")';
CREATE INDEX IF NOT EXISTS idx_eb_expenses_type_item ON public.eb_expenses(budget_type, item);

DROP TRIGGER IF EXISTS trg_eb_expenses_updated_at ON public.eb_expenses;
CREATE TRIGGER trg_eb_expenses_updated_at
  BEFORE UPDATE ON public.eb_expenses
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 6) ข้อมูลตั้งต้น: 11 หมวดงบประมาณ (ตามระบบเดิม)
INSERT INTO public.eb_budget_types (name, sort_order) VALUES
  ('Anggaran Umum', 1),
  ('Anggaran Pejabat Daerah', 2),
  ('Anggaran Unit Politik Penyusun', 3),
  ('Anggaran Unit PR', 4),
  ('Anggaran Unit Pemuda', 5),
  ('Anggaran Unit Militir', 6),
  ('Anggaran Unit Ibu', 7),
  ('Anggaran Pembangunan', 8),
  ('Anggaran Kecemasan', 9),
  ('Anggaran Musibah', 10),
  ('Akumulasi Anggaran', 11)
ON CONFLICT (name) DO NOTHING;

-- 7) Row Level Security
ALTER TABLE public.eb_budget_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eb_categories   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eb_income       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eb_expenses     ENABLE ROW LEVEL SECURITY;

-- อ่าน: ผู้ใช้ที่ล็อกอินทุกคน
DROP POLICY IF EXISTS "eb read types" ON public.eb_budget_types;
CREATE POLICY "eb read types" ON public.eb_budget_types
  FOR SELECT TO authenticated USING (public.is_sm_user());
DROP POLICY IF EXISTS "eb read categories" ON public.eb_categories;
CREATE POLICY "eb read categories" ON public.eb_categories
  FOR SELECT TO authenticated USING (public.is_sm_user());
DROP POLICY IF EXISTS "eb read income" ON public.eb_income;
CREATE POLICY "eb read income" ON public.eb_income
  FOR SELECT TO authenticated USING (public.is_sm_user());
DROP POLICY IF EXISTS "eb read expenses" ON public.eb_expenses;
CREATE POLICY "eb read expenses" ON public.eb_expenses
  FOR SELECT TO authenticated USING (public.is_sm_user());

-- เขียน หมวด/รายการ/รายรับ: เฉพาะ Admin หรือผู้ใช้ระดับ Central
DROP POLICY IF EXISTS "eb admin write types" ON public.eb_budget_types;
CREATE POLICY "eb admin write types" ON public.eb_budget_types
  FOR ALL TO authenticated
  USING (public.is_sm_admin_or_central()) WITH CHECK (public.is_sm_admin_or_central());
DROP POLICY IF EXISTS "eb admin write categories" ON public.eb_categories;
CREATE POLICY "eb admin write categories" ON public.eb_categories
  FOR ALL TO authenticated
  USING (public.is_sm_admin_or_central()) WITH CHECK (public.is_sm_admin_or_central());
DROP POLICY IF EXISTS "eb admin write income" ON public.eb_income;
CREATE POLICY "eb admin write income" ON public.eb_income
  FOR ALL TO authenticated
  USING (public.is_sm_admin_or_central()) WITH CHECK (public.is_sm_admin_or_central());

-- เขียน รายจ่าย: ผู้ใช้ที่ล็อกอินทุกคน (เหมือนระบบเดิม)
DROP POLICY IF EXISTS "eb write expenses" ON public.eb_expenses;
CREATE POLICY "eb write expenses" ON public.eb_expenses
  FOR ALL TO authenticated
  USING (public.is_sm_user()) WITH CHECK (public.is_sm_user());
