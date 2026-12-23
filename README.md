# Com7 Recruitment Tracking

ระบบติดตามการสรรหาพนักงาน: ดูว่าแต่ละสาขาขาดคนตำแหน่งไหน นับ TAT (วันที่แจ้งสรรหา → วันที่ Offer) อัตโนมัติ
และบอก Meet / Not Meet ใช้ Google Sheet เป็นที่เก็บข้อมูลหลัก deploy บน Vercel

- เอกสารออกแบบ: [docs/superpowers/specs/2026-11-17-recruitment-tracking-design.md](docs/superpowers/specs/2026-11-17-recruitment-tracking-design.md)
- หน้าหลัก: Dashboard, ติดตามการสรรหา (Offer / Turndown / ขอ Cancel-Hold), Offer เพิ่ม, Hired, กำลังพล, พนักงานปัจจุบัน,
  Hold, รายชื่อลาออก, Report, อนุมัติ, ประมวลผลข้อมูล, Master Data และกำหนดสิทธิ์ผู้ใช้

## ลองรันในเครื่อง (ไม่ต้องมี Google)

ต้องมี Node 22+ และ pnpm

```bash
pnpm install
cp .env.example .env.local      # แล้วใส่ AUTH_SECRET (สุ่มด้วย: npx auth secret)
pnpm dev
```

เปิด http://localhost:3000 แล้วใช้ "เข้าสู่ระบบแบบทดสอบ" ด้วยอีเมลตัวอย่าง:

| อีเมล | บทบาท |
|---|---|
| `ju@example.com` | ผู้ดูแลระบบ (super_admin) |
| `mind@example.com`, `ploy@example.com` | TA |
| `boss@example.com` | ผู้ดูรายงาน (ทุกภาค) |
| `north@example.com` | ผู้ดูรายงาน (เฉพาะภาคเหนือ) |

ข้อมูลตัวอย่างอยู่ใน `src/lib/repo/fixtures.ts` (สมมติว่าวันนี้คือ 17/11/2026) และจะรีเซ็ตทุกครั้งที่รีสตาร์ต

## คำสั่งที่ใช้บ่อย

| คำสั่ง | ทำอะไร |
|---|---|
| `pnpm test` | รัน unit test |
| `pnpm lint` | ตรวจโค้ด |
| `pnpm build` | build สำหรับ production |
| `pnpm sheet:setup [admin@email]` | สร้าง/อัปเดตโครง Google Sheet (รันซ้ำได้) |
| `pnpm sheet:seed` | ใส่ข้อมูลตัวอย่างลง **Sheet ทดสอบ** เท่านั้น |
| `pnpm quota:import "<ไฟล์>.xlsx"` | แปลงรายงาน Quota Branch จาก HR เป็นข้อมูลพร้อมวางใน Sheet (ดูด้านล่าง) |

## ต่อกับ Google Sheet จริง

1. **Google Cloud project** — ไปที่ https://console.cloud.google.com สร้าง project แล้วเปิด **Google Sheets API**
2. **Service account** — IAM & Admin → Service Accounts → Create → เข้าไปที่ Keys → Add key → JSON
   - เอา `client_email` ใส่ `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - เอา `private_key` ใส่ `GOOGLE_PRIVATE_KEY` (ใส่ทั้งก้อน รวม `\n`)
3. **สร้าง Google Sheet เปล่า** แล้วกด Share ให้อีเมล service account เป็น **Editor**
   เอา ID จาก URL (`/spreadsheets/d/<ID>/edit`) ใส่ `SHEET_ID`
4. **OAuth สำหรับล็อกอิน** — APIs & Services → Credentials → Create OAuth client ID → Web application
   - Authorized redirect URIs: `http://localhost:3000/api/auth/callback/google` และ `https://<โดเมนบน Vercel>/api/auth/callback/google`
   - ใส่ค่าใน `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`
5. ตั้ง `DATA_SOURCE=sheets` ใน `.env.local` แล้วรัน
   ```bash
   pnpm sheet:setup your.email@company.com
   ```
   ระบบจะสร้างแท็บทั้งหมด หัวคอลัมน์ รูปแบบวันที่ dd/mm/yyyy ค่า Settings เริ่มต้น และเพิ่มอีเมลนี้เป็นผู้ดูแลระบบคนแรก
6. เพิ่มผู้ใช้คนอื่นในแท็บ `Users` (email, name, role = `super_admin` / `ta` / `viewer`, scope ว่าง = เห็นทุกภาค, active = TRUE)

> แท็บที่ระบบดูแล (Requisitions, Offers, StatusLog ฯลฯ) ถูกตั้งเป็น "เตือนก่อนแก้" — แก้ได้ แต่ควรแก้ผ่านเว็บ
> หลังแก้ Sheet ตรงๆ กดปุ่ม **รีเฟรชข้อมูล** บนเว็บ (ล่างสุดของแถบเมนูซ้าย หรือมุมขวาบนบนมือถือ) ไม่งั้นรอ ~1 นาที
>
> เพิ่มคอลัมน์ของตัวเอง (เช่น หมายเหตุ) ต่อท้ายแท็บได้ เวลาแก้ข้อมูลผ่านเว็บ ระบบเขียนเฉพาะช่องที่เปลี่ยน ไม่แตะคอลัมน์อื่น

## ข้อมูลตั้งต้นจากรายงาน Quota Branch (HR)

ใช้ตอนเริ่มระบบ: เอาสาขา ตำแหน่ง และอัตราที่ขาดจากรายงานกำลังพลของ HR เข้า Sheet

