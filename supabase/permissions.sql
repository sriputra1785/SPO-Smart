-- ============================================================================
-- supabase/permissions.sql — เพิ่มคอลัมน์สิทธิ์เมนู E-MS และ Senarai Semak Kakitangan
-- รันใน Supabase → SQL Editor (รันซ้ำได้ ไม่ทำข้อมูลเดิมหาย)
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='role_permissions' AND column_name='ems') THEN
    ALTER TABLE public.role_permissions ADD COLUMN ems BOOLEAN NOT NULL DEFAULT TRUE;
    UPDATE public.role_permissions SET ems = FALSE WHERE role_name = 'Viewer';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='role_permissions' AND column_name='staffcheck') THEN
    ALTER TABLE public.role_permissions ADD COLUMN staffcheck BOOLEAN NOT NULL DEFAULT TRUE;
  END IF;
END $$;
