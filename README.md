# SPO-Smart — Sistem Pengurusan Wilayah & Penduduk

ระบบบริหารจัดการข้อมูลเขตพื้นที่ ประชากร/นักเรียน บัตรประจำตัว กลุ่มงาน การเงิน และรายงาน ที่พร้อมอัปโหลดขึ้น **GitHub** และ Deploy บน **GitHub Pages** ได้โดยตรงร่วมกับฐานข้อมูล **Supabase**

---

## โครงสร้างไฟล์หลักสำหรับ GitHub + Supabase

- **`.github/workflows/deploy.yml`** — GitHub Actions สำหรับ Build และ Deploy ขึ้น GitHub Pages อัตโนมัติ
- **`supabase/schema.sql`** — สคริปต์ SQL สำหรับสร้างตาราง, RPC, Functions, Triggers และ Row Level Security (RLS) บน Supabase
- **`src/services/supabaseClient.ts`** — ตัวเชื่อมต่อ Supabase จากฝั่งเว็บโดยตรงสำหรับโหมด GitHub Pages (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`)
- **`src/services/api.ts`** — ตัวกลางเรียกข้อมูล (สลับระหว่างโหมด GitHub Pages + Supabase กับโหมด Local Dev ให้อัตโนมัติ)
- **`src/components/*`** — หน้าจอหลักทั้งหมด (`LoginView`, `DashboardView`, `PopRegistrationView`, `IDCardView`, `PopGroupView`, `FinanceView`, `ReportView`, `SettingsView`)
- **`src/utils/exportUtils.ts`** — ระบบส่งออกรายงาน Excel (.xlsx) และรูปภาพ (.jpg)
- **`server.ts` & `server/*`** — เซิร์ฟเวอร์จำลองสำหรับรันทดสอบในเครื่อง (`npm run dev`)

---

## การ Deploy บน GitHub Pages โดยตรง

1. **เตรียมฐานข้อมูลบน Supabase**
   - เปิด **SQL Editor** ใน [Supabase](https://supabase.com/) แล้ววางโค้ดทั้งหมดจากไฟล์ `supabase/schema.sql` กด **Run**
   - ไปที่ **Authentication → Providers → Email** แล้ว **ปิด (OFF) "Confirm email"** เพื่อรองรับการสร้าง Admin ครั้งแรกและการเข้าสู่ระบบด้วย Username/Password ทันที
   - ไปที่ **Project Settings → API** แล้วคัดลอก **Project URL** และ **`anon` `public` key** (*ห้ามใช้ `service_role` key บน GitHub Pages*)

2. **ตั้งค่า GitHub Repository**
   - ไปที่ GitHub Repo → **Settings → Secrets and variables → Actions** เพิ่มค่า 2 ตัวนี้:
     - `VITE_SUPABASE_URL` = Project URL จาก Supabase
     - `VITE_SUPABASE_ANON_KEY` = `anon` `public` key จาก Supabase
   - ไปที่ **Settings → Pages → Build and deployment** เปลี่ยน **Source** เป็น **`GitHub Actions`**

3. **อัปโหลดโค้ดขึ้น GitHub (`main`)**
   ```bash
   git add .
   git commit -m "Deploy SPO-Smart on GitHub Pages"
   git push -u origin main
   ```
   GitHub Actions จะสั่ง Build (`npm run build`) และเผยแพร่ขึ้น GitHub Pages ให้อัตโนมัติ

---

## การรันทดสอบในเครื่อง (Local Development — ทางเลือก)

```bash
npm install
cp .env.example .env
npm run dev
```
เปิดเบราว์เซอร์ที่ `http://localhost:3000`

