import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getArg(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const CITIES = getArg('cities', 'Coimbatore,Trichy,Chennai')
  .split(',')
  .map((c) => c.trim())
  .filter(Boolean);
const TARGET_PER_CITY = Math.max(1, parseInt(getArg('target', '100'), 10) || 100);
const HEADLESS = getArg('headless', 'true') !== 'false';
const OUT_FILE = path.join(__dirname, getArg('out', 'gyms_no_website.csv'));

function normalizeIndianPhone(raw) {
  if (!raw) return '';
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length >= 10) return digits;
  return '';
}

function csvEscape(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  return `"${s.replace(/"/g, '""')}"`;
}

function loadExistingPhones(csvPath) {
  const seen = new Set();
  if (!fs.existsSync(csvPath)) return seen;
  const lines = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).slice(1);
  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = line.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || [];
    const phone = (cols[2] || '').replace(/^"|"$/g, '').trim();
    if (phone) seen.add(phone);
  }
  return seen;
}

async function scrapeCity(page, city, target, seenPhones) {
  const query = `gym in ${city}, Tamil Nadu`;
  const url = `https://www.google.com/maps/search/${encodeURIComponent(query)}`;
  console.log(`\n[SCRAPER] Searching: "${query}" (target: ${target} gyms without website)`);

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(3500);

  const feedSelector = 'div[role="feed"]';
  const hasFeed = await page.waitForSelector(feedSelector, { timeout: 15000 }).catch(() => null);
  if (!hasFeed) {
    console.log(`[SCRAPER] No results feed found for ${city}.`);
    return 0;
  }

  let savedCount = 0;
  let processedUrls = new Set();
  let staleScrolls = 0;

  while (savedCount < target && staleScrolls < 10) {
    const cards = await page.$$(`${feedSelector} a.hfpxzc`);
    let foundNewInPass = false;

    for (const card of cards) {
      if (savedCount >= target) break;

      const href = await card.getAttribute('href').catch(() => null);
      if (!href || processedUrls.has(href)) continue;
      processedUrls.add(href);
      foundNewInPass = true;

      try {
        await card.scrollIntoViewIfNeeded();
        await card.click();
        await page.waitForTimeout(1600);

        const name = await page.$eval('h1.DUwDvf', (el) => el.textContent.trim()).catch(() => '');
        if (!name) continue;

        const website = await page
          .$eval('a[data-item-id="authority"]', (el) => el.getAttribute('href') || el.textContent.trim())
          .catch(() => '');

        // Strictly skip businesses that already have a website
        if (website && website.trim() !== '') {
          continue;
        }

        const rawPhone = await page
          .$eval('button[data-item-id^="phone:tel:"]', (el) => el.getAttribute('data-item-id') || el.textContent)
          .catch(() => '');
        const phone = normalizeIndianPhone(rawPhone.replace(/^phone:tel:/i, ''));

        if (!phone || seenPhones.has(phone)) {
          continue;
        }

        const address = await page
          .$eval('button[data-item-id="address"]', (el) => el.textContent.trim())
          .catch(() => '');

        seenPhones.add(phone);
        savedCount++;

        const row = [
          csvEscape(city),
          csvEscape(name),
          csvEscape(phone),
          csvEscape(address),
          csvEscape(href),
        ].join(',') + '\n';
        fs.appendFileSync(OUT_FILE, row, 'utf8');

        console.log(`  [${city} ${savedCount}/${target}] +${phone} | ${name}`);
      } catch {
        // Ignore transient click/DOM errors on individual cards
      }
    }

    const endMarker = await page.$('span.HlvSq').catch(() => null);
    if (endMarker) {
      console.log(`[SCRAPER] Reached end of Google Maps results for ${city}.`);
      break;
    }

    if (!foundNewInPass) {
      staleScrolls++;
    } else {
      staleScrolls = 0;
    }

    await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (el) el.scrollBy(0, 1800);
    }, feedSelector);
    await page.waitForTimeout(2000);
  }

  console.log(`[SCRAPER] Finished ${city}: saved ${savedCount} gyms without websites.`);
  return savedCount;
}

async function main() {
  if (!fs.existsSync(OUT_FILE)) {
    fs.writeFileSync(OUT_FILE, 'city,name,phone,address,maps_url\n', 'utf8');
  }

  const seenPhones = loadExistingPhones(OUT_FILE);
  console.log(`[SCRAPER] Output file: ${OUT_FILE} (${seenPhones.size} existing numbers loaded)`);

  const browser = await chromium.launch({
    headless: HEADLESS,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'en-IN',
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  });
  const page = await context.newPage();

  let totalNew = 0;
  try {
    for (const city of CITIES) {
      totalNew += await scrapeCity(page, city, TARGET_PER_CITY, seenPhones);
    }
  } finally {
    await browser.close().catch(() => {});
  }

  console.log(`\n[SCRAPER DONE] Added ${totalNew} new gyms (no website) to ${OUT_FILE}`);
}

main().catch((err) => {
  console.error('[SCRAPER ERROR]', err);
  process.exit(1);
});
