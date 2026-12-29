import { BaseEngine } from './baseEngine.js';
import { aiService } from '../services/aiService.js';

export class WellfoundEngine extends BaseEngine {
  constructor(options = {}) {
    super('Wellfound', options);
  }

  buildSearchUrl(role, location) {
    const cleanLoc = (location || 'Chennai').split(',')[0].trim();
    const roleSlug = encodeURIComponent(role.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    const locSlug = encodeURIComponent(cleanLoc.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    return `https://wellfound.com/role/l/${roleSlug}/${locSlug}`;
  }

  async run(role, location) {
    this.log(`Searching Startup Jobs on Wellfound for "${role}" in "${location}" (< 7 days)...`);

    try {
      await this.initBrowser(false); // Visible browser context to use session
      const url = this.buildSearchUrl(role, location);
      this.log(`Navigating to Wellfound: ${url}`);

      await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await this.page.waitForTimeout(3000);

      // Scroll to trigger lazy loading
      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2)).catch(() => {});
      await this.page.waitForTimeout(1500);

      // Scrape job items on Wellfound with standard CSS selectors only
      const jobCards = await this.page.$$eval('[data-test="JobSearchResultTile"], .styles_component__Op8z2, div[class*="JobSearchResult"], div[class*="styles_component"]', cards => {
        return cards.map(card => {
          const titleEl = card.querySelector('a.styles_title__J52_b, h2 a, a[href*="/jobs/"]');
          const compEl = card.querySelector('h2.styles_startupName__N51_n, .styles_name__oQn8D, a[class*="startupName"]');
          const locEl = card.querySelector('.styles_location__U1q_1, .styles_locations__t65h2');
          const timeEl = card.querySelector('.styles_posted__x_a66, span[class*="posted"]');

          return {
            title: titleEl ? titleEl.innerText.trim() : 'Full Stack Developer',
            company: compEl ? compEl.innerText.trim() : 'Tech Startup',
            location: locEl ? locEl.innerText.trim() : 'Remote / India',
            job_url: titleEl ? titleEl.href : 'https://wellfound.com/jobs',
            posted_text: timeEl ? timeEl.innerText.trim() : 'Just posted'
          };
        });
      });

      this.log(`Discovered ${jobCards.length} Startup jobs on Wellfound.`);
      const results = [];

      for (const rawJob of jobCards) {
        if (!rawJob.job_url) continue;

        const { isFresh, daysOld } = this.isJobFresh(rawJob.posted_text);
        const job = {
          ...rawJob,
          platform: 'Wellfound',
          post_age_days: daysOld,
          status: isFresh ? 'discovered' : 'skipped_stale'
        };

        if (!isFresh) {
          this.log(`Skipping stale startup job "${job.title}" at ${job.company} (${daysOld}d old)`, 'warning');
          this.onJobFound(job);
          results.push(job);
          continue;
        }

        this.log(`Verified Fresh Startup Job: "${job.title}" at ${job.company} (${daysOld}d old)`);

        if (this.dryRun) {
          this.log(`[DRY RUN] Wellfound job recorded: ${job.title}`);
          this.onJobFound(job);
          results.push(job);
        } else {
          try {
            const appliedSuccess = await this.applyWellfoundJob(job);
            if (appliedSuccess) {
              job.status = 'applied';
              this.log(`Successfully applied to startup ${job.company} for ${job.title}!`, 'success');
            } else {
              job.status = 'discovered';
              this.log(`Wellfound job recorded: ${job.title} (Unsubmitted)`, 'warning');
            }
          } catch (err) {
            job.status = 'failed';
            job.failure_reason = err.message;
            this.log(`Failed applying on Wellfound: ${err.message}`, 'error');
          }
          this.onJobFound(job);
          results.push(job);
        }
      }

      return results;
    } catch (err) {
      this.log(`Wellfound Engine error: ${err.message}`, 'error');
      return [];
    } finally {
      await this.closeBrowser();
    }
  }

  async applyWellfoundJob(job) {
    if (!this.context) return false;
    let page = null;

    try {
      page = await this.context.newPage();
      await page.goto(job.job_url, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
      await page.waitForTimeout(2500);

      const applyBtn = await page.$('button:has-text("Apply"), button:has-text("Apply Now")').catch(() => null);
      if (!applyBtn) {
        this.log(`[WELLFOUND] No direct Apply button found for "${job.title}" (Requires login or external link).`, 'info');
        if (page && !page.isClosed()) await page.close().catch(() => {});
        return false;
      }

      await applyBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(2000);

      // Auto-generate customized AI note to founder
      const noteInput = await page.$('textarea[name="note"], textarea[placeholder*="note"], textarea').catch(() => null);
      if (noteInput && (await noteInput.isVisible().catch(() => false))) {
        const coverNote = await aiService.generateCoverNote(job.title, job.company, this.userProfile);
        await noteInput.fill(coverNote).catch(() => {});
        this.log(`[WELLFOUND AI] Generated note for founder at ${job.company}: "${coverNote.substring(0, 60)}..."`);
      }

      const submitBtn = await page.$('button[type="submit"]:has-text("Send Application"), button:has-text("Send application"), button:has-text("Submit application"), button[type="submit"]').catch(() => null);

      if (submitBtn && (await submitBtn.isVisible().catch(() => false))) {
        await submitBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(3000);
      }

      // Strict Post-Apply Verification on Wellfound
      const isVerified = await page.evaluate(() => {
        const text = document.body.innerText ? document.body.innerText.toLowerCase() : '';
        const buttons = Array.from(document.querySelectorAll('button, a, span'));

        const hasAppliedButton = buttons.some(b => {
          const t = b.innerText ? b.innerText.trim().toLowerCase() : '';
          return t === 'applied' || t === 'already applied' || t.includes('application sent');
        });

        const hasUnappliedButton = buttons.some(b => {
          const t = b.innerText ? b.innerText.trim() : '';
          return t === 'Apply' || t === 'Apply Now';
        });

        if (hasAppliedButton) return true;
        if (hasUnappliedButton) return false;

        return text.includes('application sent') || text.includes('applied successfully');
      }).catch(() => false);

      if (page && !page.isClosed()) await page.close().catch(() => {});

      if (isVerified) {
        return true;
      } else {
        this.log(`[WELLFOUND VERIFICATION FAILED] Application for "${job.title}" at ${job.company} was NOT submitted.`, 'warning');
        return false;
      }
    } catch (err) {
      if (page && !page.isClosed()) await page.close().catch(() => {});
      throw err;
    }
  }
}
