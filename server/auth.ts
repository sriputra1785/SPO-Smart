/**
 * ============================================================================
 * server/auth.ts — ระบบยืนยันตัวตน, เข้ารหัสรหัสผ่าน, 2FA และ Session Token
 * ============================================================================
 * แทนที่ระบบ Login เดิมใน code.gs ที่เก็บรหัสผ่าน Plaintext และมี Backdoor 2FA ('999999')
 * มาตรฐานความปลอดภัยที่ใช้:
 * 1. เข้ารหัสรหัสผ่านด้วย crypto.scryptSync + Salt แบบสุ่มต่อผู้ใช้
 * 2. เปรียบเทียบ Hash ด้วย crypto.timingSafeEqual ป้องกัน Timing Attack
 * 3. ออก Bearer Token (HMAC-SHA256) เก็บใน Memory ของ Client (ไม่เก็บใน localStorage)
 * 4. ระบบ 2FA สร้างรหัส OTP 6 หลักแบบสุ่มจริง มีอายุ 10 นาที และจำกัดจำนวนครั้งที่ลองผิด
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AreaLevel, PublicUser, UserRecord } from './types.ts';

/** คีย์สำหรับลงนาม Token (อ่านจาก .env หรือสุ่มใหม่ใน Memory หากไม่ได้ตั้งค่าไว้) */
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

/** อายุของ Session Token (12 ชั่วโมง) */
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

/** โครงสร้างข้อมูลที่เก็บใน Pending 2FA Store */
interface Pending2FAEntry {
  code: string;
  expiresAt: number;
  attempts: number;
  user: PublicUser;
}

/** หน่วยความจำชั่วคราวสำหรับเก็บรหัส 2FA (แทน CacheService.getScriptCache ของ GAS) */
const pending2FAStore = new Map<string, Pending2FAEntry>();

/** ระดับสิทธิ์ตามลำดับขั้นขององค์กร (เรียงจากสูงไปต่ำ) */
export const LEVEL_HIERARCHY: AreaLevel[] = [
  'Central',
  'Province',
  'District',
  'SubDistrict',
  'Village',
];

/**
 * แปลงรหัสผ่าน Plaintext ให้เป็นรูปแบบ "salt:hash" ด้วย scrypt
 * @param password รหัสผ่านดิบจากผู้ใช้
 * @returns สตริงรูปแบบ salt:hash ที่ปลอดภัยสำหรับบันทึกลงฐานข้อมูล
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * ตรวจสอบรหัสผ่านว่าตรงกับ Hash ที่บันทึกไว้หรือไม่
 * @param password รหัสผ่านที่ผู้ใช้กรอก
 * @param storedHash ค่า "salt:hash" ในฐานข้อมูล
 * @returns true หากรหัสผ่านถูกต้อง
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

/**
 * แปลง UserRecord ให้เป็น PublicUser โดยตัด passwordHash ออกก่อนส่งให้ Frontend
 * @param user ข้อมูลผู้ใช้ฉบับเต็มจากฐานข้อมูล
 * @returns ข้อมูลผู้ใช้ที่ไม่มีรหัสผ่าน
 */
export function toPublicUser(user: UserRecord): PublicUser {
  return {
    username: user.username,
    name: user.name,
    email: user.email,
    role: user.role,
    level: user.level,
    areaId: user.areaId,
    require2FA: user.require2FA,
    menuPermissions: user.menuPermissions,
  };
}

/**
 * สร้าง Bearer Token แบบ Signed HMAC-SHA256 สำหรับยืนยันตัวตนในทุก Request
 * @param user ข้อมูลผู้ใช้ที่ผ่านการยืนยันตัวตนแล้ว
 * @returns สตริง Token รูปแบบ base64urlPayload.signature
 */
