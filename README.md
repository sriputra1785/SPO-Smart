# SM-Smart — Sistem Pengurusan Wilayah & Penduduk (GitHub Edition)

โปรเจกต์นี้ถูกแปลงจาก **Google Apps Script (`code.gs` + `HtmlService`)** ให้เป็นเว็บแอปพลิเคชันแบบ Full-Stack มาตรฐานที่พร้อมขึ้น **GitHub**, รันบน Node.js/Express และ Vite + React + TypeScript โดยไม่ต้องพึ่ง Google Sheets หรือ `google.script.run` อีกต่อไป

---

## โครงสร้างโปรเจกต์ (Project Architecture)

- **`server.ts`** — Express API Server หลัก (พอร์ต `3000`) เสิร์ฟทั้ง API (`/api/*`) และ React Frontend
- **`server/auth.ts`** — ระบบความปลอดภัย: `scrypt` + Random Salt Password Hashing, `timingSafeEqual`, Signed Bearer Tokens (`HMAC-SHA256`), และ 2FA OTP 6 หลักแบบสุ่มปลอดภัย
- **`server/db.ts`** — ระบบจัดเก็บข้อมูล JSON แบบ Atomic Write (`data/sm-smart-db.json` ซึ่งอยู่ใน `.gitignore` ไม่ถูก Push ขึ้น GitHub) พร้อมฟังก์ชันคำนวณ Dashboard, ทะเบียนราษฎร์, กลุ่มเป้าหมาย, การเงิน, รายงาน และโครงสร้างพื้นที่ Y/Z/R/KP
- **`server/notifications.ts`** — ระบบส่งข้อความแจ้งเตือนและรหัส 2FA ผ่าน Telegram Bot API
- **`src/services/api.ts`** — ศูนย์กลางการเรียก REST API แทนที่ `google.script.run` ทั้งหมด (เก็บ Bearer Token ไว้ใน Memory เพื่อความปลอดภัย)
- **`src/utils/exportUtils.ts`** — เครื่องมือส่งออกรายงาน Excel สรุป 3 ชีท, ฟอร์ม `Borang Kader Organisasi` และภาพ JPG (`html-to-image`)
- **`src/components/*`** — หน้าจอ React แยกส่วนชัดเจน (`LoginView`, `DashboardView`, `PopRegistrationView`, `IDCardView`, `PopGroupView`, `FinanceView`, `ReportView`, `SettingsView`)

> ทุกไฟล์และทุกฟังก์ชันสำคัญมีคำอธิบาย (JSDoc Comments) กำกับไว้ชัดเจนเพื่อความสะดวกในการพัฒนาและต่อยอดระบบในอนาคต

---

## บั๊กจากไฟล์ GAS เดิมที่ได้รับการแก้ไขแล้ว (Bugs Fixed)

1. **`PopGroup.html` (`editGroup`)**: แก้บั๊ก Modal ที่อ่านค่าจาก Input ผิด ID (`#g-name`/`#g-desc` แทน `#edit-g-name`/`#edit-g-desc`) และไม่ได้ส่ง `groupId` ไปอัปเดต
2. **`Dashboard.html` (`financeComparisonSection`)**: แก้บั๊กตารางเปรียบเทียบรายเดือนที่อ้าง ID ไม่มีอยู่จริง (`#financeCompareList`, `#colCompareLoc`) จนส่วนตารางถูกซ่อนไว้ตลอด ให้แสดงผลตารางเปรียบเทียบรายเดือนและราย R ได้สมบูรณ์
3. **`PopRegistration.html` & `Index.html`**:
   - แก้บั๊กผู้ใช้ระดับ `Central` (มี `areaId === ""`) ที่ติดเงื่อนไข early return จนโหลดรายชื่อ Mukim (R) ไม่ได้
   - กำจัดปัญหา Duplicate DOM ID จากการ include `PopRegistration` ซ้ำใน `Index.html` และ `Dashboard.html`
4. **`Finance.html`**:
   - แก้บั๊กปุ่ม **Tetapkan (Settings)** ที่ค้นหา `h2` แทน `h4` ทำให้ไม่แสดงสำหรับ `Central`
   - แก้บั๊ก `closeFinanceSettingsModal` ที่เรียก `loadFinanceTypes()` ซึ่งไม่มีอยู่จริง
   - แก้บั๊กการเลือกเดือนปัจจุบันอัตโนมัติ (เดิมเทียบชื่อเดือนภาษาไทยกับค่า `"01"-"12"`)
5. **`code.gs` (`saveBudgetYear`, `normalizeMonth`, `getRecentLogs`, `verify2FACode`, Auth)**:
   - แก้บั๊ก `saveBudgetYear` โหมดแก้ไขที่ไม่บันทึกค่า `isActive`
   - ย้าย `normalizeMonth` ออกจากภายในลูป `for` และกรอง `getRecentLogs` ตามสิทธิ์ผู้ใช้
   - ถอดรหัสผ่านแบบ Plaintext และ Backdoor `999999` ใน 2FA ออกทั้งหมด เปลี่ยนเป็น `scrypt` + Random OTP + First-Run Admin Setup
   - ปรับเงื่อนไขแสดงกลุ่ม (`getPopGroups`) ให้ตรงกับหน้า Dashboard
6. **`Report.html` (Export Excel / JPG / PDF)**:
   - แก้บั๊ก `parseInt` บนค่า `'-'` ที่ทำให้ได้ `NaN`
   - เปลี่ยนจาก `html2canvas` (ซึ่งไม่รองรับสี `oklch()` ของ Tailwind v4) มาใช้ `html-to-image` และ `@media print`

---

## การติดตั้งและใช้งาน (Setup & Run)

1. **ติดตั้ง Dependencies**
   ```bash
   npm install
   ```
2. **ตั้งค่าตัวแปรสภาพแวดล้อม**
   คัดลอกไฟล์ `.env.example` เป็น `.env` แล้วปรับค่าตามต้องการ:
   ```bash
   cp .env.example .env
   ```
   - `SESSION_SECRET`: คีย์สุ่มสำหรับลงนาม Token (แนะนำให้กำหนดใน Production)
   - `ADMIN_PASSCODE`: (ทางเลือก) กำหนดรหัสผ่านสำหรับบัญชี `admin` หากไม่กำหนด ระบบจะให้ตั้งค่า Admin คนแรกผ่านหน้าเว็บเมื่อเปิดใช้งานครั้งแรก (First-Run Setup)
3. **โหมดพัฒนา (Development)**
   ```bash
   npm run dev
   ```
4. **โหมด Production**
   ```bash
   npm run build
   npm start
   ```
   เซิร์ฟเวอร์จะเปิดทำงานที่พอร์ต `3000` (`http://localhost:3000`)
