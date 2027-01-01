import express from 'express';
import http from 'http';
import { Server as SocketServer } from 'socket.io';
import cors from 'cors';
import path from 'path';
import multer from 'multer';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

import {
  getDb,
  getJobs,
  saveJob,
  getStats,
  getSettings,
  saveSettings,
  addLog,
  getLogs,
  clearAllData,
  cleanUnverifiedAppliedJobs
} from './db/database.js';

import { NaukriEngine } from './engines/naukriEngine.js';
import { LinkedInEngine } from './engines/linkedinEngine.js';
import { IndeedEngine } from './engines/indeedEngine.js';
import { SessionManager } from './services/sessionManager.js';
import { SchedulerService } from './services/schedulerService.js';
import { whatsappService } from './services/whatsappService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Global exception safety net
process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err.message);
});
process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED REJECTION]', reason);
});

const app = express();
const server = http.createServer(app);
const io = new SocketServer(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

// Dashboard Authentication (configurable via environment variables)
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'admin@bahad.zamzy.in').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'JobAuto@2026';
const AUTH_SECRET = process.env.AUTH_SECRET || crypto.createHash('sha256').update(`jobauto:${ADMIN_USERNAME}:${ADMIN_PASSWORD}`).digest('hex');
const AUTH_COOKIE = 'ja_auth';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function parseCookies(req) {
  const out = {};
  const header = req.headers?.cookie || '';
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const val = decodeURIComponent(pair.slice(idx + 1).trim());
    out[key] = val;
  });
  return out;
}

function signAuthToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + TOKEN_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAuthToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.u || !data?.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function getAuthSession(req) {
  const cookies = parseCookies(req);
  const bearer = (req.headers?.authorization || '').startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : '';
  return verifyAuthToken(bearer || cookies[AUTH_COOKIE]);
}

app.post('/api/auth/login', (req, res) => {
  const rawUser = String(req.body?.username || '').trim().toLowerCase();
  const rawPass = String(req.body?.password || '');
  const validUser = rawUser === ADMIN_USERNAME || rawUser === 'admin';
  if (!validUser || rawPass !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  const token = signAuthToken(ADMIN_USERNAME);
  res.setHeader(
    'Set-Cookie',
    `${AUTH_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`
  );
  return res.json({ authenticated: true, user: ADMIN_USERNAME, token });
});

app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', `${AUTH_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
  return res.json({ authenticated: false });
});

app.get('/api/auth/me', (req, res) => {
  const session = getAuthSession(req);
  if (!session) {
    return res.status(401).json({ authenticated: false });
  }
  return res.json({ authenticated: true, user: session.u });
});

// Protect all other /api/* routes
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth/')) return next();
  const session = getAuthSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Unauthorized. Please login first.' });
  }
  req.authUser = session.u;
  return next();
});

// File upload setup for resumes
const resumesDir = path.join(__dirname, '../user_data/resumes');
if (!fs.existsSync(resumesDir)) fs.mkdirSync(resumesDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, resumesDir),
    filename: (req, file, cb) => cb(null, `resume_${Date.now()}_${file.originalname}`)
  })
});

// Engine Execution State
let isRunning = false;
let currentEngine = null;

// Helper to broadcast logs to WebSocket and DB
async function emitLog(message, level = 'info', platform = 'SYSTEM') {
  console.log(`[${level.toUpperCase()}] ${message}`);
  await addLog(level, message, platform);
  io.emit('log', { timestamp: new Date().toLocaleTimeString(), level, message, platform });
}

// REST Endpoints
app.get('/api/stats', async (req, res) => {
  const stats = await getStats();
  res.json({ ...stats, isRunning });
});

app.get('/api/session-status', (req, res) => {
  const statuses = SessionManager.getSessionStatuses();
  res.json(statuses);
});

app.get('/api/jobs', async (req, res) => {
  const limit = parseInt(req.query.limit || 100, 10);
  const jobs = await getJobs(limit);
  res.json(jobs);
});

app.get('/api/logs', async (req, res) => {
  const logs = await getLogs(100);
  res.json(logs);
});

