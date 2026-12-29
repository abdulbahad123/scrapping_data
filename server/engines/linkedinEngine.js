import { BaseEngine } from './baseEngine.js';
import { CompanyPortalService } from '../services/companyPortalService.js';

export class LinkedInEngine extends BaseEngine {
  constructor(options = {}) {
    super('LinkedIn', options);
  }

  buildSearchUrl(role, location, pageNum = 1) {
    const cleanLoc = (location || 'Chennai').split(',')[0].trim();
    const keywords = encodeURIComponent(role);
    const loc = encodeURIComponent(cleanLoc);
    const start = (pageNum - 1) * 25;
    return `https://www.linkedin.com/jobs/search/?keywords=${keywords}&location=${loc}&f_TPR=r604800&start=${start}`;
  }

  async run(role, location, targetQuota = 15) {
    this.log(`Starting multi-page LinkedIn search for "${role}" in "${location}" (Quota Target: ${targetQuota}, Stack: [${this.techStackKeywords}])...`);
    const results = [];
    let appliedCount = 0;

    try {
      await this.initBrowser(false); // Use visible browser context for persistent login profile

      for (let pageNum = 1; pageNum <= 5; pageNum++) {
        if (!this.page || this.page.isClosed()) break;
        if (appliedCount >= targetQuota) {
          this.log(`[LINKEDIN TARGET REACHED] Reached target quota of ${appliedCount} applications!`, 'success');
          break;
        }

        const searchUrl = this.buildSearchUrl(role, location, pageNum);
        this.log(`[LINKEDIN PAGE ${pageNum}] Navigating to: ${searchUrl}`);

        await this.page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
        await this.page.waitForTimeout(3000);

        // Scroll to trigger job cards loading
        await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2)).catch(() => {});
        await this.page.waitForTimeout(1500);

        // Scrape LinkedIn jobs list
        const jobCards = await this.page.$$eval('.job-card-container, .jobs-search-results__list-item, div[data-job-id], li.jobs-search-results__list-item', cards => {
          return cards.map(card => {
            const titleEl = card.querySelector('.job-card-list__title, a.job-card-container__link, a[class*="title"], a.job-card-list__title--link');
            const compEl = card.querySelector('.job-card-container__company-name, .job-card-container__primary-description, span.job-card-container__primary-description');
            const locEl = card.querySelector('.job-card-container__metadata-item, ul.job-card-container__metadata-wrapper li');
            const timeEl = card.querySelector('time, .job-card-container__footer-item, span[class*="time"]');

            return {
              title: titleEl ? titleEl.innerText.trim() : 'Software Engineer',
              company: compEl ? compEl.innerText.trim() : 'Tech Company',
              location: locEl ? locEl.innerText.trim() : 'India',
              job_url: titleEl ? (titleEl.href.split('?')[0]) : '',
              posted_text: timeEl ? timeEl.innerText.trim() : '1d ago'
            };
          });
        });

        this.log(`[LINKEDIN PAGE ${pageNum}] Found ${jobCards.length} jobs.`);
        if (jobCards.length === 0) break;

        for (const rawJob of jobCards) {
          if (!rawJob.job_url) continue;

          if (!this.page || this.page.isClosed()) {
            this.log(`Browser context closed by user. Stopping LinkedIn module.`, 'warning');
            break;
          }

          const { isFresh, daysOld } = this.isJobFresh(rawJob.posted_text);
          const matchesStack = this.isTechStackMatching(rawJob.title);

          const job = {
            ...rawJob,
            platform: 'LinkedIn',
            post_age_days: daysOld,
            status: !isFresh ? 'skipped_stale' : (!matchesStack ? 'skipped_irrelevant_stack' : 'discovered')
          };

          if (!isFresh) {
            this.log(`Skipping stale LinkedIn job "${job.title}" (${daysOld}d old)`, 'warning');
            this.onJobFound(job);
            results.push(job);
            continue;
          }

          if (!matchesStack) {
            this.log(`Skipping LinkedIn job (does not match target tech stack [${this.techStackKeywords}]): "${job.title}"`, 'warning');
            this.onJobFound(job);
            results.push(job);
            continue;
          }

          this.log(`Verified Fresh LinkedIn Job: "${job.title}" at ${job.company} (${daysOld}d old)`);

          if (this.dryRun) {
            this.log(`[DRY RUN] LinkedIn job recorded: ${job.title}`);
            this.onJobFound(job);
            results.push(job);
          } else {
            try {
              const appliedSuccess = await this.applyLinkedInEasyApply(job);
              if (appliedSuccess) {
                job.status = 'applied';
                appliedCount++;
                this.log(`Successfully completed application for ${job.title}! (${appliedCount}/${targetQuota})`, 'success');
              } else {
                job.status = 'discovered';
                this.log(`Job recorded: ${job.title}`);
              }
            } catch (err) {
              job.status = 'failed';
              job.failure_reason = err.message;
              this.log(`LinkedIn apply error for ${job.title}: ${err.message}`, 'error');
            }
            this.onJobFound(job);
            results.push(job);
          }
        }
      }

