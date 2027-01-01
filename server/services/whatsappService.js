import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pino from 'pino';
import QRCode from 'qrcode';
import spintax from 'spintax';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
} from 'baileys';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SESSION_DIR = path.join(__dirname, '../../user_data/whatsapp_session');
const logger = pino({ level: 'silent' });

class WhatsAppService {
  constructor() {
    this.defaultPhone = '9360157880';
    this.sock = null;
    this.status = 'disconnected'; // disconnected | booting | qr | open
    this.qrDataUrl = null;
    this.user = null;
    this.lastError = null;
    this._connecting = false;
  }

  getSessionPath() {
    if (!fs.existsSync(SESSION_DIR)) {
      fs.mkdirSync(SESSION_DIR, { recursive: true });
    }
    return SESSION_DIR;
  }

  getStatus() {
    return {
      status: this.status,
      qrDataUrl: this.qrDataUrl,
      user: this.user,
      lastError: this.lastError,
    };
  }

  async connect() {
    if (this._connecting || this.status === 'open') {
      return this.getStatus();
    }
    this._connecting = true;
    this.status = 'booting';
    this.lastError = null;

    try {
      const sessionPath = this.getSessionPath();
      const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
      let version;
      try {
        const webInfo = await fetchLatestWaWebVersion();
        version = webInfo?.version;
      } catch {}
      if (!version) {
        try {
          const latest = await fetchLatestBaileysVersion();
          version = latest.version;
        } catch {
          version = [2, 3000, 1060696341];
        }
      }

      const sock = makeWASocket({
        version,
        auth: state,
        logger,
        printQRInTerminal: false,
        browser: Browsers.macOS('Desktop'),
        connectTimeoutMs: 60000,
        defaultQueryTimeoutMs: 45000,
        receivedPendingNotifications: true,
        markOnlineOnConnect: true,
        syncFullHistory: false,
        getMessage: async () => undefined,
        patchMessageBeforeSending: (msg) => msg,
      });

      this.sock = sock;
      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.status = 'qr';
          try {
            this.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
          } catch (e) {
            this.lastError = e.message;
          }
        }

        if (connection === 'open') {
          this.status = 'open';
          this.qrDataUrl = null;
          this.lastError = null;
          this._connecting = false;
          this.user = sock.user || null;
        }

        if (connection === 'close') {
          this._connecting = false;
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          const loggedOut = statusCode === DisconnectReason.loggedOut;
          this.status = 'disconnected';
          this.qrDataUrl = null;
          this.user = null;

          if (loggedOut) {
            this.lastError = 'Logged out from WhatsApp. Please scan QR again.';
            this.clearSessionFiles();
          } else {
            this.lastError = lastDisconnect?.error?.message || 'Connection closed';
            setTimeout(() => {
              if (this.status === 'disconnected') this.connect().catch(() => {});
            }, 3000);
          }
        }
      });

      return this.getStatus();
    } catch (err) {
      this._connecting = false;
      this.status = 'disconnected';
      this.lastError = err.message;
      throw err;
    }
  }

  clearSessionFiles() {
    const dir = this.getSessionPath();
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  async logout() {
    try {
      if (this.sock) {
        await this.sock.logout().catch(() => {});
      }
    } finally {
      this.sock = null;
      this.status = 'disconnected';
      this.qrDataUrl = null;
      this.user = null;
      this._connecting = false;
      this.clearSessionFiles();
    }
  }

  formatPhone(phone) {
    if (!phone) return '919360157880';
    let digits = String(phone).replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('0')) {
      digits = digits.slice(1);
    }
    if (digits.length === 10 && /^[6-9]/.test(digits)) {
      digits = `91${digits}`;
    }
    return digits;
  }

  formatJid(phoneNumber) {
    const digits = this.formatPhone(phoneNumber);
    if (!digits || digits.length < 8) return null;
    return `${digits}@s.whatsapp.net`;
  }

  getWaMeLink(phone, text) {
    const formattedPhone = this.formatPhone(phone || this.defaultPhone);
    return `https://web.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(text)}`;
  }

  async sendDirectMessage({ phoneNumber, text, resumePath, resumeName }) {
    if (!this.sock || this.status !== 'open') {
      throw new Error('WhatsApp is not connected. Please scan the QR code first.');
    }

    let jid = this.formatJid(phoneNumber);
    if (!jid) {
      throw new Error(`Invalid phone number: ${phoneNumber}`);
    }

    const withTimeout = (promise, ms) =>
      Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('Timed out')), ms))]);

    let fallbackLid = null;
    try {
      const resList = await withTimeout(this.sock.onWhatsApp(jid), 6000);
      const contact = Array.isArray(resList) ? resList[0] : null;
      if (!contact || !contact.exists) {
        throw new Error(`Number ${phoneNumber} is not registered on WhatsApp`);
      }
      if (contact.jid && String(contact.jid).endsWith('@s.whatsapp.net')) {
        jid = contact.jid;
      }
      if (contact.lid) {
        fallbackLid = contact.lid;
      }
    } catch (err) {
      if (err.message.includes('not registered on WhatsApp')) throw err;
    }

    try {
      await withTimeout(this.sock.presenceSubscribe(jid), 2500);
      await withTimeout(this.sock.sendPresenceUpdate('composing', jid), 1500);
      await new Promise((r) => setTimeout(r, 250));
      await withTimeout(this.sock.sendPresenceUpdate('paused', jid), 1500);
    } catch {}

    const finalText = spintax.unspin(String(text || ''));

    const doSend = async (targetJid) => {
      const sentText = await this.sock.sendMessage(targetJid, { text: finalText });
      if (resumePath && fs.existsSync(resumePath)) {
        const buffer = fs.readFileSync(resumePath);
        await this.sock.sendMessage(targetJid, {
          document: buffer,
          mimetype: 'application/pdf',
          fileName: resumeName || path.basename(resumePath),
        });
      }
      return {
        jid: targetJid,
        messageId: sentText?.key?.id || null,
      };
    };

    try {
      return await doSend(jid);
    } catch (err) {
      if (fallbackLid && String(err.message).includes('bad-request')) {
        return await doSend(fallbackLid);
      }
      throw err;
    }
  }

  async sendWhatsAppMessage(phone, text, onLog = console.log) {
    const formattedPhone = this.formatPhone(phone || this.defaultPhone);
    const targetUrl = `https://web.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(text)}`;

    if (this.sock && this.status === 'open') {
      try {
        onLog(`[WHATSAPP QR] Sending message to +${formattedPhone}...`);
        const result = await this.sendDirectMessage({ phoneNumber: formattedPhone, text });
        onLog(`[WHATSAPP SUCCESS] Sent message to +${formattedPhone}!`, 'success');
        return { success: true, waLink: targetUrl, text, phone: formattedPhone, ...result };
      } catch (err) {
        onLog(`[WHATSAPP ERROR] Failed for +${formattedPhone}: ${err.message}`, 'error');
        return { success: false, error: err.message, waLink: targetUrl, text, phone: formattedPhone };
      }
    }

    onLog(`[WHATSAPP NOTE] Connect WhatsApp via QR Code in dashboard to auto-send to +${formattedPhone}.`, 'warning');
    return { success: false, waLink: targetUrl, text, phone: formattedPhone };
  }

  async sendAppliedAlert(job, phone = this.defaultPhone, onLog = console.log) {
    const text = `✅ *[JobAutomatic Applied!]*\n\n🎯 *Job Role:* ${job.title}\n🏢 *Company:* ${job.company || 'Tech Company'}\n🌐 *Platform:* ${job.platform}\n📍 *Location:* ${job.location || 'Chennai, India'}\n🔗 *Job Link:* ${job.job_url}`;
    return await this.sendWhatsAppMessage(phone, text, onLog);
  }

  async sendActionRequiredAlert(job, reason = 'Requires manual login / external form', phone = this.defaultPhone, onLog = console.log) {
    const text = `⚠️ *[JobAutomatic Action Needed]*\n\n🎯 *Matching Job:* ${job.title}\n🏢 *Company:* ${job.company || 'Tech Company'}\n🌐 *Platform:* ${job.platform}\n📌 *Note:* ${reason}\n🔗 *Apply Direct Link:* ${job.job_url}`;
    return await this.sendWhatsAppMessage(phone, text, onLog);
  }
}

export const whatsappService = new WhatsAppService();
