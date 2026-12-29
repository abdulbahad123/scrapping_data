import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.join(__dirname, '../../jobautomatic.db');

let dbInstance = null;

export async function getDb() {
  if (dbInstance) return dbInstance;

  dbInstance = await open({
    filename: dbPath,
    driver: sqlite3.Database
  });

  await initDb(dbInstance);
  return dbInstance;
}

async function initDb(db) {
  // Jobs table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_url TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      company TEXT,
      location TEXT,
      platform TEXT NOT NULL,
      posted_text TEXT,
      post_age_days INTEGER,
      status TEXT DEFAULT 'discovered',
      failure_reason TEXT,
      applied_at DATETIME,
      bot_qa TEXT,
      bot_replied INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Ensure columns exist for existing databases
  await db.exec(`ALTER TABLE jobs ADD COLUMN bot_qa TEXT`).catch(() => {});
  await db.exec(`ALTER TABLE jobs ADD COLUMN bot_replied INTEGER DEFAULT 0`).catch(() => {});

  // Settings table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Logs table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      platform TEXT
    );
  `);

  // Default settings tailored for Abdul Bahad
  const defaultSettings = {
    jobRole: 'Full Stack Developer',
    location: 'Chennai, India',
    experience: '0-2 Yrs',
    freshnessDays: '7',
    companyType: 'All',
    dryRun: 'false',
    applySpeed: 'fast', // 'fast' or 'standard'
    techStackKeywords: 'React, Node, Next, Express, MongoDB, JavaScript, TypeScript',
    scheduleEnabled: 'false',
    scheduleTime: '10:00',
    scheduleDays: JSON.stringify(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']),
    platforms: JSON.stringify({
      naukri: true,
      linkedin: true,
      indeed: true
    }),
    whatsappPhone: '9360157880',
    userProfile: JSON.stringify({
      fullName: 'Abdul Bahad',
      email: 'abdulbahad@nooryak.com',
      phone: '9360157880',
      whatsappPhone: '9360157880',
      portfolioUrl: 'https://abdulbahaddev.vercel.app/',
      resumePath: 'D:\\jobautomatic\\Abdulbahad_resume.pdf',
      expectedCtc: '10-14 LPA',
      currentCtc: '6-8 LPA',
      noticePeriod: '15 Days / Immediate',
      githubUrl: 'https://github.com',
      linkedinUrl: 'https://www.linkedin.com/in/abdulbahad',
      skills: 'React.js, Node.js, Express.js, MongoDB, Next.js, JavaScript, TypeScript, Tailwind CSS, Full Stack Web Development'
    })
  };

  for (const [key, value] of Object.entries(defaultSettings)) {
    await db.run(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, value]
    );
  }

  // Ensure default location is updated to Chennai & purge hidden Wellfound jobs
  await db.run(
    `UPDATE settings SET value = '"Chennai, India"' WHERE key = 'location' AND (value LIKE '%Bangalore%' OR value = '""')`
  ).catch(() => {});
  await db.run(`DELETE FROM jobs WHERE platform LIKE '%wellfound%'`).catch(() => {});
}

export async function saveJob(job) {
  const db = await getDb();
  try {
    const botQaStr = job.bot_qa ? (typeof job.bot_qa === 'string' ? job.bot_qa : JSON.stringify(job.bot_qa)) : null;
    const botReplied = job.bot_replied ? 1 : (job.bot_qa && Array.isArray(job.bot_qa) && job.bot_qa.length > 0 ? 1 : 0);

    const result = await db.run(
      `INSERT INTO jobs (job_url, title, company, location, platform, posted_text, post_age_days, status, bot_qa, bot_replied)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(job_url) DO UPDATE SET
       status = excluded.status,
       posted_text = excluded.posted_text,
       post_age_days = excluded.post_age_days,
       bot_qa = COALESCE(excluded.bot_qa, jobs.bot_qa),
       bot_replied = CASE WHEN excluded.bot_replied = 1 THEN 1 ELSE jobs.bot_replied END`,
      [
        job.job_url,
        job.title,
        job.company || 'Unknown',
        job.location || 'Remote',
        job.platform,
        job.posted_text || '',
        job.post_age_days ?? null,
        job.status || 'discovered',
        botQaStr,
        botReplied
      ]
    );
    return result;
  } catch (err) {
    console.error('Database Error saving job:', err.message);
  }
}

export async function updateJobStatus(jobUrl, status, failureReason = null, botQa = null) {
  const db = await getDb();
  const appliedAt = status === 'applied' ? new Date().toISOString() : null;
  const botQaStr = botQa ? (typeof botQa === 'string' ? botQa : JSON.stringify(botQa)) : null;
  const botReplied = botQa && Array.isArray(botQa) && botQa.length > 0 ? 1 : 0;

  await db.run(
    `UPDATE jobs SET
     status = ?,
     failure_reason = ?,
     applied_at = COALESCE(?, applied_at),
     bot_qa = COALESCE(?, bot_qa),
     bot_replied = CASE WHEN ? = 1 THEN 1 ELSE bot_replied END
     WHERE job_url = ?`,
    [status, failureReason, appliedAt, botQaStr, botReplied, jobUrl]
  );
}

export async function isJobAlreadyApplied(jobUrl) {
  const db = await getDb();
  const row = await db.get(`SELECT status FROM jobs WHERE job_url = ?`, [jobUrl]);
  return row && (row.status === 'applied' || row.status === 'skipped_duplicate');
}

export async function getJobs(limit = 100) {
  const db = await getDb();
  const rows = await db.all(`SELECT * FROM jobs ORDER BY id DESC LIMIT ?`, [limit]);
  return rows.map(r => {
    let parsedQa = null;
    if (r.bot_qa) {
      try {
        parsedQa = typeof r.bot_qa === 'string' ? JSON.parse(r.bot_qa) : r.bot_qa;
      } catch {
        parsedQa = [];
      }
    }
    return {
      ...r,
      bot_qa: parsedQa,
      bot_replied: r.bot_replied === 1 || (parsedQa && parsedQa.length > 0) ? 1 : 0
    };
  });
}

export async function getStats() {
  const db = await getDb();
  const totalDiscovered = await db.get(`SELECT COUNT(*) as count FROM jobs`);
  const totalApplied = await db.get(`SELECT COUNT(*) as count FROM jobs WHERE status = 'applied'`);
  const totalFailed = await db.get(`SELECT COUNT(*) as count FROM jobs WHERE status = 'failed'`);
  const totalSkippedStale = await db.get(`SELECT COUNT(*) as count FROM jobs WHERE status = 'skipped_stale'`);
  
  return {
    discovered: totalDiscovered?.count || 0,
    applied: totalApplied?.count || 0,
    failed: totalFailed?.count || 0,
    skippedStale: totalSkippedStale?.count || 0
  };
}

export async function getSettings() {
  const db = await getDb();
  const rows = await db.all(`SELECT key, value FROM settings`);
  const settingsObj = {};
  for (const row of rows) {
    try {
      settingsObj[row.key] = JSON.parse(row.value);
    } catch {
      settingsObj[row.key] = row.value;
    }
  }
  return settingsObj;
}

export async function saveSettings(newSettings) {
  const db = await getDb();
  for (const [key, value] of Object.entries(newSettings)) {
    const valString = typeof value === 'object' ? JSON.stringify(value) : String(value);
    await db.run(
      `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, valString]
    );
  }
}

export async function addLog(level, message, platform = 'SYSTEM') {
  const db = await getDb();
  await db.run(`INSERT INTO logs (level, message, platform) VALUES (?, ?, ?)`, [level, message, platform]);
}

export async function getLogs(limit = 150) {
  const db = await getDb();
  return await db.all(`SELECT * FROM logs ORDER BY id DESC LIMIT ?`, [limit]);
}

export async function clearAllData() {
  const db = await getDb();
  await db.exec(`DELETE FROM jobs;`);
  await db.exec(`DELETE FROM logs;`);
  await db.exec(`DELETE FROM sqlite_sequence WHERE name IN ('jobs', 'logs');`);
  return true;
}

export async function cleanUnverifiedAppliedJobs() {
  const db = await getDb();
  await db.run(
    `UPDATE jobs SET status = 'discovered' WHERE status = 'applied' AND (failure_reason IS NOT NULL OR bot_replied = 0 OR bot_qa IS NULL)`
  );
  return true;
}