1. เปิดไฟล์ `Quota Branch <วันที่>.xls` ใน Excel แล้ว **Save As เป็น .xlsx** (ไฟล์ .xls รุ่นเก่าสคริปต์อ่านไม่ได้)
2. รัน
   ```bash
   pnpm quota:import "Quota Branch 11 Nov 2026.xlsx"
   ```
   วันที่ของรายงานอ่านจากชื่อไฟล์ ถ้าชื่อไฟล์ไม่มีวันที่ให้ใส่ `--date=2026-11-11`

   กติกาเพิ่มเติม:
   - **ร้านที่ไม่นำเข้า** — รหัสร้านใน [src/lib/import/excluded-shops.ts](src/lib/import/excluded-shops.ts) (ตอนนี้คือ 641 Drop Point iCare)
     ไม่ถูกสร้างเป็นสาขา โควต้า หรือตำแหน่งว่าง
   - **ร้านที่ปิดแล้วยังปิดอยู่** — สคริปต์อ่านแท็บ `Branches` ใน Sheet (ตาม `SHEET_ID` ใน `.env.local`) ร้านที่เป็น `Closed` อยู่แล้ว
     จะยังเป็น `Closed` พร้อมวันปิดเดิม แม้ไฟล์ HR จะไม่ได้เขียน "(ปิด…)" ไว้ (ถ้าไฟล์ HR เขียนวันปิดมา ใช้วันของ HR)
     ร้านที่เปิดใหม่จริงให้แก้ `status` ในแท็บ `Branches` เป็น `Open` และลบ `close_date` ก่อนรัน · ใส่ `--no-sheet` ถ้าไม่ต้องการให้อ่าน Sheet
3. ได้ไฟล์ `... - import.xlsx` ข้างไฟล์เดิม มี 3 แท็บ หัวคอลัมน์ตรงกับ Sheet:
   - `Branches` ทุกสาขา (ภาค 8 ภาคและจังหวัดตามไฟล์ HR, กลุ่มร้านอยู่ใน brand)
   - `Positions` ทุกตำแหน่ง ใช้รหัสจากชีต Quota01_Summary (BSM, PIA, ABSM …) — `sla_days` ว่าง = ใช้ค่าเริ่มต้น
   - `Import_Initial` 1 แถวต่อ 1 อัตราที่ขาด (โควต้า − คนปัจจุบัน) สถานะ Vacancy วันที่แจ้งสรรหา = วันที่ของรายงาน
     ตำแหน่งที่คนเกินโควต้าไม่ถูกนำเข้า
   - `Quota` โควต้ากับคนปัจจุบันของทุกสาขา × ตำแหน่ง ใช้แสดงในหน้า "กำลังพล"
4. ตรวจไฟล์ แล้วคัดลอกแต่ละแท็บไปวางใน Sheet (แทนข้อมูลตัวอย่างใน `Branches` / `Positions`, ต่อท้ายใน `Import_Initial`, และ**วางทับทั้งแท็บ `Quota`** ทุกครั้ง เพราะแต่ละไฟล์คือภาพล่าสุดของ HR)
5. ใส่ TA ผู้รับผิดชอบในแท็บ `RecruiterAssignments` (สาขา → อีเมล TA) ก่อน แล้วกด **ประมวลผล** ในหน้า Process
   ตำแหน่งที่สร้างจะได้ TA ตามที่กำหนด (ถ้ายังไม่กำหนดจะเป็น "ยังไม่มีเจ้าของ")

> TAT ของตำแหน่งจากไฟล์นี้นับจากวันที่ของรายงาน เพราะไฟล์ไม่มีวันที่ตำแหน่งเริ่มว่างจริง

## Deploy บน Vercel

- ใช้งานในบริษัทควรใช้แผน **Pro** (แผน Hobby ห้ามใช้เชิงพาณิชย์)
- ตั้ง Environment Variables: `DATA_SOURCE=sheets`, `SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`,
  `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` (**ห้าม** ตั้ง `AUTH_DEV_LOGIN` บน production — และถึงตั้งไว้ระบบก็ไม่เปิดให้)
- ตั้งค่าโปรเจ็ค (region, cron รายคืน) อยู่ใน `vercel.ts` ที่เดียว ห้ามมี `vercel.json` คู่กัน Vercel ไม่รองรับสองไฟล์พร้อมกัน
- Preview deployment ควรชี้ไปที่ Sheet ทดสอบ ไม่ใช่ Sheet จริง
- เข้าด้วยชื่อผู้ใช้/รหัสผ่าน (ใช้ระหว่างยังไม่มี Google OAuth ได้): รัน `pnpm sheet:setup` เพื่อสร้างแท็บ `Logins` (หรือสร้างเองโดยมีหัวคอลัมน์
  `username`, `email`, `password_hash`) แล้วผู้ดูแลระบบตั้งชื่อ/รหัสผ่าน/สิทธิ์ได้ที่หน้า "กำหนดสิทธิ์ผู้ใช้" โดยไม่ต้องมีบัญชี Google ระบบจะเพิ่มผู้ใช้
  `ชื่อ@login.local` ในแท็บ Users ให้ (แก้ขอบเขตหรือปิดบัญชีได้ที่นั่น) ฟอร์มจะขึ้นที่หน้า login เมื่อมีอย่างน้อย 1 บัญชี รหัสผ่านเก็บเป็น hash เท่านั้น

## โครงสร้างโค้ด

```
src/lib/domain/   กติกาธุรกิจ (วันที่, TAT, aging, สิทธิ์, หน้า tracking) — pure function มี test
src/lib/sheets/   โครงแท็บ + การแปลงแถว Sheet ↔ object
src/lib/repo/     ชั้นอ่าน/เขียนข้อมูล: MemoryRepo (ตัวอย่าง) / SheetsRepo (Google Sheets)
src/app/          หน้าเว็บ (Next.js App Router)
scripts/          setup / seed Google Sheet
tests/            unit test (Vitest)
```
