-- ============================================================================
-- SPO-Smart — E-Area Module Schema
-- ============================================================================
-- ระบบบันทึกข้อมูลแบบฟอร์มยืดหยุ่น แยกตามพื้นที่ (จังหวัด/อำเภอ/ตำบล/หมู่บ้าน)
-- รันหลัง schema.sql หลักใน Supabase SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. เมนูแบบฟอร์ม (Admin ส่วนกลางสร้าง/แก้ไข)
CREATE TABLE IF NOT EXISTS public.ea_menus (
  menu_id      TEXT PRIMARY KEY DEFAULT ('menu_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  menu_name    TEXT NOT NULL,
  menu_slug    TEXT NOT NULL UNIQUE,
  description  TEXT NOT NULL DEFAULT '',
  icon         TEXT NOT NULL DEFAULT 'folder',
  sort_order   INT NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'deleted')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE public.ea_menus IS 'E-Area: เมนูแบบฟอร์มที่แอดมินส่วนกลางกำหนด';

DROP TRIGGER IF EXISTS trg_ea_menus_updated_at ON public.ea_menus;
CREATE TRIGGER trg_ea_menus_updated_at
  BEFORE UPDATE ON public.ea_menus
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 2. หมวดหมู่ในเมนู
CREATE TABLE IF NOT EXISTS public.ea_categories (
  category_id   TEXT PRIMARY KEY DEFAULT ('cat_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  menu_id       TEXT NOT NULL REFERENCES public.ea_menus(menu_id) ON DELETE CASCADE,
  category_name TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  sort_order    INT NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'deleted')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ea_categories_menu ON public.ea_categories(menu_id);

DROP TRIGGER IF EXISTS trg_ea_categories_updated_at ON public.ea_categories;
CREATE TRIGGER trg_ea_categories_updated_at
  BEFORE UPDATE ON public.ea_categories
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 3. คำถาม / ช่องกรอก
CREATE TABLE IF NOT EXISTS public.ea_questions (
  question_id    TEXT PRIMARY KEY DEFAULT ('q_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  category_id    TEXT NOT NULL REFERENCES public.ea_categories(category_id) ON DELETE CASCADE,
  question_label TEXT NOT NULL,
  field_type     TEXT NOT NULL DEFAULT 'short_text',
  description    TEXT NOT NULL DEFAULT '',
  unit           TEXT NOT NULL DEFAULT '',
  is_required    BOOLEAN NOT NULL DEFAULT FALSE,
  show_dashboard BOOLEAN NOT NULL DEFAULT FALSE,
  aggregation    TEXT NOT NULL DEFAULT 'none',
  config_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order     INT NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'deleted')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ea_questions_cat ON public.ea_questions(category_id);

DROP TRIGGER IF EXISTS trg_ea_questions_updated_at ON public.ea_questions;
CREATE TRIGGER trg_ea_questions_updated_at
  BEFORE UPDATE ON public.ea_questions
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 4. ตัวเลือกสำหรับ select/radio/checkbox
CREATE TABLE IF NOT EXISTS public.ea_question_options (
  option_id    TEXT PRIMARY KEY DEFAULT ('opt_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  question_id  TEXT NOT NULL REFERENCES public.ea_questions(question_id) ON DELETE CASCADE,
  option_label TEXT NOT NULL,
  option_value TEXT NOT NULL,
  sort_order   INT NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'deleted'))
);
CREATE INDEX IF NOT EXISTS idx_ea_qopts_q ON public.ea_question_options(question_id);

-- 5. เวอร์ชันแบบฟอร์มที่ publish แล้ว
CREATE TABLE IF NOT EXISTS public.ea_form_versions (
  form_version_id TEXT PRIMARY KEY DEFAULT ('fv_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  menu_id         TEXT NOT NULL REFERENCES public.ea_menus(menu_id) ON DELETE CASCADE,
  version_number  INT NOT NULL DEFAULT 1,
  schema_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_by    TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'archived'))
);
CREATE INDEX IF NOT EXISTS idx_ea_fv_menu ON public.ea_form_versions(menu_id);

-- 6. บันทึกข้อมูลต่อพื้นที่ + เมนู (แยกพื้นที่ชัดเจน)
CREATE TABLE IF NOT EXISTS public.ea_records (
  record_id       TEXT PRIMARY KEY DEFAULT ('rec_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  area_level      TEXT NOT NULL DEFAULT 'SubDistrict',
  area_id         TEXT NOT NULL,
  menu_id         TEXT NOT NULL REFERENCES public.ea_menus(menu_id) ON DELETE CASCADE,
  form_version_id TEXT,
  status          TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'approved', 'reopened')),
  created_by      TEXT NOT NULL DEFAULT '',
  updated_by      TEXT NOT NULL DEFAULT '',
  submitted_at    TIMESTAMPTZ,
  approved_by     TEXT,
  approved_at     TIMESTAMPTZ,
  reopened_at     TIMESTAMPTZ,
  reopened_by     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (area_level, area_id, menu_id)
);
CREATE INDEX IF NOT EXISTS idx_ea_records_area ON public.ea_records(area_level, area_id);
CREATE INDEX IF NOT EXISTS idx_ea_records_menu ON public.ea_records(menu_id);
CREATE INDEX IF NOT EXISTS idx_ea_records_status ON public.ea_records(status);

DROP TRIGGER IF EXISTS trg_ea_records_updated_at ON public.ea_records;
CREATE TRIGGER trg_ea_records_updated_at
  BEFORE UPDATE ON public.ea_records
  FOR EACH ROW EXECUTE FUNCTION public.sm_set_updated_at();

-- 7. ค่าคำตอบในแต่ละ record
CREATE TABLE IF NOT EXISTS public.ea_record_values (
  value_id     TEXT PRIMARY KEY DEFAULT ('val_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  record_id    TEXT NOT NULL REFERENCES public.ea_records(record_id) ON DELETE CASCADE,
  question_id  TEXT NOT NULL REFERENCES public.ea_questions(question_id) ON DELETE CASCADE,
  text_value   TEXT,
  number_value NUMERIC,
  json_value   JSONB,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (record_id, question_id)
);
CREATE INDEX IF NOT EXISTS idx_ea_rvals_rec ON public.ea_record_values(record_id);
CREATE INDEX IF NOT EXISTS idx_ea_rvals_q ON public.ea_record_values(question_id);

-- 8. สิทธิ์เมนู earea ใน role_permissions (idempotent)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'role_permissions'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'role_permissions' AND column_name = 'earea'
  ) THEN
    ALTER TABLE public.role_permissions ADD COLUMN earea BOOLEAN NOT NULL DEFAULT TRUE;
    UPDATE public.role_permissions SET earea = FALSE WHERE role_name = 'Viewer';
  END IF;
END $$;

-- RLS
ALTER TABLE public.ea_menus            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ea_categories       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ea_questions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ea_question_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ea_form_versions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ea_records          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ea_record_values    ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ea_menus','ea_categories','ea_questions','ea_question_options',
    'ea_form_versions','ea_records','ea_record_values'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "ea_auth_all_%s" ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY "ea_auth_all_%s" ON public.%I FOR ALL TO authenticated USING (public.is_sm_user()) WITH CHECK (public.is_sm_user())',
      t, t
    );
  END LOOP;
END $$;
