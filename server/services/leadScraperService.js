import { chromium } from 'playwright';

function normalizePhone(raw) {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits;
  }
  if (digits.length >= 10) return digits;
  return '';
}

export class LeadScraperService {
  constructor() {
    this.running = false;
    this.stopRequested = false;
    this.state = {
      running: false,
      groupId: null,
      groupName: '',
      purpose: 'business_enquiry',
      query: '',
      location: '',
      target: 0,
      saved: 0,
      skippedWithWebsite: 0,
      skippedNoPhone: 0,
      error: null,
    };
  }

  getState() {
    return { ...this.state };
  }

  stop() {
    if (this.running) {
      this.stopRequested = true;
    }
  }

  async scrapeViaOverpass({ group, cleanQuery, cleanLocation, maxTarget, onlyNoWebsite, onContact, onProgress, onLog }) {
    await onLog?.(`Switching to lightweight zero-RAM map directory fallback (OpenStreetMap) for "${cleanQuery}" in "${cleanLocation}"...`, 'info', 'SCRAPER');

    // 1. Geocode location via Nominatim
    const geoRes = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(cleanLocation)}`,
      { headers: { 'User-Agent': 'JobAutomaticLeadFinder/1.0' } }
    );
    const geoList = await geoRes.json().catch(() => []);
    if (!Array.isArray(geoList) || geoList.length === 0) {
      throw new Error(`Could not locate "${cleanLocation}" via fallback directory.`);
    }
    const bbox = geoList[0].boundingbox; // [south, north, west, east]
    if (!bbox || bbox.length !== 4) {
      throw new Error(`Invalid bounding box for "${cleanLocation}".`);
    }
    const [south, north, west, east] = bbox;
    const kw = cleanQuery.toLowerCase().replace(/["'\\]/g, '').trim();

    // Map common categories to OSM tags for best recall
    const tagClauses = [];
    if (kw.includes('gym') || kw.includes('fitness')) {
      tagClauses.push(`nwr["leisure"="fitness_centre"](${south},${west},${north},${east});`);
      tagClauses.push(`nwr["sport"="fitness"](${south},${west},${north},${east});`);
    } else if (kw.includes('restaur') || kw.includes('cafe') || kw.includes('food')) {
      tagClauses.push(`nwr["amenity"~"restaurant|cafe|fast_food"](${south},${west},${north},${east});`);
    } else if (kw.includes('salon') || kw.includes('beauty') || kw.includes('spa')) {
      tagClauses.push(`nwr["shop"~"beauty|hairdresser"](${south},${west},${north},${east});`);
      tagClauses.push(`nwr["amenity"="spa"](${south},${west},${north},${east});`);
    } else if (kw.includes('clinic') || kw.includes('doctor') || kw.includes('hospital') || kw.includes('dental')) {
      tagClauses.push(`nwr["amenity"~"clinic|doctors|hospital|dentist"](${south},${west},${north},${east});`);
    } else if (kw.includes('software') || kw.includes('developer') || kw.includes('it') || kw.includes('tech')) {
      tagClauses.push(`nwr["office"~"it|company|consulting"](${south},${west},${north},${east});`);
    } else {
      tagClauses.push(`nwr["name"~"${kw}",i](${south},${west},${north},${east});`);
      tagClauses.push(`nwr["amenity"~"${kw}",i](${south},${west},${north},${east});`);
      tagClauses.push(`nwr["shop"~"${kw}",i](${south},${west},${north},${east});`);
    }

    const overpassQuery = `[out:json][timeout:25];(${tagClauses.join('')});out center tags 250;`;
    const ovRes = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'JobAutomaticLeadFinder/1.0' },
      body: `data=${encodeURIComponent(overpassQuery)}`,
    });
    if (!ovRes.ok) {
      throw new Error(`Fallback directory returned HTTP ${ovRes.status}.`);
    }
    const data = await ovRes.json().catch(() => ({ elements: [] }));
    const elements = Array.isArray(data.elements) ? data.elements : [];

    const seenPhones = new Set();
    for (const el of elements) {
      if (this.state.saved >= maxTarget || this.stopRequested) break;
      const tags = el.tags || {};
      const name = (tags.name || '').trim();
      if (!name) continue;

      const website = (tags.website || tags['contact:website'] || tags.url || '').trim();
      if (onlyNoWebsite && website) {
        this.state.skippedWithWebsite++;
        onProgress?.(this.getState());
        continue;
      }

      const rawPhone = tags.phone || tags['contact:phone'] || tags['contact:mobile'] || tags.mobile || '';
      const firstPhone = String(rawPhone).split(/[;,/]/)[0];
      const phone = normalizePhone(firstPhone);
      if (!phone || seenPhones.has(phone)) {
        this.state.skippedNoPhone++;
        onProgress?.(this.getState());
        continue;
      }

      seenPhones.add(phone);
      const lat = el.lat || el.center?.lat || '';
      const lon = el.lon || el.center?.lon || '';
      const address = [tags['addr:street'], tags['addr:suburb'], tags['addr:city'] || cleanLocation].filter(Boolean).join(', ');
      const record = {
        group_id: group.id,
        name,
        phone,
        category: cleanQuery,
        location: cleanLocation,
        address,
        website,
        maps_url: lat && lon ? `https://www.google.com/maps/search/?api=1&query=${lat},${lon}` : '',
      };
      const savedRecord = await onContact?.(record);
      if (savedRecord) {
        this.state.saved++;
        await onLog?.(`[${this.state.saved}/${maxTarget}] +${phone} | ${name} (OSM)`, 'success', 'SCRAPER');
      }
      onProgress?.(this.getState());
    }

    await onLog?.(`Fallback directory finished! Saved ${this.state.saved} contact(s) into "${group.name}".`, this.state.saved > 0 ? 'success' : 'warning', 'SCRAPER');
    return this.getState();
  }

  async run({ group, roleOrCategory, location, target = 20, onlyNoWebsite = false, onContact, onProgress, onLog }) {
    if (this.running) {
      throw new Error('A scraping task is already running. Stop it or wait for completion.');
    }

    const cleanQuery = String(roleOrCategory || '').trim();
    const cleanLocation = String(location || '').trim();
    const maxTarget = Math.max(1, Math.min(300, Number(target) || 20));
    const searchQuery =
      group.purpose === 'job_hr'
        ? `${cleanQuery} company HR contact in ${cleanLocation}`
        : `${cleanQuery} in ${cleanLocation}`;

    this.running = true;
    this.stopRequested = false;
    this.state = {
      running: true,
      groupId: group.id,
      groupName: group.name,
      purpose: group.purpose,
      query: cleanQuery,
      location: cleanLocation,
      target: maxTarget,
      saved: 0,
      skippedWithWebsite: 0,
      skippedNoPhone: 0,
      error: null,
    };
    onProgress?.(this.getState());
    await onLog?.(`Starting Google Maps scrape: "${searchQuery}" (target: ${maxTarget}${onlyNoWebsite ? ', no website only' : ''})`, 'info', 'SCRAPER');

    let browser = null;
    try {
      browser = await chromium.launch({
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-extensions',
          '--disable-blink-features=AutomationControlled',
        ],
      });

      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        locale: 'en-IN',
        ignoreHTTPSErrors: true,
        userAgent:
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      });

      // Pre-set Google consent cookies so datacenter IPs skip the 302 consent.google.com redirect
      await context.addCookies([
        {
          name: 'CONSENT',
          value: 'YES+cb.20210720-07-p0.en+FX+410',
          domain: '.google.com',
          path: '/',
        },
        {
          name: 'SOCS',
          value: 'CAESHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAmVuIAEaBgiA_LyaBg',
          domain: '.google.com',
          path: '/',
        },
      ]);

      const page = await context.newPage();

      // Hide webdriver flag
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      });

      const mapsUrl = `https://www.google.com/maps/search/${encodeURIComponent(searchQuery)}?hl=en&gl=in`;
      await page.goto(mapsUrl, { waitUntil: 'load', timeout: 60000 }).catch(async () => {
        await page.goto(mapsUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      });
      await page.waitForTimeout(5000);

      // Handle Google consent / cookie interstitial on datacenter IPs
      try {
        const curUrl = page.url();
        if (curUrl.includes('consent.google') || (await page.locator('button:has-text("Accept all"), button:has-text("I agree"), form[action*="consent"] button').count()) > 0) {
          await page.locator('button:has-text("Accept all"), button:has-text("I agree"), button:has-text("Reject all")').first().click({ timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(3000);
          if (!page.url().includes('/maps/search/')) {
            await page.goto(mapsUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
            await page.waitForTimeout(3000);
          }
        }
      } catch {}

      const feedSelector = 'div[role="feed"]';
      let hasFeed = await page.waitForSelector(feedSelector, { timeout: 22000 }).catch(() => null);
      if (!hasFeed) {
        // Fallback: check if result cards exist even without role="feed"
        const cardCount = await page.locator('a.hfpxzc').count().catch(() => 0);
        if (cardCount === 0) {
          const finalUrl = page.url();
          const finalTitle = await page.title().catch(() => 'unknown');
          const bodySnippet = await page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 140)).catch(() => '');
          const msg = `No Google Maps results feed found for "${searchQuery}" (title: "${finalTitle}", snippet: "${bodySnippet || 'empty'}", url: ${finalUrl.slice(0, 100)}).`;
          await onLog?.(msg, 'warning', 'SCRAPER');
          this.state.error = msg;
          return this.getState();
        }
        hasFeed = true;
      }

      const seenUrls = new Set();
      const seenPhones = new Set();
      let staleScrolls = 0;

      while (this.state.saved < maxTarget && staleScrolls < 10 && !this.stopRequested) {
        const cards = await page.$$(`${feedSelector} a.hfpxzc, a.hfpxzc`);
        let foundNew = false;

        for (const card of cards) {
          if (this.state.saved >= maxTarget || this.stopRequested) break;
          const href = await card.getAttribute('href').catch(() => null);
          if (!href || seenUrls.has(href)) continue;
          seenUrls.add(href);
          foundNew = true;

          try {
            await card.scrollIntoViewIfNeeded();
            await card.click();
            await page.waitForTimeout(1400);

            const name = await page.$eval('h1.DUwDvf', (el) => el.textContent.trim()).catch(() => '');
            if (!name) continue;

            const website = await page
              .$eval('a[data-item-id="authority"]', (el) => el.getAttribute('href') || el.textContent.trim())
              .catch(() => '');

            if (onlyNoWebsite && website && website.trim() !== '') {
              this.state.skippedWithWebsite++;
              onProgress?.(this.getState());
              continue;
            }

            const rawPhone = await page
              .$eval('button[data-item-id^="phone:tel:"]', (el) => el.getAttribute('data-item-id') || el.textContent)
              .catch(() => '');
            const phone = normalizePhone(rawPhone.replace(/^phone:tel:/i, ''));

            if (!phone || seenPhones.has(phone)) {
              this.state.skippedNoPhone++;
              onProgress?.(this.getState());
              continue;
            }

            const address = await page
              .$eval('button[data-item-id="address"]', (el) => el.textContent.trim())
              .catch(() => '');

            seenPhones.add(phone);
            const record = {
              group_id: group.id,
              name,
              phone,
              category: cleanQuery,
              location: cleanLocation,
              address,
              website: website || '',
              maps_url: href,
            };

            const savedRecord = await onContact?.(record);
            if (savedRecord) {
              this.state.saved++;
              await onLog?.(`[${this.state.saved}/${maxTarget}] +${phone} | ${name}`, 'success', 'SCRAPER');
            }
            onProgress?.(this.getState());
          } catch {
            // Skip individual card error and keep scraping
          }
        }

        const endMarker = await page.$('span.HlvSq').catch(() => null);
        if (endMarker) {
          await onLog?.('Reached end of Google Maps results.', 'info', 'SCRAPER');
          break;
        }

        staleScrolls = foundNew ? 0 : staleScrolls + 1;
        await page.evaluate((sel) => {
          const el = document.querySelector(sel);
          if (el) el.scrollBy(0, 1800);
        }, feedSelector);
        await page.waitForTimeout(1800);
      }

      if (this.stopRequested) {
        await onLog?.(`Scrape stopped by user. Saved ${this.state.saved} contact(s) into "${group.name}".`, 'warning', 'SCRAPER');
      } else {
        await onLog?.(`Scrape finished! Saved ${this.state.saved} contact(s) into "${group.name}".`, 'success', 'SCRAPER');
      }
      return this.getState();
    } catch (err) {
      const msg = String(err.message || '');
      if (msg.includes('Page crashed') || msg.includes('Target closed') || msg.includes('Executable doesn') || msg.includes('out of memory')) {
        if (browser) {
          await browser.close().catch(() => {});
          browser = null;
        }
        try {
          return await this.scrapeViaOverpass({
            group,
            cleanQuery,
            cleanLocation,
            maxTarget,
            onlyNoWebsite,
            onContact,
            onProgress,
            onLog,
          });
        } catch (fallbackErr) {
          this.state.error = `Playwright crashed (low server RAM) and fallback failed: ${fallbackErr.message}`;
          await onLog?.(this.state.error, 'error', 'SCRAPER');
          return this.getState();
        }
      }
      this.state.error = msg;
      await onLog?.(`Scraper error: ${msg}`, 'error', 'SCRAPER');
      return this.getState();
    } finally {
      if (browser) {
        await browser.close().catch(() => {});
      }
      this.running = false;
      this.state.running = false;
      onProgress?.(this.getState());
    }
  }
}

export const leadScraperService = new LeadScraperService();
