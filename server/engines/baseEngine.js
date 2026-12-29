import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROFILES_DIR = path.join(__dirname, '../../user_data/profiles');

export class BaseEngine {
  constructor(platformName, options = {}) {
    this.platformName = platformName;
    this.maxFreshnessDays = parseInt(options.freshnessDays || 7, 10);
    this.dryRun = options.dryRun !== false;
    this.userProfile = options.userProfile || {};
    this.techStackKeywords = options.techStackKeywords || 'React, Node, Next, Express, MongoDB, JavaScript, TypeScript';
    this.applySpeed = options.applySpeed || 'fast';
    this.onLog = options.onLog || console.log;
    this.onJobFound = options.onJobFound || (() => {});
    this.context = null;
    this.page = null;
  }

  getProfileDir() {
    const dir = path.join(PROFILES_DIR, this.platformName.toLowerCase());
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  async initBrowser(headless = false) {
    const profileDir = this.getProfileDir();
    this.context = await chromium.launchPersistentContext(profileDir, {
      headless: headless,
      viewport: { width: 1280, height: 800 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled'
      ]
    });

    this.page = await this.context.newPage();
    
    // Add anti-detection scripts
    await this.page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });
  }

  async closeBrowser() {
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
      this.page = null;
    }
  }

  /**
   * Helper to return delay based on applySpeed option
   */
  getWaitDelayMs(standardMs = 2000) {
    if (this.applySpeed === 'fast') {
      return Math.min(standardMs, 600); // Ultra fast 600ms wait
    }
    return standardMs;
  }

  /**
   * Checks if job title/description matches user's specified tech stack keywords
   */
  isTechStackMatching(title = '', description = '') {
    if (!this.techStackKeywords || !this.techStackKeywords.trim()) return true;

    const rawKeywords = this.techStackKeywords.toLowerCase().split(',').map(k => k.trim()).filter(Boolean);
    if (rawKeywords.length === 0) return true;

    const combinedText = `${title} ${description}`.toLowerCase();
    const titleLower = title.toLowerCase();

    // Check if combinedText matches any of the target tech keywords
    const hasMatch = rawKeywords.some(kw => {
      const cleanKw = kw.replace(/[\s\.\-]+/g, ''); // e.g., "react.js" -> "reactjs"
      const cleanText = combinedText.replace(/[\s\.\-]+/g, '');
      return combinedText.includes(kw) || cleanText.includes(cleanKw);
    });

    // If candidate specified React/Node/Next, strictly exclude incompatible non-JS backend stacks (.NET, Java, SAP, PHP) unless they also include React/Node
    const isJsStackTargeted = rawKeywords.some(k => k.includes('react') || k.includes('node') || k.includes('next') || k.includes('javascript') || k.includes('typescript'));

    if (isJsStackTargeted) {
      const isConflictingBackend = (
        (titleLower.includes('java') && !titleLower.includes('script') && !titleLower.includes('react') && !titleLower.includes('node')) ||
        (titleLower.includes('.net') || titleLower.includes('c#') || titleLower.includes('sap')) && !titleLower.includes('react') && !titleLower.includes('node')
      );
      if (isConflictingBackend) {
        return false;
      }
    }

    return hasMatch;
  }

  /**
   * Freshness Date Helper:
   * Converts date strings into integer days.
   */
  parsePostAgeInDays(postedText) {
    if (!postedText) return 0;
    const text = String(postedText).toLowerCase().trim();

    if (text.includes('just') || text.includes('today') || text.includes('few hours') || text.includes('mins') || text.includes('now') || text.includes('1 day') || text.includes('24 hour')) {
      return 0;
    }

    if (text.includes('yesterday')) {
      return 1;
    }

    const matchDays = text.match(/(\d+)\s*(d|day)/);
    if (matchDays && matchDays[1]) {
      return parseInt(matchDays[1], 10);
    }

    const matchWeeks = text.match(/(\d+)\s*(w|week)/);
    if (matchWeeks && matchWeeks[1]) {
      return parseInt(matchWeeks[1], 10) * 7;
    }

    if (text.includes('month') || text.includes('30+')) {
      return 30;
    }

    return 0;
  }

  isJobFresh(postedText) {
    const daysOld = this.parsePostAgeInDays(postedText);
    const isFresh = daysOld <= this.maxFreshnessDays;
    return { isFresh, daysOld };
  }

  log(msg, level = 'info') {
    this.onLog(`[${this.platformName.toUpperCase()}] ${msg}`, level);
  }
}
