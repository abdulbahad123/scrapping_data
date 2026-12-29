import { BaseEngine } from './baseEngine.js';
import { CompanyPortalService } from '../services/companyPortalService.js';
import { aiService } from '../services/aiService.js';

export class NaukriEngine extends BaseEngine {
  constructor(options = {}) {
    super('Naukri', options);
  }

  buildSearchUrl(role, location, experience, pageNum = 1) {
    const cleanLoc = (location || 'Chennai').split(',')[0].trim();
    const roleSlug = encodeURIComponent(role.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    const locationSlug = encodeURIComponent(cleanLoc.toLowerCase().replace(/[^a-z0-9]+/g, '-'));

    if (pageNum > 1) {
      return `https://www.naukri.com/${roleSlug}-jobs-in-${locationSlug}-${pageNum}?k=${encodeURIComponent(role)}&l=${encodeURIComponent(cleanLoc)}&jobAge=7`;
    }
    return `https://www.naukri.com/${roleSlug}-jobs-in-${locationSlug}?k=${encodeURIComponent(role)}&l=${encodeURIComponent(cleanLoc)}&jobAge=7`;
  }

  async run(role, location, experience = '0-2 Yrs', targetQuota = 15) {
    this.log(`Starting multi-page search for "${role}" in "${location}" (Quota Target: ${targetQuota}, Stack Filter: [${this.techStackKeywords}])...`);
    const results = [];
    let appliedCount = 0;

    try {
      await this.initBrowser(false); // Use visible browser context

      for (let pageNum = 1; pageNum <= 5; pageNum++) {
        if (!this.page || this.page.isClosed()) break;
        if (appliedCount >= targetQuota) {
          this.log(`[NAUKRI TARGET REACHED] Reached target quota of ${appliedCount} applications!`, 'success');
          break;
        }

        const searchUrl = this.buildSearchUrl(role, location, experience, pageNum);
        this.log(`[NAUKRI PAGE ${pageNum}] Navigating to: ${searchUrl}`);

        await this.page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
        await this.page.waitForTimeout(3000);

        // Scroll to trigger lazy loading
        await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2)).catch(() => {});
        await this.page.waitForTimeout(1500);

        // Extract job cards
        const jobCards = await this.page.$$eval('.srp-jobtuple-wrapper, article.jobTuple, div.cust-job-tuple, div[data-job-id], div.tuple', cards => {
          return cards.map(card => {
            const titleEl = card.querySelector('a.title, a.job-title, a[class*="title"]');
            const compEl = card.querySelector('a.comp-name, a.subTitle, span.comp-name');
            const locEl = card.querySelector('span.loc-wrap, li.location, span.loc');
            const dateEl = card.querySelector('span.job-post-day, span.posted-date, span[class*="date"]');
            const applyBtn = card.querySelector('.apply-button, button.apply, button[class*="apply"]');

            return {
              title: titleEl ? titleEl.innerText.trim() : 'Full Stack Developer',
              company: compEl ? compEl.innerText.trim() : 'Tech Recruiter',
              location: locEl ? locEl.innerText.trim() : 'India',
              job_url: titleEl ? titleEl.href : '',
              posted_text: dateEl ? dateEl.innerText.trim() : 'Just posted',
              hasEasyApply: !!applyBtn
            };
          });
        });

        this.log(`[NAUKRI PAGE ${pageNum}] Discovered ${jobCards.length} listings.`);
        if (jobCards.length === 0) break;

        for (const rawJob of jobCards) {
          if (!rawJob.job_url) continue;

          if (!this.page || this.page.isClosed()) {
            this.log(`Browser context closed by user. Stopping Naukri module.`, 'warning');
            break;
          }
          break;
        }

        const { isFresh, daysOld } = this.isJobFresh(rawJob.posted_text);
        const matchesStack = this.isTechStackMatching(rawJob.title);

        const job = {
          ...rawJob,
          platform: 'Naukri',
          post_age_days: daysOld,
          status: !isFresh ? 'skipped_stale' : (!matchesStack ? 'skipped_irrelevant_stack' : 'discovered')
        };

        if (!isFresh) {
          this.log(`Skipping stale job "${job.title}" (${daysOld}d old)`, 'warning');
          this.onJobFound(job);
          results.push(job);
          continue;
        }

        if (!matchesStack) {
          this.log(`Skipping job (does not match target tech stack [${this.techStackKeywords}]): "${job.title}"`, 'warning');
          this.onJobFound(job);
          results.push(job);
          continue;
        }

        this.log(`Verified Fresh Matching Tech Stack Job: "${job.title}" at ${job.company} (${daysOld}d old)`);

        if (this.dryRun) {
          this.log(`[DRY RUN] Job recorded: ${job.title}`);
          this.onJobFound(job);
          results.push(job);
        } else {
          try {
            const appliedSuccess = await this.applyToNaukriJob(job);
            if (appliedSuccess) {
              job.status = 'applied';
              appliedCount++;
              this.log(`Successfully applied to ${job.title} at ${job.company}! (${appliedCount}/${targetQuota})`, 'success');
            } else {
              job.status = 'discovered';
              this.log(`Recorded job for ${job.title} at ${job.company}`);
            }
          } catch (err) {
            job.status = 'failed';
            job.failure_reason = err.message;
            this.log(`Could not auto-apply to ${job.title}: ${err.message}`, 'error');
          }
          this.onJobFound(job);
          results.push(job);
        }
      }

      return results;
    } catch (err) {
      this.log(`Naukri engine error: ${err.message}`, 'error');
      return [];
    } finally {
      await this.closeBrowser();
    }
  }

  async applyToNaukriJob(job) {
    if (!this.context) return false;
    let page = null;

    try {
      page = await this.context.newPage();
      await page.goto(job.job_url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(2500);

      // Find apply button
      const applyBtn = await page.waitForSelector(
        'button.apply-button, #apply-button, button:has-text("Apply"), a:has-text("Apply"), button:has-text("I am interested"), a:has-text("I am interested"), button:has-text("Apply on company site"), a:has-text("Apply on company site"), .apply-btn, .tuple-apply-button',
        { timeout: 6000 }
      ).catch(() => null);

      if (applyBtn) {
        const popupPromise = this.context.waitForEvent('page', { timeout: 3000 }).catch(() => null);

        await applyBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(2500);

        const newTab = await popupPromise;
        const targetPage = newTab || page;

        // Check and handle Naukri Chatbot Questionnaire Popup on targetPage and page
        let chatResult = await this.handleNaukriChatbot(targetPage, job);
        if (!chatResult.handled && targetPage !== page) {
          chatResult = await this.handleNaukriChatbot(page, job);
        }

        if (chatResult.qaList && chatResult.qaList.length > 0) {
          job.bot_qa = chatResult.qaList;
          job.bot_replied = 1;
        }

        // Trigger Company Portal Automation Engine for external form filling if chatbot was not present
        if (!chatResult.handled) {
          await CompanyPortalService.handleCompanyPortal(targetPage, this.userProfile, this.onLog);
        }

        const isVerified = await this.verifyNaukriApplicationApplied(targetPage);

        if (newTab && !newTab.isClosed()) await newTab.close().catch(() => {});
        if (page && !page.isClosed()) await page.close().catch(() => {});

        if (isVerified) {
          return true;
        } else {
          this.log(`[NAUKRI VERIFICATION] Job "${job.title}" at ${job.company} was NOT confirmed as applied on site (Apply button still present).`, 'warning');
          return false;
        }
      }

      // Check and handle Naukri Chatbot Questionnaire Popup on current page
      const chatResult = await this.handleNaukriChatbot(page, job);
      if (chatResult.qaList && chatResult.qaList.length > 0) {
        job.bot_qa = chatResult.qaList;
        job.bot_replied = 1;
      }

      if (!chatResult.handled) {
        await CompanyPortalService.handleCompanyPortal(page, this.userProfile, this.onLog);
      }

      const isVerified = await this.verifyNaukriApplicationApplied(page);

      if (page && !page.isClosed()) await page.close().catch(() => {});

      if (isVerified) {
        return true;
      } else {
        this.log(`[NAUKRI VERIFICATION] Job "${job.title}" at ${job.company} was NOT confirmed as applied on site.`, 'warning');
        return false;
      }
    } catch (err) {
      if (page && !page.isClosed()) await page.close().catch(() => {});
      throw err;
    }
  }

  /**
   * Verifies if the job was genuinely submitted on Naukri by inspecting page elements
   */
  async verifyNaukriApplicationApplied(page) {
    if (!page || page.isClosed()) return false;
    try {
      await page.waitForTimeout(2000);

      const isAppliedConfirmed = await page.evaluate(() => {
        const text = document.body.innerText ? document.body.innerText.toLowerCase() : '';
        const buttons = Array.from(document.querySelectorAll('button, a, div[class*="apply"]'));
        
        const hasAppliedButton = buttons.some(b => {
          const t = b.innerText ? b.innerText.trim().toLowerCase() : '';
          return t === 'applied' || t === 'already applied' || t.includes('application sent') || t.includes('applied successfully');
        });

        const hasUnappliedButton = buttons.some(b => {
          const t = b.innerText ? b.innerText.trim() : '';
          return t === 'Apply' || t === 'Apply on company site';
        });

        if (hasAppliedButton) return true;
        if (hasUnappliedButton) return false;

        return text.includes('application sent') || text.includes('applied successfully') || text.includes('you have applied');
      }).catch(() => false);

      return isAppliedConfirmed;
    } catch {
      return false;
    }
  }

  /**
   * Automates typing answers into the Naukri Recruiter Chatbot Popup and records Q&A history
   */
  async handleNaukriChatbot(targetPage, job = {}) {
    if (!targetPage || targetPage.isClosed()) return { handled: false, qaList: [] };
    const qaList = [];

    try {
      this.log(`[NAUKRI CHATBOT] Checking for recruiter chatbot drawer...`);
      
      const chatInputSelectors = [
        'input[placeholder*="Type message" i]',
        'textarea[placeholder*="Type message" i]',
        'input[placeholder*="message" i]',
        'textarea[placeholder*="message" i]',
        'input[placeholder*="type" i]',
        'textarea[placeholder*="type" i]',
        '[placeholder*="Type message" i]',
        'input[class*="chat" i]',
        'textarea[class*="chat" i]',
        'input[type="text"][class*="input" i]',
        'div[class*="chat"] input',
        'div[class*="drawer"] input',
        'div[class*="bot"] input',
        '[contenteditable="true"]'
      ];

      const combinedSelector = chatInputSelectors.join(', ');

      let activeFrame = null;
      let inputElement = null;

      // Poll up to 8 seconds for chatbot input or option buttons to appear
      const startTime = Date.now();
      while (Date.now() - startTime < 8000) {
        if (targetPage.isClosed()) return { handled: false, qaList };

        // 1. Search in main frame
        inputElement = await targetPage.$(combinedSelector).catch(() => null);
        if (inputElement && (await inputElement.isVisible().catch(() => false))) {
          activeFrame = targetPage;
          break;
        }

        // 2. Search in child frames
        const frames = targetPage.frames();
        for (const frame of frames) {
          inputElement = await frame.$(combinedSelector).catch(() => null);
          if (inputElement && (await inputElement.isVisible().catch(() => false))) {
            activeFrame = frame;
            break;
          }
        }
        if (activeFrame) break;

        // 3. Search for quick-reply option chips
        const optionBtn = await targetPage.$('button[class*="chip" i], span[class*="chip" i], button[class*="option" i], div[class*="option" i]').catch(() => null);
        if (optionBtn && (await optionBtn.isVisible().catch(() => false))) {
          activeFrame = targetPage;
          break;
        }

        await targetPage.waitForTimeout(500);
      }

      if (!activeFrame) {
        this.log(`[NAUKRI CHATBOT] No recruiter chatbot drawer detected.`);
        return { handled: false, qaList };
      }

      this.log(`[NAUKRI CHATBOT] Recruiter chatbot drawer detected! Answering questions dynamically...`, 'info');

      let maxChatQuestions = 8;
      while (maxChatQuestions > 0) {
        if (targetPage.isClosed()) break;

        // Scoped chat container for text extraction to avoid page-wide text
        const chatContainer = await activeFrame.$('div[class*="drawer" i], div[class*="chat" i], div[class*="bot" i], div[class*="apply-message" i], div[class*="popup" i], div[class*="modal" i]').catch(() => null);

        let questionText = '';
        if (chatContainer) {
          questionText = await chatContainer.$$eval('div[class*="text" i], div[class*="msg" i], div[class*="bubble" i], p, span', bubbles => {
            const valid = bubbles
              .map(b => b.innerText ? b.innerText.trim() : '')
              .filter(t => t.length > 5 && !t.toLowerCase().includes('thank you for showing interest') && !t.toLowerCase().includes('kindly answer all'));
            return valid.length > 0 ? valid[valid.length - 1] : '';
          }).catch(() => '');
        }

        if (!questionText) {
          questionText = await activeFrame.$$eval('p, div[class*="msg" i]', bubbles => {
            const valid = bubbles
              .map(b => b.innerText ? b.innerText.trim() : '')
              .filter(t => t.length > 5 && !t.toLowerCase().includes('thank you for showing interest') && !t.toLowerCase().includes('kindly answer all'));
            return valid.length > 0 ? valid[valid.length - 1] : 'How many years of experience do you have?';
          }).catch(() => 'How many years of experience do you have?');
        }

        const aiAnswer = await aiService.answerQuestion(questionText, { title: job.title, company: job.company }, this.userProfile);

        // 1. Try clicking option chips/buttons if available
        const optionButtons = await activeFrame.$$('button, span[class*="chip" i], div[class*="option" i], li[class*="choice" i]').catch(() => []);
        let clickedChoice = false;

        for (const btn of optionButtons) {
          try {
            const text = (await btn.innerText().catch(() => '')).trim();
            if (!text) continue;
            const textLower = text.toLowerCase();
            const aiAnswerLower = aiAnswer.toLowerCase();
            const numMatch = aiAnswerLower.match(/\d+/);
            const num = numMatch ? numMatch[0] : null;

            if (textLower === aiAnswerLower || textLower.includes(aiAnswerLower) || (num && (textLower === num || textLower.includes(`${num} yr`) || textLower.includes(`${num} year`)))) {
              await btn.click({ force: true }).catch(() => {});
              this.log(`[NAUKRI CHATBOT AI] Clicked option button: "${text}"`, 'success');
              clickedChoice = true;
              qaList.push({ question: questionText, answer: text, timestamp: new Date().toLocaleTimeString() });
              break;
            }
          } catch {
            // continue
          }
        }

        // 2. Type into text input if no option button clicked
        if (!clickedChoice) {
          const currentInput = await activeFrame.$(combinedSelector).catch(() => null);

          if (currentInput) {
            await currentInput.click({ force: true }).catch(() => {});
            await currentInput.focus().catch(() => {});

            // Set value natively and trigger synthetic input/change events
            await activeFrame.evaluate((el, text) => {
              const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
                || Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
              if (nativeSetter) {
                nativeSetter.call(el, text);
              } else {
                el.value = text;
              }
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
            }, currentInput, aiAnswer).catch(() => {});

            // Playwright type simulation
            await currentInput.fill(aiAnswer).catch(() => {});
            await targetPage.keyboard.type(aiAnswer, { delay: 40 }).catch(() => {});
            await targetPage.waitForTimeout(200);

            // Press Enter
            await currentInput.press('Enter').catch(() => {});
            await targetPage.keyboard.press('Enter').catch(() => {});

            // Send icon click fallback
            const sendBtn = await activeFrame.$('button[class*="send" i], i[class*="send" i], svg[class*="send" i], span[class*="send" i], div[class*="send" i], button:has-text("Send")').catch(() => null);
            if (sendBtn) await sendBtn.click().catch(() => {});

            this.log(`[NAUKRI CHATBOT AI] Answered question ("${questionText.substring(0, 45)}..."): "${aiAnswer}"`, 'success');
            qaList.push({ question: questionText, answer: aiAnswer, timestamp: new Date().toLocaleTimeString() });
          }
        }

        // 3. Click bottom Save/Submit button inside chatbot drawer if visible (as seen in Image 5)
        const drawerSaveBtn = await activeFrame.$('button:has-text("Save"), button:has-text("Submit"), button.save-btn, button[class*="save" i], button[class*="submit" i]').catch(() => null)
          || await targetPage.$('button:has-text("Save"), button:has-text("Submit"), button.save-btn, button[class*="save" i], button[class*="submit" i]').catch(() => null);

        if (drawerSaveBtn && (await drawerSaveBtn.isVisible().catch(() => false))) {
          await drawerSaveBtn.click({ force: true }).catch(() => {});
          this.log(`[NAUKRI CHATBOT] Clicked chatbot drawer Save/Submit button!`, 'success');
          await targetPage.waitForTimeout(2500);
        }

        await targetPage.waitForTimeout(2000);

        // Check if chat input remains for follow-up questions
        const isStillOpen = await activeFrame.$(combinedSelector).catch(() => null);
        if (!isStillOpen) {
          this.log(`[NAUKRI CHATBOT] Chat application flow completed successfully!`, 'success');
          break;
        }

        maxChatQuestions--;
      }

      return { handled: true, qaList };
    } catch (err) {
      this.log(`[NAUKRI CHATBOT WARNING] ${err.message}`, 'warning');
      return { handled: false, qaList };
    }
  }
}