app.post('/api/clear-data', async (req, res) => {
  try {
    await clearAllData();
    const stats = await getStats();
    io.emit('stats_updated', stats);
    io.emit('jobs_updated', []);
    io.emit('logs_updated', []);
    await emitLog('All job records, statistics, and application logs cleared.', 'info');
    res.json({ success: true, message: 'All data cleared' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/settings', async (req, res) => {
  const settings = await getSettings();
  res.json(settings);
});

app.post('/api/settings', async (req, res) => {
  await saveSettings(req.body);
  await emitLog('Settings updated successfully.', 'info');
  res.json({ success: true });
});

app.post('/api/upload-resume', upload.single('resume'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const resumePath = req.file.path;
  await saveSettings({ resumePath });
  await emitLog(`Uploaded new resume: ${req.file.originalname}`, 'success');
  res.json({ success: true, path: resumePath });
});

app.post('/api/launch-session', async (req, res) => {
  const { platform } = req.body;
  if (!platform) return res.status(400).json({ error: 'Platform required' });

  const targetUrls = {
    naukri: 'https://www.naukri.com/nlogin/login',
    linkedin: 'https://www.linkedin.com/login',
    indeed: 'https://secure.indeed.com/account/login',
    whatsapp: 'https://web.whatsapp.com'
  };

  const targetUrl = targetUrls[platform.toLowerCase()] || 'https://google.com';

  try {
    await emitLog(`Launching interactive session for ${platform}...`, 'info');
    SessionManager.launchInteractiveLogin(platform, targetUrl, (msg, level = 'info') => emitLog(msg, level, platform));
    res.json({ success: true, message: `Session browser launched for ${platform}.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ENGINE EXECUTION HELPER FUNCTION
async function runJobEngine() {
  if (isRunning) return false;

  isRunning = true;
  io.emit('status_change', { isRunning: true });
  
  const settings = await getSettings();
  const {
    jobRole = 'Full Stack Developer',
    location = 'Chennai',
    experience = '0-2 Yrs',
    freshnessDays = 7,
    dryRun = false,
    applySpeed = 'fast',
    techStackKeywords = 'React, Node, Next, Express, MongoDB, JavaScript, TypeScript',
    platforms = { naukri: true, linkedin: true, indeed: true },
    userProfile = {}
  } = settings;

  await emitLog(`🚀 Starting Auto-Apply Engine! Role: "${jobRole}", Stack Filter: [${techStackKeywords}], Speed: ${applySpeed.toUpperCase()}, Location: "${location}", Freshness: < ${freshnessDays} days, Mode: ${dryRun ? 'DRY RUN' : 'AUTO APPLY'}`, 'info');

  // Asynchronous Worker Loop
  (async () => {
    try {
      const options = {
        freshnessDays,
        dryRun,
        applySpeed,
        techStackKeywords,
        userProfile,
        onLog: (msg, level) => emitLog(msg, level),
        onJobFound: async (job) => {
          await saveJob(job);
          io.emit('job_discovered', job);
          const stats = await getStats();
          io.emit('stats_updated', stats);

          const targetPhone = userProfile.whatsappPhone || userProfile.phone || '9360157880';

          if (job.status === 'applied') {
            const res = await whatsappService.sendAppliedAlert(job, targetPhone, (msg, lvl) => emitLog(msg, lvl, job.platform));
            io.emit('whatsapp_alert', res);
          } else if (job.status === 'discovered') {
            const res = await whatsappService.sendActionRequiredAlert(job, 'Matching job requires manual login or external form submission', targetPhone, (msg, lvl) => emitLog(msg, lvl, job.platform));
            io.emit('whatsapp_alert', res);
          }
        }
      };

      // 1. Naukri Engine (Target: 15 applications)
      if (platforms.naukri && isRunning) {
        await emitLog('Running Naukri module (Multi-Page Quota Target: 15)...', 'info', 'Naukri');
        const naukri = new NaukriEngine(options);
        currentEngine = naukri;
        await naukri.run(jobRole, location, experience, 15);
      }

      // 2. LinkedIn Engine (Target: 15 applications)
      if (platforms.linkedin && isRunning) {
        await emitLog('Running LinkedIn module (Multi-Page Quota Target: 15)...', 'info', 'LinkedIn');
        const linkedin = new LinkedInEngine(options);
        currentEngine = linkedin;
        await linkedin.run(jobRole, location, 15);
      }

      // 3. Indeed Engine (Target: 10 applications)
      if (platforms.indeed && isRunning) {
        await emitLog('Running Indeed module (Multi-Page Quota Target: 10)...', 'info', 'Indeed');
        const indeed = new IndeedEngine(options);
        currentEngine = indeed;
        await indeed.run(jobRole, location, 10);
      }

      await emitLog('🎉 Completed all job search & application modules!', 'success');
    } catch (err) {
      await emitLog(`Engine error: ${err.message}`, 'error');
    } finally {
      isRunning = false;
      currentEngine = null;
      io.emit('status_change', { isRunning: false });
    }
  })();

  return true;
}

// SCHEDULER SERVICE INSTANCE
const scheduler = new SchedulerService(
  () => runJobEngine(),
  () => isRunning,
  (msg, level, plat) => emitLog(msg, level, plat)
);

// START AUTOMATED APPLICATION WORKFLOW
app.post('/api/start', async (req, res) => {
  if (isRunning) {
    return res.status(400).json({ error: 'Auto-apply engine is already running!' });
  }

  await runJobEngine();
  res.json({ success: true, message: 'Job engine started' });
});

app.post('/api/stop', async (req, res) => {
  if (isRunning) {
    isRunning = false;
    if (currentEngine) {
      await currentEngine.closeBrowser().catch(() => {});
    }
    await emitLog('Stopped auto-apply engine process by user command.', 'warning');
    io.emit('status_change', { isRunning: false });
  }
  res.json({ success: true });
});

app.post('/api/clean-applied-jobs', async (req, res) => {
  try {
    await cleanUnverifiedAppliedJobs();
    const jobs = await getJobs(100);
    const stats = await getStats();
    io.emit('jobs_updated', jobs);
    io.emit('stats_updated', stats);
    await emitLog('Cleaned up unverified applied job records.', 'info');
    res.json({ success: true, message: 'Unverified applied jobs cleaned up' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// SCHEDULER CONTROL ROUTE
app.get('/api/schedule', async (req, res) => {
  const settings = await getSettings();
  res.json({
    scheduleEnabled: settings.scheduleEnabled === true || settings.scheduleEnabled === 'true',
    scheduleTime: settings.scheduleTime || '10:00',
    scheduleDays: settings.scheduleDays || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  });
});

app.post('/api/schedule', async (req, res) => {
  const { scheduleEnabled, scheduleTime, scheduleDays } = req.body;
  await saveSettings({ scheduleEnabled, scheduleTime, scheduleDays });
  await emitLog(`Updated scheduler config: ${scheduleEnabled ? 'ENABLED' : 'DISABLED'} at ${scheduleTime} (${Array.isArray(scheduleDays) ? scheduleDays.join(', ') : scheduleDays})`, 'info');
  res.json({ success: true });
});

// WHATSAPP QR CONNECTION & BULK MESSAGING ROUTES
let bulkState = {
  running: false,
  stopRequested: false,
  total: 0,
  sent: 0,
  failed: 0,
  results: [],
};

app.get('/api/whatsapp/status', (req, res) => {
  res.json(whatsappService.getStatus());
});

app.get('/api/whatsapp/qrcode', async (req, res) => {
  try {
    const forceFresh = req.query.fresh === '1' || req.query.fresh === 'true';
    await whatsappService.connect({ forceFresh });
    const status = await whatsappService.waitForQrOrOpen(12000);
    if (status.status === 'open') {
      return res.json({ status: 'open', message: 'Already connected.', user: status.user });
    }
    if (status.status === 'qr' && status.qrDataUrl) {
      return res.json({ status: 'qr', qrDataUrl: status.qrDataUrl, qrTs: status.qrTs });
    }
    return res.json({
      status: status.status,
      qrDataUrl: null,
      lastError: status.lastError || 'QR is still initializing. Please wait a few seconds and retry.',
    });
  } catch (err) {
    res.status(500).json({ status: 'error', lastError: err.message });
  }
});

app.post('/api/whatsapp/connect', async (req, res) => {
  try {
    const forceFresh = Boolean(req.body?.forceFresh);
    await whatsappService.connect({ forceFresh });
    await emitLog('WhatsApp QR connection initiated.', 'info', 'WHATSAPP');
    const status = await whatsappService.waitForQrOrOpen(12000);
    res.json(status);
  } catch (err) {
    await emitLog(`WhatsApp connect failed: ${err.message}`, 'error', 'WHATSAPP');
    res.status(500).json({ status: 'disconnected', qrDataUrl: null, lastError: err.message });
  }
});

app.post('/api/whatsapp/logout', async (req, res) => {
  await whatsappService.logout();
  await emitLog('WhatsApp device disconnected.', 'warning', 'WHATSAPP');
  res.json({ success: true, ...whatsappService.getStatus() });
});

app.post('/api/whatsapp/send', async (req, res) => {
  try {
    const { phoneNumber, text, attachResume } = req.body || {};
    if (!phoneNumber || !text) {
      return res.status(400).json({ error: 'phoneNumber and text are required.' });
    }
    const settings = await getSettings();
    const resumePath = attachResume ? settings.resumePath : null;
    const result = await whatsappService.sendDirectMessage({
      phoneNumber,
      text,
      resumePath,
    });
    await emitLog(`Sent WhatsApp message to ${phoneNumber}`, 'success', 'WHATSAPP');
    res.json({ success: true, result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/whatsapp/bulk-status', (req, res) => {
  res.json(bulkState);
});

app.post('/api/whatsapp/bulk-stop', (req, res) => {
  if (bulkState.running) {
    bulkState.stopRequested = true;
  }
  res.json({ success: true });
});

app.post('/api/whatsapp/bulk', async (req, res) => {
  if (bulkState.running) {
    return res.status(400).json({ error: 'A bulk WhatsApp campaign is already running.' });
  }
  if (whatsappService.status !== 'open') {
    return res.status(400).json({ error: 'WhatsApp is not connected. Please scan the QR code first.' });
  }

  const {
    numbers = [],
    text = '',
    attachResume = false,
    delaySeconds = null,
    minDelaySeconds = 15,
    maxDelaySeconds = 45,
  } = req.body || {};
  const list = (Array.isArray(numbers) ? numbers : String(numbers).split(/[\n,;]+/))
    .map((n) => String(n).trim())
    .filter(Boolean);

  if (list.length === 0 || !String(text).trim()) {
    return res.status(400).json({ error: 'Please provide at least one phone number and a message.' });
  }

  const settings = await getSettings();
  const resumePath = attachResume ? settings.resumePath : null;
  const fallbackDelay = delaySeconds !== null && delaySeconds !== undefined ? Number(delaySeconds) : null;
  const minDelaySec = Math.max(1, Number(minDelaySeconds ?? fallbackDelay ?? 15));
  const maxDelaySec = Math.max(minDelaySec, Number(maxDelaySeconds ?? fallbackDelay ?? 45));

  bulkState = {
    running: true,
    stopRequested: false,
    total: list.length,
    sent: 0,
    failed: 0,
    minDelaySeconds: minDelaySec,
    maxDelaySeconds: maxDelaySec,
    nextDelaySeconds: null,
    results: [],
  };
  io.emit('whatsapp_bulk_progress', bulkState);
  res.json({ success: true, total: list.length, minDelaySeconds: minDelaySec, maxDelaySeconds: maxDelaySec });

  (async () => {
    await emitLog(`Starting Bulk WhatsApp campaign to ${list.length} recipient(s) (anti-ban delay: ${minDelaySec}-${maxDelaySec}s)...`, 'info', 'WHATSAPP');
    for (let i = 0; i < list.length; i++) {
      if (bulkState.stopRequested) {
        await emitLog('Bulk WhatsApp campaign stopped by user.', 'warning', 'WHATSAPP');
        break;
      }
      const phone = list[i];
      try {
        await whatsappService.sendDirectMessage({ phoneNumber: phone, text, resumePath });
        bulkState.sent++;
        bulkState.results.push({ phone, status: 'sent' });
        await emitLog(`[${i + 1}/${list.length}] WhatsApp sent to ${phone}`, 'success', 'WHATSAPP');
      } catch (err) {
        bulkState.failed++;
        bulkState.results.push({ phone, status: 'failed', error: err.message });
        await emitLog(`[${i + 1}/${list.length}] WhatsApp failed for ${phone}: ${err.message}`, 'error', 'WHATSAPP');
      }
      if (i < list.length - 1 && !bulkState.stopRequested) {
        const randomDelaySec = Math.floor(Math.random() * (maxDelaySec - minDelaySec + 1)) + minDelaySec;
        bulkState.nextDelaySeconds = randomDelaySec;
        io.emit('whatsapp_bulk_progress', { ...bulkState });
        await emitLog(`Anti-ban pause: waiting ${randomDelaySec}s before next recipient...`, 'info', 'WHATSAPP');
        const endAt = Date.now() + randomDelaySec * 1000;
        while (Date.now() < endAt && !bulkState.stopRequested) {
          await new Promise((r) => setTimeout(r, Math.min(500, endAt - Date.now())));
        }
        bulkState.nextDelaySeconds = null;
      } else {
        bulkState.nextDelaySeconds = null;
        io.emit('whatsapp_bulk_progress', { ...bulkState });
      }
    }
    bulkState.running = false;
    bulkState.nextDelaySeconds = null;
    io.emit('whatsapp_bulk_progress', { ...bulkState });
    await emitLog(`Bulk WhatsApp completed: ${bulkState.sent} sent, ${bulkState.failed} failed.`, 'info', 'WHATSAPP');
  })();
});

// Serve frontend build if exists
const clientDist = path.join(__dirname, '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, async () => {
  await getDb(); // Init database
  scheduler.start(); // Start background scheduler
  const sessionCreds = path.join(whatsappService.getSessionPath(), 'creds.json');
  if (fs.existsSync(sessionCreds)) {
    whatsappService.connect().catch(() => {});
  }
  console.log(`====================================================`);
  console.log(`🚀 JobAutomatic Server running at http://localhost:${PORT}`);
  console.log(`====================================================`);
});
