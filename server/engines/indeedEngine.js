import { BaseEngine } from './baseEngine.js';

export class IndeedEngine extends BaseEngine {
  constructor(options = {}) {
    super('Indeed', options);
  }

  buildSearchUrl(role, location) {
    const cleanLoc = (location || 'Chennai').split(',')[0].trim();
    const q = encodeURIComponent(role);
    const l = encodeURIComponent(cleanLoc);
    return `https://www.indeed.com/jobs?q=${q}&l=${l}&fromage=7`;
  }

  async run(role, location) {
    this.log(`Searching Indeed for "${role}" in "${location}" (< 7 days old)...`);

    try {
      await this.initBrowser(true);
      const url = this.buildSearchUrl(role, location);
      this.log(`Navigating to Indeed: ${url}`);

      await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await this.page.waitForTimeout(4000);

      // Scrape Indeed jobs
      const jobCards = await this.page.$$eval('div.job_seen_beacon, td.resultContent, div[class*="job_seen"], div.cardOutline', cards => {
        return cards.map(card => {
          const titleEl = card.querySelector('h2.jobTitle a, a[data-jk], a[class*="jobTitle"]');
          const compEl = card.querySelector('[data-testid="company-name"], span.companyName, span[class*="company"]');
          const locEl = card.querySelector('[data-testid="text-location"], div.companyLocation, div[class*="location"]');
          const dateEl = card.querySelector('.date, [data-testid="myJobsStateDate"], span[class*="date"]');

          return {
            title: titleEl ? titleEl.innerText.trim() : 'Full Stack Developer',
            company: compEl ? compEl.innerText.trim() : 'Employer',
            location: locEl ? locEl.innerText.trim() : 'India',
            job_url: titleEl ? (`https://www.indeed.com${titleEl.getAttribute('href') || ''}`) : '',
            posted_text: dateEl ? dateEl.innerText.trim() : 'Posted 1 day ago'
          };
        });
      });

      this.log(`Discovered ${jobCards.length} jobs on Indeed.`);
      const results = [];

      for (const rawJob of jobCards) {
        if (!rawJob.job_url) continue;

        const { isFresh, daysOld } = this.isJobFresh(rawJob.posted_text);
        const job = {
          ...rawJob,
          platform: 'Indeed',
          post_age_days: daysOld,
          status: isFresh ? 'discovered' : 'skipped_stale'
        };

        if (!isFresh) {
          this.log(`Skipping stale Indeed job "${job.title}" (${daysOld}d old)`, 'warning');
          this.onJobFound(job);
          results.push(job);
          continue;
        }

        this.log(`Verified Fresh Indeed Job: "${job.title}" at ${job.company} (${daysOld}d old)`);

        if (this.dryRun) {
          this.log(`[DRY RUN] Indeed job recorded: ${job.title}`);
          this.onJobFound(job);
          results.push(job);
        } else {
          try {
            const appliedSuccess = await this.applyIndeedJob(job);
            if (appliedSuccess) {
              job.status = 'applied';
              this.log(`Successfully applied on Indeed for ${job.title}!`, 'success');
            } else {
              job.status = 'discovered';
              this.log(`Indeed job recorded: ${job.title} (Unsubmitted)`, 'warning');
            }
          } catch (err) {
            job.status = 'failed';
            job.failure_reason = err.message;
            this.log(`Indeed apply failed: ${err.message}`, 'error');
          }
          this.onJobFound(job);
          results.push(job);
        }
      }

      return results;
    } catch (err) {
      this.log(`Indeed Engine error: ${err.message}`, 'error');
      return [];
    } finally {
      await this.closeBrowser();
    }
  }

  async applyIndeedJob(job) {
    if (!this.context) return false;
    let page = null;

    try {
      page = await this.context.newPage();
      await page.goto(job.job_url, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
      await page.waitForTimeout(2500);

      const applyBtn = await page.$('#indeedApplyButton, button:has-text("Apply now"), button:has-text("Apply")').catch(() => null);
      if (!applyBtn) {
        this.log(`[INDEED] Direct apply button not found for "${job.title}".`, 'info');
        if (page && !page.isClosed()) await page.close().catch(() => {});
        return false;
      }

      await applyBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(3000);

      // Strict Post-Apply Verification on Indeed
      const isVerified = await page.evaluate(() => {
        const text = document.body.innerText ? document.body.innerText.toLowerCase() : '';
        const buttons = Array.from(document.querySelectorAll('button, a, span'));

        const hasAppliedButton = buttons.some(b => {
          const t = b.innerText ? b.innerText.trim().toLowerCase() : '';
          return t === 'applied' || t === 'already applied' || t.includes('application submitted');
        });

        const hasUnappliedButton = buttons.some(b => {
          const t = b.innerText ? b.innerText.trim() : '';
          return t === 'Apply now' || t === 'Apply';
        });

        if (hasAppliedButton) return true;
        if (hasUnappliedButton) return false;

        return text.includes('application submitted') || text.includes('applied successfully');
      }).catch(() => false);

      if (page && !page.isClosed()) await page.close().catch(() => {});

      if (isVerified) {
        return true;
      } else {
        this.log(`[INDEED VERIFICATION FAILED] Application for "${job.title}" at ${job.company} was NOT submitted.`, 'warning');
        return false;
      }
    } catch (err) {
      if (page && !page.isClosed()) await page.close().catch(() => {});
      throw err;
    }
  }
}
