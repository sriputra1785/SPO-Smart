-- ============================================================================
-- Kewangan รายคน (Y / Z / R) — รันใน Supabase SQL Editor หลัง schema.sql (รันซ้ำได้)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.finance_member_records (
  year        TEXT NOT NULL,
  month       TEXT NOT NULL,
  type        TEXT NOT NULL,
  area_level  TEXT NOT NULL CHECK (area_level IN ('Province', 'District', 'SubDistrict')),
  area_id     TEXT NOT NULL,
  person_key  TEXT NOT NULL,              -- เลขบัตรประชาชน (ถ้าว่างใช้ uuid)
  full_name   TEXT NOT NULL DEFAULT '',
  id_card     TEXT NOT NULL DEFAULT '',
  position    TEXT NOT NULL DEFAULT '',   -- Tugas ณ ตอนบันทึก
  val1        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  val2        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  updated_by  TEXT NOT NULL DEFAULT 'system',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (year, month, type, area_level, area_id, person_key)
);

ALTER TABLE public.finance_member_records ENABLE ROW LEVEL SECURITY;

-- เข้าถึงได้เฉพาะพื้นที่ในขอบเขตของตนเอง (ใช้ฟังก์ชันสิทธิ์พื้นที่จาก schema.sql)
DROP POLICY IF EXISTS "Scoped access finance_member_records" ON public.finance_member_records;
CREATE POLICY "Scoped access finance_member_records"
  ON public.finance_member_records FOR ALL TO authenticated
  USING (public.sm_can_edit_staff_area(area_level, area_id))
  WITH CHECK (public.sm_can_edit_staff_area(area_level, area_id));

-- รวมยอดรายคนระดับ R เข้า finance_records (Dashboard / Laporan ใช้ตารางเดิม)
CREATE OR REPLACE FUNCTION public.sm_sync_finance_total()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_sub TEXT; v_type_name TEXT; v_id TEXT; v1 NUMERIC; v2 NUMERIC;
BEGIN
  IF NEW.area_level <> 'SubDistrict' THEN RETURN NEW; END IF;
  SELECT name INTO v_sub FROM public.sub_districts WHERE id = NEW.area_id;
  IF v_sub IS NULL THEN RETURN NEW; END IF;

  -- กันสองคนบันทึกพร้อมกันแล้วยอดรวมคลาดเคลื่อน
  PERFORM pg_advisory_xact_lock(hashtext(NEW.year || NEW.month || NEW.type || NEW.area_id));

  SELECT COALESCE(SUM(val1), 0), COALESCE(SUM(val2), 0) INTO v1, v2
  FROM public.finance_member_records
  WHERE year = NEW.year AND month = NEW.month AND type = NEW.type
    AND area_level = 'SubDistrict' AND area_id = NEW.area_id;

  -- ข้อมูลเก่าอาจเก็บ type เป็นชื่อประเภท
  SELECT name INTO v_type_name FROM public.finance_types WHERE id = NEW.type;
  SELECT record_id INTO v_id FROM public.finance_records
  WHERE year = NEW.year AND month = NEW.month AND subdistrict = v_sub AND type IN (NEW.type, v_type_name)
  ORDER BY (type = NEW.type) DESC LIMIT 1;

  IF v_id IS NULL THEN
    INSERT INTO public.finance_records (record_id, year, month, type, subdistrict, val1, val2, updated_by)
    VALUES ('FR' || gen_random_uuid(), NEW.year, NEW.month, NEW.type, v_sub, v1, v2, NEW.updated_by);
  ELSE
    UPDATE public.finance_records SET val1 = v1, val2 = v2, updated_by = NEW.updated_by WHERE record_id = v_id;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_finance_member_total ON public.finance_member_records;
CREATE TRIGGER trg_finance_member_total
  AFTER INSERT OR UPDATE ON public.finance_member_records
  FOR EACH ROW EXECUTE FUNCTION public.sm_sync_finance_total();

-- เมื่อลบยอดรวมของ R (เช่น reset ข้อมูลใน Tetapan) ให้ลบรายการรายคนของ R นั้นด้วย
CREATE OR REPLACE FUNCTION public.sm_clear_finance_members()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.finance_member_records m
  USING public.sub_districts sd
  WHERE sd.name = OLD.subdistrict AND m.area_level = 'SubDistrict' AND m.area_id = sd.id
    AND m.year = OLD.year AND m.month = OLD.month
    AND (m.type = OLD.type OR m.type IN (SELECT id FROM public.finance_types WHERE name = OLD.type));
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS trg_finance_records_clear_members ON public.finance_records;
CREATE TRIGGER trg_finance_records_clear_members
  AFTER DELETE ON public.finance_records
  FOR EACH ROW EXECUTE FUNCTION public.sm_clear_finance_members();