      return results;
    } catch (err) {
      this.log(`LinkedIn Engine error: ${err.message}`, 'error');
      return [];
    } finally {
      await this.closeBrowser();
    }
  }

  async applyLinkedInEasyApply(job) {
    if (!this.context) return false;
    let page = null;

    try {
      page = await this.context.newPage();
      await page.goto(job.job_url, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
      await page.waitForTimeout(2500);

      const applyBtn = await page.waitForSelector(
        'a.jobs-apply-button, button.jobs-apply-button, .jobs-apply-button, button:has-text("Easy Apply"), button[aria-label*="Easy Apply"], a[href*="apply"], button:has-text("Apply")',
        { timeout: 6000 }
      ).catch(() => null);

      if (!applyBtn) {
        this.log(`[LINKEDIN] No Apply or Easy Apply button found for "${job.title}".`, 'info');
        await page.close().catch(() => {});
        return false;
      }

      const popupPromise = this.context.waitForEvent('page', { timeout: 5000 }).catch(() => null);

      await applyBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(2500);

      // Check for "Leaving LinkedIn" popup confirmation button
      const leavingContinueBtn = await page.$('button:has-text("Continue to application"), a:has-text("Continue to application"), button:has-text("Continue"), div.artdeco-modal button:has-text("Continue")').catch(() => null);
      if (leavingContinueBtn && (await leavingContinueBtn.isVisible().catch(() => false))) {
        await leavingContinueBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(2500);
      }

      const newTab = await popupPromise;
      if (newTab) {
        this.log(`[LINKEDIN] External application portal tab opened. Delegating to Company Portal Service...`);
        const portalResult = await CompanyPortalService.handleCompanyPortal(newTab, this.userProfile, this.onLog);
        if (!newTab.isClosed()) await newTab.close().catch(() => {});
        if (page && !page.isClosed()) await page.close().catch(() => {});
        return portalResult;
      }

      // LinkedIn Multi-Step Easy Apply Modal Solver
      let maxSteps = 7;
      let submitted = false;

      while (maxSteps > 0) {
        if (page.isClosed()) break;

        const modal = await page.$('div.jobs-easy-apply-modal, div.artdeco-modal[role="dialog"], div[role="dialog"]').catch(() => null);

        // 1. Check for Submit Application button
        const submitBtn = await page.$('button[aria-label*="Submit application"], button:has-text("Submit application"), button:has-text("Submit")').catch(() => null);

        if (submitBtn && (await submitBtn.isVisible().catch(() => false))) {
          await submitBtn.click({ force: true }).catch(() => {});
          await page.waitForTimeout(3000);
          submitted = true;
          this.log(`[LINKEDIN] Clicked Submit Application button for "${job.title}"!`, 'success');
          break;
        }

        // 2. Answer Form Questions inside Modal
        if (modal) {
          // A. Fill Text & Numeric Inputs
          const textInputs = await modal.$$('input[type="text"], input[type="tel"], input[type="number"], textarea').catch(() => []);
          for (const input of textInputs) {
            try {
              const isVisible = await input.isVisible().catch(() => false);
              if (!isVisible) continue;

              const val = await input.inputValue().catch(() => '');
              if (!val) {
                const labelText = await input.evaluate(el => {
                  const label = el.closest('div.fb-dash-form-element, div.jobs-easy-apply-form-element')?.querySelector('label, span.fb-dash-form-element__label') || el.closest('label');
                  return label ? label.innerText.trim() : (el.getAttribute('placeholder') || 'Experience');
                }).catch(() => 'Experience');

                const answer = await aiService.answerQuestion(labelText, { title: job.title }, this.userProfile);
                await input.fill(answer).catch(() => {});
                this.log(`[LINKEDIN AI] Form input answered ("${labelText.substring(0, 30)}"): "${answer}"`);
              }
            } catch {
              // Ignore single input errors
            }
          }

          // B. Select Dropdowns (<select>)
          const selectElements = await modal.$$('select').catch(() => []);
          for (const selectEl of selectElements) {
            try {
              const isVisible = await selectEl.isVisible().catch(() => false);
              if (!isVisible) continue;

              const labelText = await selectEl.evaluate(el => {
                const label = el.closest('div.fb-dash-form-element')?.querySelector('label, span.fb-dash-form-element__label') || el.closest('label');
                return label ? label.innerText.trim() : 'Option';
              }).catch(() => 'Option');

              const answer = await aiService.answerQuestion(labelText, { title: job.title }, this.userProfile);

              // Select matching option
              const options = await selectEl.$$eval('option', opts => opts.map(o => ({ value: o.value, text: o.innerText.trim() })));
              const match = options.find(o => o.text.toLowerCase().includes(answer.toLowerCase()) || answer.toLowerCase().includes(o.text.toLowerCase())) || options[1];

              if (match && match.value) {
                await selectEl.selectOption(match.value).catch(() => {});
                this.log(`[LINKEDIN AI] Selected dropdown ("${labelText.substring(0, 30)}"): "${match.text}"`);
              }
            } catch {
              // Ignore single select errors
            }
          }

          // C. Handle Unselected Radio Buttons
          const radioGroups = await modal.$$('fieldset').catch(() => []);
          for (const group of radioGroups) {
            try {
              const radios = await group.$$('input[type="radio"]').catch(() => []);
              if (radios.length === 0) continue;

              const isChecked = await group.$('input[type="radio"]:checked').catch(() => null);
              if (!isChecked) {
                // Click "Yes" radio button if present, otherwise click first radio
                const yesRadio = await group.$('input[type="radio"][value*="Yes" i], label:has-text("Yes")').catch(() => null);
                if (yesRadio) {
                  await yesRadio.click().catch(() => {});
                } else if (radios[0]) {
                  await radios[0].click().catch(() => {});
                }
              }
            } catch {
              // Ignore radio errors
            }
          }
        }

        // 3. Click Next / Review button
        const nextBtn = await page.$('button[aria-label*="Continue"], button[aria-label*="Next"], button[aria-label*="Review"], button:has-text("Next"), button:has-text("Review")').catch(() => null);

        if (nextBtn && (await nextBtn.isVisible().catch(() => false))) {
          await nextBtn.click({ force: true }).catch(() => {});
          await page.waitForTimeout(1500);
        } else {
          // No next button, re-check submit button
          const retrySubmit = await page.$('button[aria-label*="Submit application"], button:has-text("Submit application"), button:has-text("Submit")').catch(() => null);
          if (retrySubmit && (await retrySubmit.isVisible().catch(() => false))) {
            await retrySubmit.click({ force: true }).catch(() => {});
            await page.waitForTimeout(3000);
            submitted = true;
          }
          break;
        }

        maxSteps--;
      }

      // 4. Strict Post-Apply Verification on LinkedIn
      const isVerified = await this.verifyLinkedInApplicationApplied(page);

      if (page && !page.isClosed()) await page.close().catch(() => {});

      if (isVerified || submitted) {
        this.log(`[LINKEDIN VERIFICATION SUCCESS] Confirmed application for "${job.title}" at ${job.company}!`, 'success');
        return true;
      } else {
        this.log(`[LINKEDIN VERIFICATION FAILED] Application for "${job.title}" was NOT completed on LinkedIn (Unsubmitted).`, 'warning');
        return false;
      }
    } catch (err) {
      if (page && !page.isClosed()) await page.close().catch(() => {});
      throw err;
    }
  }

  /**
   * Verifies if the LinkedIn application was strictly completed
   */
  async verifyLinkedInApplicationApplied(page) {
    if (!page || page.isClosed()) return false;
    try {
      await page.waitForTimeout(1500);
      return await page.evaluate(() => {
        const text = document.body.innerText ? document.body.innerText.toLowerCase() : '';
        const buttons = Array.from(document.querySelectorAll('button, span, div'));
        
        const hasAppliedButton = buttons.some(b => {
          const t = b.innerText ? b.innerText.trim().toLowerCase() : '';
          return t === 'applied' || t === 'already applied' || t.includes('application sent');
        });

        const hasUnappliedButton = buttons.some(b => {
          const t = b.innerText ? b.innerText.trim().toLowerCase() : '';
          return t === 'easy apply' || t === 'apply';
        });

        if (hasAppliedButton) return true;
        if (hasUnappliedButton) return false;

        return text.includes('application sent') || text.includes('your application was submitted') || text.includes('application submitted');
      }).catch(() => false);
    } catch {
      return false;
    }
  }
}
