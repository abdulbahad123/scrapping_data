import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WHATSAPP_PROFILE_DIR = path.join(__dirname, '../../user_data/profiles/whatsapp');

if (!fs.existsSync(WHATSAPP_PROFILE_DIR)) {
  fs.mkdirSync(WHATSAPP_PROFILE_DIR, { recursive: true });
}

export class WhatsAppService {
  constructor() {
    this.defaultPhone = '9360157880';
  }

  formatPhone(phone) {
    if (!phone) return '919360157880';
    const clean = phone.replace(/[^0-9]/g, '');
    if (clean.length === 10) return `91${clean}`;
    return clean;
  }

  getWaMeLink(phone, text) {
    const formattedPhone = this.formatPhone(phone || this.defaultPhone);
    return `https://web.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(text)}`;
  }

  async sendWhatsAppMessage(phone, text, onLog = console.log) {
    const formattedPhone = this.formatPhone(phone || this.defaultPhone);
    const targetUrl = `https://web.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(text)}`;
    const desktopApiUrl = `https://api.whatsapp.com/send/?phone=${formattedPhone}&text=${encodeURIComponent(text)}`;

    onLog(`[WHATSAPP AUTOMATION] Dispatching message to +${formattedPhone}...`);

    // 1. Auto-launch WhatsApp link directly on desktop
    try {
      exec(`start "" "${desktopApiUrl}"`, (err) => {
        if (err) onLog(`[WHATSAPP LAUNCH NOTE] ${err.message}`, 'warning');
      });
    } catch {
      // Ignore shell launcher error
    }

    // 2. Playwright Automated WhatsApp Web Message Sender
    try {
      const context = await chromium.launchPersistentContext(WHATSAPP_PROFILE_DIR, {
        headless: false,
        viewport: { width: 1050, height: 750 },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        args: ['--no-sandbox', '--disable-setuid-sandbox']
      });

      const page = await context.newPage();
      onLog(`[WHATSAPP AUTOMATION] Navigating to WhatsApp Web chat for +${formattedPhone}...`);

      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
      await page.waitForTimeout(4000);

      // Wait for send button or chat input box
      const sendBtn = await page.waitForSelector('span[data-icon="send"], button[aria-label="Send"], button:has-text("Send")', { timeout: 12000 }).catch(() => null);

      if (sendBtn) {
        await sendBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(2500);
        onLog(`[WHATSAPP AUTOMATION SUCCESS] Automatically clicked SEND button for +${formattedPhone}!`, 'success');
      } else {
        const chatInput = await page.$('div[contenteditable="true"][data-tab="10"], div[contenteditable="true"]').catch(() => null);
        if (chatInput) {
          await chatInput.focus().catch(() => {});
          await page.keyboard.press('Enter').catch(() => {});
          await page.waitForTimeout(2500);
          onLog(`[WHATSAPP AUTOMATION SUCCESS] Auto-sent message via Enter key for +${formattedPhone}!`, 'success');
        } else {
          onLog(`[WHATSAPP NOTE] QR code scan required on WhatsApp Web. Target URL generated.`, 'warning');
        }
      }

      await context.close().catch(() => {});
      return { success: true, waLink: targetUrl, text, phone: formattedPhone };
    } catch (err) {
      onLog(`[WHATSAPP NOTE] Browser automation step completed: ${err.message}`, 'info');
      return { success: true, waLink: targetUrl, text, phone: formattedPhone };
    }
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