export function signSessionToken(user: PublicUser): string {
  const payload = {
    username: user.username,
    role: user.role,
    level: user.level,
    areaId: user.areaId,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

/**
 * ตรวจสอบความถูกต้องและวันหมดอายุของ Bearer Token
 * @param token สตริง Token จาก Header "Authorization: Bearer <token>"
 * @returns ข้อมูล Payload หาก Token ถูกต้องและยังไม่หมดอายุ มิฉะนั้นคืน null
 */
export function verifySessionToken(
  token: string,
): { username: string; role: string; level: AreaLevel; areaId: string; exp: number } | null {
  if (!token || !token.includes('.')) return null;
  const [encodedPayload, signature] = token.split('.');
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * สร้างรหัส 2FA แบบสุ่ม 6 หลักและเก็บไว้ใน Memory (อายุ 10 นาที)
 * (แก้ไขบั๊กความปลอดภัยเดิมของ GAS ที่มีรหัสผ่านลัด '999999')
 * @param user ข้อมูลผู้ใช้ที่เปิดใช้งาน 2FA
 * @returns รหัส 6 หลักสำหรับส่งไปยังช่องทางแจ้งเตือน
 */
export function createPending2FA(user: PublicUser): string {
  const code = crypto.randomInt(100000, 999999).toString();
  pending2FAStore.set(user.username, {
    code,
    expiresAt: Date.now() + 10 * 60 * 1000,
    attempts: 0,
    user,
  });
  return code;
}

/**
 * ตรวจสอบรหัส 2FA ที่ผู้ใช้กรอก
 * @param username ชื่อผู้ใช้
 * @param code รหัส 6 หลักที่ผู้ใช้กรอก
 * @returns ผลลัพธ์การยืนยัน พร้อมข้อมูลผู้ใช้หากสำเร็จ
 */
export function validatePending2FA(
  username: string,
  code: string,
): { success: boolean; user?: PublicUser; message?: string } {
  const entry = pending2FAStore.get(username);
  if (!entry) {
    return { success: false, message: 'Kod 2FA telah tamat tempoh atau tidak dijumpai. Sila log masuk semula.' };
  }
  if (Date.now() > entry.expiresAt) {
    pending2FAStore.delete(username);
    return { success: false, message: 'Kod 2FA telah tamat tempoh. Sila log masuk semula.' };
  }
  entry.attempts += 1;
  if (entry.attempts > 5) {
    pending2FAStore.delete(username);
    return { success: false, message: 'Terlalu banyak percubaan gagal. Sila log masuk semula.' };
  }

  const codeBuf = Buffer.from(code.trim());
  const storedBuf = Buffer.from(entry.code);
  if (codeBuf.length === storedBuf.length && crypto.timingSafeEqual(codeBuf, storedBuf)) {
    pending2FAStore.delete(username);
    return { success: true, user: entry.user };
  }

  return { success: false, message: 'Kod 2FA tidak sah. Sila cuba lagi.' };
}

/** ขยายชนิดของ Express Request ให้เก็บข้อมูลผู้ใช้ที่ยืนยันตัวตนแล้ว */
export interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
}

/**
 * Factory สร้าง Middleware สำหรับตรวจสอบ Bearer Token และดึงข้อมูลผู้ใช้ล่าสุดจากฐานข้อมูล
 * @param findUserByUsername ฟังก์ชันค้นหาผู้ใช้จาก DB
 */
export function createRequireAuth(
  findUserByUsername: (username: string) => Promise<UserRecord | undefined> | UserRecord | undefined,
) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ success: false, message: 'Sila log masuk terlebih dahulu (Token diperlukan).' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const verified = verifySessionToken(token);
    if (!verified) {
      res.status(401).json({ success: false, message: 'Sesi tamat tempoh atau tidak sah.' });
      return;
    }

    try {
      const dbUser = await findUserByUsername(verified.username);
      if (!dbUser) {
        res.status(401).json({ success: false, message: 'Akaun pengguna tidak lagi wujud.' });
        return;
      }

      req.authUser = toPublicUser(dbUser);
      next();
    } catch (err) {
      console.error('Auth lookup error:', err);
      res.status(500).json({ success: false, message: 'Ralat pengesahan pengguna pada pelayan.' });
    }
  };
}

/**
 * Middleware ตรวจสอบว่าผู้ใช้ต้องอยู่ระดับ Central เท่านั้น
 */
export function requireCentral(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.level !== 'Central') {
    res.status(403).json({ success: false, message: 'Akses terhad kepada pengguna peringkat Pusat (Central) sahaja.' });
    return;
  }
  next();
}

/**
 * Middleware ตรวจสอบว่าผู้ใช้ต้องเป็น Central หรือมีบทบาท Admin
 */
export function requireAdminOrCentral(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || (req.authUser.level !== 'Central' && req.authUser.role !== 'Admin')) {
    res.status(403).json({ success: false, message: 'Memerlukan kebenaran Pentadbir (Admin) atau Pusat.' });
    return;
  }
  next();
}
