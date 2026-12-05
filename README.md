# SM-Smart — Sistem Pengurusan Wilayah & Penduduk (GitHub Edition)

โปรเจกต์นี้ถูกแปลงจาก **Google Apps Script (`code.gs` + `HtmlService`)** ให้เป็นเว็บแอปพลิเคชันแบบ Full-Stack มาตรฐานที่พร้อมขึ้น **GitHub**, รันบน Node.js/Express และ Vite + React + TypeScript โดยไม่ต้องพึ่ง Google Sheets หรือ `google.script.run` อีกต่อไป

---

## โครงสร้างโปรเจกต์ (Project Architecture)

- **`server.ts`** — Express API Server หลัก (พอร์ต `3000`) เสิร์ฟทั้ง API (`/api/*`) และ React Frontend
- **`server/auth.ts`** — ระบบความปลอดภัย: `scrypt` + Random Salt Password Hashing, `timingSafeEqual`, Signed Bearer Tokens (`HMAC-SHA256`), และ 2FA OTP 6 หลักแบบสุ่มปลอดภัย
- **`server/supabase.ts`** — ตัวเชื่อมต่อฐานข้อมูล **Supabase PostgreSQL** (`@supabase/supabase-js`) พร้อม Row Mappers
- **`supabase/schema.sql`** — สคริปต์ SQL สำหรับสร้างตาราง, Indexes, Triggers, Views, RLS และข้อมูลตั้งต้นบน Supabase
- **`server/db.ts`** — ระบบจัดเก็บข้อมูลแบบ Dual-Mode (ใช้ **Supabase PostgreSQL** เมื่อตั้งค่า `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` และสลับเป็นไฟล์ JSON `data/sm-smart-db.json` อัตโนมัติเมื่อไม่ได้ตั้งค่า)
- **`server/notifications.ts`** — ระบบส่งข้อความแจ้งเตือนผ่าน Telegram Bot API
- **`src/services/api.ts`** — ศูนย์กลางการเรียก REST API แทนที่ `google.script.run` ทั้งหมด (เก็บ Bearer Token ไว้ใน Memory เพื่อความปลอดภัย)
- **`src/utils/exportUtils.ts`** — เครื่องมือส่งออกรายงาน Excel สรุป 3 ชีท, ฟอร์ม `Borang Kader Organisasi` และภาพ JPG (`html-to-image`)
- **`src/components/*`** — หน้าจอ React แยกส่วนชัดเจน (`LoginView`, `DashboardView`, `PopRegistrationView`, `IDCardView`, `PopGroupView`, `FinanceView`, `ReportView`, `SettingsView`)

> ทุกไฟล์และทุกฟังก์ชันสำคัญมีคำอธิบาย (JSDoc Comments) กำกับไว้ชัดเจนเพื่อความสะดวกในการพัฒนาและต่อยอดระบบในอนาคต

---

## การติดตั้งและใช้งาน (Setup & Run)

### 1. เตรียมฐานข้อมูลบน Supabase
1. สร้างโปรเจกต์ใหม่บน [Supabase](https://supabase.com/)
2. เปิด **SQL Editor** แล้วคัดลอกเนื้อหาทั้งหมดจาก `supabase/schema.sql` ไปวางและกด **Run**
3. ไปที่ **Project Settings → API** เพื่อคัดลอก `Project URL` (`SUPABASE_URL`) และ `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`)

### 2. รันบนเครื่อง (Local Development)
1. **ติดตั้ง Dependencies**
   ```bash
   npm install
   ```
2. **ตั้งค่าตัวแปรสภาพแวดล้อม (`.env`)**
   ```bash
   cp .env.example .env
   ```
   ใส่ค่าในไฟล์ `.env`:
   - `SUPABASE_URL`: URL ของโปรเจกต์ Supabase
   - `SUPABASE_SERVICE_ROLE_KEY`: Service Role Key ของ Supabase (เก็บฝั่ง Server เท่านั้น ห้ามใส่ `VITE_`)
   - `SESSION_SECRET`: คีย์สุ่มสำหรับลงนาม Token (แนะนำให้กำหนดใน Production)
   - `ADMIN_PASSCODE`: (ทางเลือก) กำหนดรหัสผ่านสำหรับบัญชี `admin` หากไม่กำหนด ระบบจะให้ตั้งค่าผ่านหน้า Login ครั้งแรก
3. **เปิดโหมดพัฒนา**
   ```bash
   npm run dev
   ```
   เปิดเบราว์เซอร์ไปที่ `http://localhost:3000`

---

## การอัปโหลดขึ้น GitHub และ Deploy (GitHub & Production Deploy)

### ขั้นที่ 1: นำโค้ดขึ้น GitHub
```bash
git init
git add .
git commit -m "Initial commit: SM-Smart with Supabase"
git branch -M main
git remote add origin https://github.com/<ชื่อผู้ใช้>/<ชื่อ-repo>.git
git push -u origin main
```
> ไฟล์ `.env`, `node_modules/`, `dist/` และ `data/` ถูกระบุใน `.gitignore` แล้ว จะไม่ถูกอัปโหลดขึ้น GitHub เพื่อความปลอดภัย

### ขั้นที่ 2: Deploy แอปแบบ Full-Stack (แนะนำ: Render / Railway / Fly.io / VPS)
เนื่องจากระบบนี้มี Express Backend (`/api/*`) เพื่อความปลอดภัยของคีย์ Supabase **ไม่สามารถใช้ GitHub Pages อย่างเดียวได้** ให้เชื่อมต่อ Repository จาก GitHub เข้ากับแพลตฟอร์ม Node.js Cloud เช่น **Render** หรือ **Railway**:
- **Build Command:** `npm install && npm run build`
- **Start Command:** `NODE_ENV=production npm start` (ต้องใช้ Node.js v22 ขึ้นไป หรือรันผ่าน `npx tsx server.ts`)
- **Environment Variables:**
  - `NODE_ENV=production`
  - `SUPABASE_URL=<URL จาก Supabase>`
  - `SUPABASE_SERVICE_ROLE_KEY=<Service Role Key จาก Supabase>`
  - `SESSION_SECRET=<สตริงสุ่มแบบยาว>`
  - `PORT=3000` (หรือปล่อยให้แพลตฟอร์มกำหนดอัตโนมัติ)

