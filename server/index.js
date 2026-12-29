import express from 'express';
import http from 'http';
import { Server as SocketServer } from 'socket.io';
import cors from 'cors';
import path from 'path';
import multer from 'multer';
import fs from 'fs';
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

app.use(cors());
app.use(express.json());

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
  console.log(`====================================================`);
  console.log(`🚀 JobAutomatic Server running at http://localhost:${PORT}`);
  console.log(`====================================================`);
});
