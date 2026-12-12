/**
 * ============================================================================
 * server/notifications.ts — ระบบส่งการแจ้งเตือนความปลอดภัย (Telegram & Email)
 * ============================================================================
 * แปลงมาจากฟังก์ชัน sendSecurityNotification, sendTelegramAPI และ testTelegramMessage
 * ใน code.gs โดยเปลี่ยนจากการใช้ UrlFetchApp ของ GAS มาใช้ fetch มาตรฐานของ Node.js
 */

import type { NotificationConfig } from './types.ts';

/**
 * ส่งข้อความ HTML ผ่าน Telegram Bot API
 * @param token Telegram Bot Token จาก @BotFather
 * @param chatId รหัสห้องแชทหรือกลุ่มเป้าหมาย
 * @param text เนื้อหาข้อความรูปแบบ HTML
 * @returns ผลลัพธ์จาก Telegram API
 */
export async function sendTelegramAPI(
  token: string,
  chatId: string,
  text: string,
): Promise<{ ok: boolean; description?: string }> {
  if (!token || !chatId) {
    return { ok: false, description: 'Token atau Chat ID kosong' };
  }

  const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
      }),
    });
    const resObj = (await response.json()) as { ok?: boolean; description?: string };
    return {
      ok: Boolean(resObj.ok),
      description: resObj.description,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Telegram API request failed:', message);
    return { ok: false, description: message };
  }
}

/**
 * ทดสอบการส่งข้อความแจ้งเตือนไปยัง Telegram
 * @param token Bot Token ที่ต้องการทดสอบ
 * @param chatId Chat ID ที่ต้องการทดสอบ
 * @returns สถานะความสำเร็จพร้อมข้อความแจ้งผู้ใช้
 */
export async function testTelegramMessage(
  token: string,
  chatId: string,
): Promise<{ success: boolean; message: string }> {
  const timestamp = new Date().toLocaleString('ms-MY');
  const text =
    `✅ <b>Ujian Pemberitahuan Telegram</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📱 <b>Sistem:</b> SM-Smart\n` +
    `🔐 <b>Status:</b> Sambungan berjaya disahkan\n` +
    `🕒 <b>Masa:</b> ${timestamp}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💡 Bot ini sedia menerima amaran log masuk &amp; aktiviti kritikal.`;

  const res = await sendTelegramAPI(token, chatId, text);
  if (res.ok) {
    return { success: true, message: 'Mesej ujian berjaya dihantar! Sila semak Telegram anda.' };
  }
  return {
    success: false,
    message: `Tidak dapat menghantar mesej: ${res.description || 'Sila semak Token dan Chat ID'}`,
  };
}

/**
 * แปลงอักขระพิเศษใน HTML เพื่อป้องกัน HTML Injection ในข้อความ Telegram
 * @param value ข้อความดิบ
 * @returns ข้อความที่ Escape แล้ว
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Pilih ikon mengikut jenis tindakan (paparan lebih jelas di Telegram) */
function pickActionIcon(action: string): string {
  const a = String(action || '').toLowerCase();
  if (a.includes('login') || a.includes('log masuk') || a.includes('sign in')) return '🔓';
  if (a.includes('logout') || a.includes('log keluar') || a.includes('sign out')) return '🔒';
  if (a.includes('2fa') || a.includes('kod') || a.includes('otp')) return '🔑';
  if (a.includes('delete') || a.includes('padam') || a.includes('hapus')) return '🗑';
  if (a.includes('create') || a.includes('tambah') || a.includes('baru')) return '✨';
  if (a.includes('update') || a.includes('edit') || a.includes('kemas')) return '✏️';
  if (a.includes('fail') || a.includes('gagal') || a.includes('error')) return '⚠️';
  return '🔔';
}

/**
 * ส่งการแจ้งเตือนเมื่อมีเหตุการณ์สำคัญในระบบ (เช่น เข้าสู่ระบบ หรือแก้ไขข้อมูล)
 * @param params ข้อมูลเหตุการณ์ที่เกิดขึ้น
 * @param levelConfig การตั้งค่าแจ้งเตือนของระดับพื้นที่นั้นๆ
 * @param centralConfig การตั้งค่าแจ้งเตือนของส่วนกลาง (Central)
 */
export async function dispatchSecurityNotification(
  params: { username: string; action: string; targetLevel: string; details: string },
  levelConfig?: NotificationConfig,
  centralConfig?: NotificationConfig,
): Promise<void> {
  const timestamp = new Date().toLocaleString('ms-MY');
  const actionIcon = pickActionIcon(params.action);
  const message =
    `${actionIcon} <b>Pemberitahuan Sistem SM-Smart</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 <b>Pengguna:</b> ${escapeHtml(params.username)}\n` +
    `⚡ <b>Tindakan:</b> ${escapeHtml(params.action)}\n` +
    `📍 <b>Peringkat:</b> ${escapeHtml(params.targetLevel)}\n` +
    `📝 <b>Butiran:</b> ${escapeHtml(params.details)}\n` +
    `🕒 <b>Masa:</b> ${timestamp}\n` +
    `━━━━━━━━━━━━━━━━━━━━`;

  const tasks: Array<Promise<unknown>> = [];

  if (levelConfig?.telegramEnabled && levelConfig.telegramToken && levelConfig.telegramChatId) {
    tasks.push(sendTelegramAPI(levelConfig.telegramToken, levelConfig.telegramChatId, message));
  }

  if (
    params.targetLevel !== 'Central' &&
    centralConfig?.telegramEnabled &&
    centralConfig.telegramToken &&
    centralConfig.telegramChatId
  ) {
    tasks.push(
      sendTelegramAPI(
        centralConfig.telegramToken,
        centralConfig.telegramChatId,
        `${message}\n🏛 <i>Salinan Pusat</i>`,
      ),
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}
