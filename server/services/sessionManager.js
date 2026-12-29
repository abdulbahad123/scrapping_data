import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROFILES_DIR = path.join(__dirname, '../../user_data/profiles');

if (!fs.existsSync(PROFILES_DIR)) {
  fs.mkdirSync(PROFILES_DIR, { recursive: true });
}

export class SessionManager {
  static getProfilePath(platform) {
    const pPath = path.join(PROFILES_DIR, platform.toLowerCase());
    if (!fs.existsSync(pPath)) {
      fs.mkdirSync(pPath, { recursive: true });
    }
    return pPath;
  }

  /**
   * Opens a visible browser for the user to manually log in to a platform.
   */
  static async launchInteractiveLogin(platform, targetUrl, onLog = console.log) {
    const profileDir = this.getProfilePath(platform);
    onLog(`[SESSION] Launching interactive browser for ${platform}...`);

    try {
      const context = await chromium.launchPersistentContext(profileDir, {
        headless: false,
        viewport: { width: 1280, height: 800 },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-blink-features=AutomationControlled']
      });

      const page = await context.newPage();
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' }).catch(() => {});

      onLog(`[SESSION] Browser opened for ${platform}. Please complete login in the opened browser window.`);

      return {
        context,
        page,
        closeSession: async () => {
          await context.close().catch(() => {});
          onLog(`[SESSION] Saved login session for ${platform}.`);
        }
      };
    } catch (err) {
      if (err.message.includes('existing browser session') || err.message.includes('profile is already in use')) {
        onLog(`[SESSION WARNING] A login browser window for ${platform} is already open. Please complete login in that window.`, 'warning');
      } else {
        onLog(`[SESSION ERROR] Could not launch browser for ${platform}: ${err.message}`, 'error');
      }
      return null;
    }
  }

  /**
   * Returns an object indicating which platform profiles have stored cookies/session files.
   */
  static getSessionStatuses() {
    const platforms = ['naukri', 'linkedin', 'indeed', 'whatsapp'];
    const status = {};

    for (const plat of platforms) {
      const pPath = path.join(PROFILES_DIR, plat);
      if (fs.existsSync(pPath)) {
        const files = fs.readdirSync(pPath);
        // Check if profile directory has stored storage/cookie files
        status[plat] = files.length > 2;
      } else {
        status[plat] = false;
      }
    }

    return status;
  }
}
