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
