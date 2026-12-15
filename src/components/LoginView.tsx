/**
 * ============================================================================
 * src/components/LoginView.tsx — หน้าเข้าสู่ระบบ (Colorful Responsive Split UI)
 * ============================================================================
 * ออกแบบให้รองรับทั้งสมาร์ทโฟนและเดสก์ท็อป:
 * 1. แสดงเฉพาะโลโก้และชื่อ "SPO-Smart" ตามที่ผู้ใช้ต้องการ (ไม่มีข้อความอธิบายส่วนเกิน)
 * 2. ใช้โทนสีสันสดใสแบบ Emerald / Teal / Indigo Gradient ทั้งบนพื้นหลังมือถือและแผงเดสก์ท็อป
 * 3. เข้าสู่ระบบด้วย Username และ Password เท่านั้น
 */

import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import heroImageUrl from '../assets/images/login_civic_architecture_1796470302526.jpg';
import {
  cancelLogin2FA,
  loginUser,
  resendLogin2FA,
  setAuthToken,
  setupInitialAdmin,
  verifyLogin2FA,
} from '../services/api';
import type { UserProfile } from '../types';

interface LoginViewProps {
  setupRequired: boolean;
  onAuthenticated: (user: UserProfile) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const HERO_IMAGE_URL = heroImageUrl;

/**
 * หน้าจอ Login ของระบบ SPO-Smart ที่แสดงเฉพาะโลโก้ SPO-Smart และช่อง Username / Password
 */
export function LoginView({ setupRequired, onAuthenticated, onNotify }: LoginViewProps) {
  const [username, setUsername] = useState(setupRequired ? 'admin' : '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  // ขั้นตอนยืนยันรหัสที่ส่งเข้า Telegram (แอดมินส่วนกลาง)
  const [pending2FAUser, setPending2FAUser] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');

  /**
   * ตรวจสอบข้อมูลและเข้าสู่ระบบด้วย Username และ Password
   */
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setErrorMsg('Sila masukkan username dan password.');
      return;
    }

    if (setupRequired && password.length < 6) {
      setErrorMsg('Password mestilah sekurang-kurangnya 6 aksara.');
      return;
    }

    setLoading(true);
    try {
      if (setupRequired) {
        const res = await setupInitialAdmin({
          username: cleanUser,
          name: 'Pentadbir Pusat',
          email: '',
          password,
        });
        setAuthToken(res.token);
        onNotify('success', 'Berjaya Masuk', `Selamat datang ${res.user.name}`);
        onAuthenticated(res.user);
        return;
      }

      const res = await loginUser(cleanUser, password);
      if (res.require2FA) {
        setPending2FAUser(res.username || cleanUser);
        setOtpCode('');
        onNotify('info', 'Kod Pengesahan', 'Kod 6 digit telah dihantar ke Telegram.');
      } else if (res.user && res.token) {
        setAuthToken(res.token);
        onNotify('success', 'Berjaya Masuk', `Selamat datang ${res.user.name}`);
        onAuthenticated(res.user);
      } else {
        setErrorMsg('Sesi log masuk tidak sah. Sila cuba lagi.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk ke sistem';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  }

  /** ตรวจรหัส 6 หลักจาก Telegram */
  async function handleVerify2FA(e: FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    if (!pending2FAUser) return;
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setErrorMsg('Sila masukkan kod 6 digit.');
      return;
    }
    setLoading(true);
    try {
      const res = await verifyLogin2FA(pending2FAUser, otpCode.trim());
      setAuthToken(res.token);
      onNotify('success', 'Berjaya Masuk', `Selamat datang ${res.user.name}`);
      onAuthenticated(res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kod tidak sah';
      setErrorMsg(msg);
      // หมดอายุ/ผิดเกินกำหนด: ให้กลับไปล็อกอินใหม่
      if (msg.includes('log masuk semula')) {
        setPending2FAUser(null);
        setOtpCode('');
        setPassword('');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleResend2FA() {
    if (!pending2FAUser) return;
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await resendLogin2FA(pending2FAUser, password);
      onNotify('info', 'Kod Dihantar', res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghantar kod baharu');
    } finally {
      setLoading(false);
    }
  }

  function handleCancel2FA() {
    cancelLogin2FA();
    setPending2FAUser(null);
    setOtpCode('');
    setPassword('');
    setErrorMsg('');
  }

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 items-stretch bg-gradient-to-br from-emerald-600 via-teal-600 to-indigo-700 lg:bg-none">
      {/* ฝั่งซ้าย (Desktop): ภาพสถาปัตยกรรมย้อมโทนสีสดใส พร้อมโลโก้ SPO-Smart */}
      <section className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 overflow-hidden items-center justify-center p-12 bg-gradient-to-br from-emerald-700 via-teal-700 to-indigo-800">
        {!imageFailed && (
          <img
            src={HERO_IMAGE_URL}
            alt="SPO-Smart"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-55 mix-blend-luminosity"
          />
        )}

        {/* ไล่ระดับสีสันสดใสและรักษา Contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-emerald-600/75 via-teal-600/65 to-indigo-800/85"
        />

        {/* วงแสงไล่สีตกแต่ง */}
        <div
          aria-hidden="true"
          className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-amber-300/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-cyan-300/20 blur-3xl"
        />

        {/* โลโก้และชื่อ SPO-Smart เดี่ยวๆ */}
        <div className="relative z-10 flex flex-col items-center text-center gap-5">
          <div className="w-24 h-24 rounded-3xl bg-white/15 backdrop-blur-md border border-white/30 shadow-2xl flex items-center justify-center">
            <GraduationCap className="w-12 h-12 text-white drop-shadow-sm" />
          </div>
          <span className="text-4xl xl:text-5xl font-extrabold tracking-tight text-white drop-shadow-sm">
            SPO-Smart
          </span>
        </div>
      </section>

      {/* ฝั่งขวา (และมุมมองสมาร์ทโฟน): การ์ดเข้าสู่ระบบสีสันสดใส */}
      <main className="lg:col-span-6 xl:col-span-5 flex items-center justify-center p-4 sm:p-8 lg:p-12 lg:bg-gradient-to-br lg:from-emerald-50 lg:via-white lg:to-indigo-50">
        <div className="w-full max-w-md bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl lg:shadow-xl border border-white/60 lg:border-slate-200/80 p-6 sm:p-10 space-y-7">
          {/* หัวข้อ: โลโก้ + SPO-Smart เท่านั้น */}
          <div className="flex flex-col items-center text-center gap-3">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-500 to-indigo-600 text-white shadow-lg shadow-teal-500/30 flex items-center justify-center">
              <GraduationCap className="w-8 h-8" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 bg-clip-text text-transparent">
              SPO-Smart
            </h1>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {pending2FAUser && (
            <form onSubmit={handleVerify2FA} className="space-y-5">
              <div className="flex flex-col items-center text-center gap-2">
                <ShieldCheck className="w-8 h-8 text-teal-600" />
                <p className="text-sm text-slate-600">
                  Masukkan kod 6 digit yang dihantar ke Telegram pentadbir pusat untuk{' '}
                  <span className="font-semibold text-slate-900">{pending2FAUser}</span>
                </p>
              </div>
              <input
                id="login-otp"
                name="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="------"
                className="w-full text-center tracking-[0.5em] font-mono text-xl py-3 min-h-[46px] text-slate-900 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white focus:border-teal-500 outline-none transition-all"
              />
              <button
                type="submit"
                disabled={loading || otpCode.length !== 6}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-3 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:opacity-95 disabled:opacity-60 transition-all"
              >
                {loading ? 'Mengesahkan...' : 'Sahkan & Masuk'}
              </button>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => void handleResend2FA()}
                  disabled={loading}
                  className="text-teal-700 hover:underline disabled:opacity-60"
                >
                  Hantar kod semula
                </button>
                <button
                  type="button"
                  onClick={handleCancel2FA}
                  className="text-slate-500 hover:underline"
                >
                  Batal
                </button>
              </div>
            </form>
          )}

          {!pending2FAUser && (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-sm font-semibold text-slate-700"
              >
                Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-teal-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  className="w-full pl-10 pr-4 py-3 min-h-[46px] text-sm text-slate-900 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white focus:border-teal-500 focus-visible:ring-3 focus-visible:ring-teal-500/20 outline-none transition-all"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-sm font-semibold text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-indigo-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={setupRequired ? 'new-password' : 'current-password'}
                  required
                  minLength={setupRequired ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full pl-10 pr-12 py-3 min-h-[46px] text-sm text-slate-900 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white focus:border-indigo-500 focus-visible:ring-3 focus-visible:ring-indigo-500/20 outline-none transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 px-3.5 flex items-center justify-center text-slate-400 hover:text-indigo-600 focus-visible:outline-none"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tunjuk password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] py-3 px-5 bg-gradient-to-r from-emerald-500 via-teal-600 to-indigo-600 hover:from-emerald-600 hover:via-teal-700 hover:to-indigo-700 active:scale-[0.99] disabled:opacity-60 text-white text-sm font-bold rounded-xl shadow-lg shadow-teal-600/25 transition-all duration-150 inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 whitespace-nowrap"
            >
              <span>{loading ? 'Memproses...' : 'Log Masuk'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
          )}
        </div>
      </main>
    </div>
  );
}
