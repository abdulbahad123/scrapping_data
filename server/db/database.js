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

  // Scrape Groups table (for Job HR & Business/Freelancing Enquiry lists)
  await db.exec(`
    CREATE TABLE IF NOT EXISTS scrape_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      purpose TEXT DEFAULT 'business_enquiry',
      query_text TEXT,
      location TEXT,
      only_no_website INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Scraped Contacts table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS scrape_contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      name TEXT,
      phone TEXT NOT NULL,
      category TEXT,
      location TEXT,
      address TEXT,
      website TEXT,
      maps_url TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(group_id, phone),
      FOREIGN KEY (group_id) REFERENCES scrape_groups(id) ON DELETE CASCADE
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

// ==========================================
// Scrape Groups & Contacts Helpers
// ==========================================

export async function createScrapeGroup({ name, purpose = 'business_enquiry', queryText = '', location = '', onlyNoWebsite = false }) {
  const db = await getDb();
  const cleanName = String(name || '').trim() || `Group ${new Date().toLocaleDateString()}`;
  const res = await db.run(
    `INSERT INTO scrape_groups (name, purpose, query_text, location, only_no_website)
     VALUES (?, ?, ?, ?, ?)`,
    [cleanName, purpose, queryText, location, onlyNoWebsite ? 1 : 0]
  );
  return await db.get(`SELECT * FROM scrape_groups WHERE id = ?`, [res.lastID]);
}

export async function getScrapeGroups() {
  const db = await getDb();
  return await db.all(`
    SELECT g.*,
      (SELECT COUNT(*) FROM scrape_contacts c WHERE c.group_id = g.id) AS contact_count
    FROM scrape_groups g
    ORDER BY g.id DESC
  `);
}

export async function getScrapeGroupById(id) {
  const db = await getDb();
  return await db.get(`SELECT * FROM scrape_groups WHERE id = ?`, [id]);
}

export async function deleteScrapeGroup(id) {
  const db = await getDb();
  await db.run(`DELETE FROM scrape_contacts WHERE group_id = ?`, [id]);
  await db.run(`DELETE FROM scrape_groups WHERE id = ?`, [id]);
  return true;
}

export async function saveScrapeContact(contact) {
  const db = await getDb();
  const phone = String(contact.phone || '').replace(/\D/g, '');
  if (!phone || !contact.group_id) return null;
  try {
    const res = await db.run(
      `INSERT OR IGNORE INTO scrape_contacts (group_id, name, phone, category, location, address, website, maps_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        contact.group_id,
        contact.name || '',
        phone,
        contact.category || '',
        contact.location || '',
        contact.address || '',
        contact.website || '',
        contact.maps_url || '',
      ]
    );
    return res.changes > 0 ? await db.get(`SELECT * FROM scrape_contacts WHERE id = ?`, [res.lastID]) : null;
  } catch {
    return null;
  }
}

export async function getScrapeContacts(groupId) {
  const db = await getDb();
  return await db.all(`SELECT * FROM scrape_contacts WHERE group_id = ? ORDER BY id DESC`, [groupId]);
}

export async function deleteScrapeContact(contactId) {
  const db = await getDb();
  await db.run(`DELETE FROM scrape_contacts WHERE id = ?`, [contactId]);
  return true;
}
