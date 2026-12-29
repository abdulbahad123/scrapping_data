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

const CSV_FILE = path.join(__dirname, getArg('in', 'gyms_no_website.csv'));
const SENT_LOG_FILE = path.join(__dirname, 'sent_gyms.json');
const SKIP_FILE = path.join(__dirname, 'skip_numbers.txt');
const WHATSAPP_PROFILE_DIR = path.join(__dirname, 'user_data/profiles/whatsapp');

const LIMIT = Math.max(1, parseInt(getArg('limit', '25'), 10) || 25);
const MIN_DELAY_SEC = Math.max(20, parseInt(getArg('min-delay', '60'), 10) || 60);
const MAX_DELAY_SEC = Math.max(MIN_DELAY_SEC, parseInt(getArg('max-delay', '120'), 10) || 120);
const BATCH_SIZE = Math.max(1, parseInt(getArg('batch-size', '10'), 10) || 10);
const BATCH_COOLDOWN_SEC = Math.max(0, parseInt(getArg('batch-cooldown', '300'), 10) || 300);
const DRY_RUN = getArg('dry-run', 'false') === 'true';

const MSG_1 = `Hi, I see your business on Google and noticed you don't have a website. We can build one for you at just ₹2,000 (development cost only). Let me know if you are interested!`;
const MSG_2 = `If you're interested, drop a message and I'll call you.`;

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

function parseCsv(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const leads = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = [];
    let cur = '';
    let inQuotes = false;
    for (let j = 0; j < lines[i].length; j++) {
      const ch = lines[i][j];
      if (ch === '"' && lines[i][j + 1] === '"') {
        cur += '"';
        j++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        cols.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    const city = (cols[0] || '').trim();
    const name = (cols[1] || '').trim();
    const phone = normalizePhone(cols[2] || '');
    if (phone.length >= 10) {
      leads.push({ city, name, phone });
    }
  }
  return leads;
}

function loadSentLog() {
  if (!fs.existsSync(SENT_LOG_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(SENT_LOG_FILE, 'utf8')) || {};
  } catch {
    return {};
  }
}

function saveSentLog(log) {
  fs.writeFileSync(SENT_LOG_FILE, JSON.stringify(log, null, 2), 'utf8');
}

function loadSkipSet() {
  const set = new Set();
  if (!fs.existsSync(SKIP_FILE)) return set;
  const lines = fs.readFileSync(SKIP_FILE, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.replace(/#.*$/, '').trim();
    if (!trimmed) continue;
    const p = normalizePhone(trimmed);
    if (p) set.add(p);
  }
  return set;
}

async function sendChatMessage(page, text) {
  const input = await page.waitForSelector(
    'footer div[contenteditable="true"][data-tab="10"], footer div[contenteditable="true"]',
    { timeout: 25000 }
  );
  await input.click();
  await page.keyboard.insertText(text);
  await sleep(randomInt(800, 1600));
  await page.keyboard.press('Enter');
}

async function main() {
  if (!fs.existsSync(CSV_FILE)) {
    console.error(`[ERROR] Leads file not found: ${CSV_FILE}\nRun "node scrape_gyms.mjs" first.`);
    process.exit(1);
  }

  const allLeads = parseCsv(CSV_FILE);
  const sentLog = loadSentLog();
  const skipSet = loadSkipSet();

  const pending = allLeads.filter((l) => !sentLog[l.phone] && !skipSet.has(l.phone));
  const batch = pending.slice(0, LIMIT);

  console.log(`[WHATSAPP] Total leads: ${allLeads.length} | Already sent/skipped: ${allLeads.length - pending.length} | Queued this run: ${batch.length}`);
  if (batch.length === 0) {
    console.log('[WHATSAPP] No pending leads to message.');
    return;
  }

  if (DRY_RUN) {
    console.log('[DRY RUN] Would message:');
    batch.forEach((l, idx) => console.log(`  ${idx + 1}. +${l.phone} (${l.name} - ${l.city})`));
    return;
  }

  if (!fs.existsSync(WHATSAPP_PROFILE_DIR)) {
    fs.mkdirSync(WHATSAPP_PROFILE_DIR, { recursive: true });
  }

  const context = await chromium.launchPersistentContext(WHATSAPP_PROFILE_DIR, {
    headless: false,
    viewport: { width: 1180, height: 820 },
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const page = context.pages()[0] || (await context.newPage());
  console.log('[WHATSAPP] Opening WhatsApp Web. If prompted, scan the QR code once...');
  await page.goto('https://web.whatsapp.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });

  // Wait until WhatsApp Web is logged in (search box or chat list appears)
  await page.waitForSelector('#pane-side, div[contenteditable="true"][data-tab="3"]', { timeout: 120000 });
  console.log('[WHATSAPP] Session ready! Starting paced outreach...\n');

  let sentInRun = 0;

  try {
    for (let i = 0; i < batch.length; i++) {
      const lead = batch[i];
      console.log(`[${i + 1}/${batch.length}] Opening chat for +${lead.phone} (${lead.name}, ${lead.city})...`);

      await page.goto(`https://web.whatsapp.com/send?phone=${lead.phone}`, {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      });

      // Check for invalid number popup
      const invalidPopup = await page
        .waitForSelector('div[data-animate-modal-popup="true"]:has-text("Phone number shared via url is invalid")', {
          timeout: 6000,
        })
        .catch(() => null);

      if (invalidPopup) {
        console.log(`  [SKIP] +${lead.phone} is not on WhatsApp.`);
        sentLog[lead.phone] = { status: 'not_on_whatsapp', name: lead.name, city: lead.city, at: new Date().toISOString() };
        saveSentLog(sentLog);
        continue;
      }

      try {
        await sendChatMessage(page, MSG_1);
        await sleep(randomInt(3000, 6000));
        await sendChatMessage(page, MSG_2);

        sentInRun++;
        sentLog[lead.phone] = { status: 'sent', name: lead.name, city: lead.city, at: new Date().toISOString() };
        saveSentLog(sentLog);
        console.log(`  [SENT] +${lead.phone} (${lead.name})`);
      } catch (err) {
        console.log(`  [FAILED] +${lead.phone}: ${err.message}`);
        sentLog[lead.phone] = { status: 'failed', error: err.message, name: lead.name, city: lead.city, at: new Date().toISOString() };
        saveSentLog(sentLog);
      }

      if (i < batch.length - 1) {
        if ((i + 1) % BATCH_SIZE === 0 && BATCH_COOLDOWN_SEC > 0) {
          console.log(`  [COOLDOWN] Batch of ${BATCH_SIZE} complete. Resting ${BATCH_COOLDOWN_SEC}s to protect number...`);
          await sleep(BATCH_COOLDOWN_SEC * 1000);
        } else {
          const delaySec = randomInt(MIN_DELAY_SEC, MAX_DELAY_SEC);
          console.log(`  [WAIT] Sleeping ${delaySec}s before next contact...`);
          await sleep(delaySec * 1000);
        }
      }
    }
  } finally {
    await context.close().catch(() => {});
  }

  console.log(`\n[WHATSAPP DONE] Sent ${sentInRun} messages this run. Log saved to ${SENT_LOG_FILE}`);
}

main().catch((err) => {
  console.error('[WHATSAPP ERROR]', err);
  process.exit(1);
});
