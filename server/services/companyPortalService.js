import { aiService } from './aiService.js';
import fs from 'fs';

export class CompanyPortalService {
  /**
   * Automates form filling on external company job application portals.
   * Excludes chat drawer inputs to avoid uploading resumes inside chatbot messages.
   */
  static async handleCompanyPortal(page, userProfile = {}, onLog = console.log) {
    // If current page is inside Naukri chatbot drawer, skip portal file upload
    const isChatbotDrawerOpen = await page.$('div[class*="chat"], div[class*="bot-drawer"], input[placeholder*="Type message"]').catch(() => null);
    if (isChatbotDrawerOpen) {
      onLog(`[PORTAL ENGINE] Chatbot drawer detected; delegating to Naukri Chatbot AI solver.`);
      return true;
    }

    onLog(`[PORTAL ENGINE] Scanning company application portal for form inputs...`);

    try {
      await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1500);

      const portfolioUrl = userProfile.portfolioUrl || 'https://abdulbahaddev.vercel.app/';
      const resumePath = userProfile.resumePath || 'D:\\jobautomatic\\Abdulbahad_resume.pdf';

      // 1. Resume File Upload (strictly exclude chat/messaging inputs)
      const fileInputs = await page.$$('input[type="file"], input[accept*="pdf"], input[name*="resume"], #resume-upload');
      for (const fileInput of fileInputs) {
        try {
          const containerClass = await fileInput.evaluate(el => el.closest('div[class*="chat"], div[class*="bot"], form[class*="chat"]')?.className || '').catch(() => '');
          if (containerClass) continue; // Skip file inputs inside chat windows!

          if (fs.existsSync(resumePath)) {
            await fileInput.setInputFiles(resumePath).catch(() => {});
            onLog(`[PORTAL ENGINE] Uploaded resume to portal: ${resumePath}`, 'success');
            await page.waitForTimeout(1000);
            break;
          }
        } catch {
          // Continue loop
        }
      }

      // 2. Fill Name, Email, Phone, Portfolio
      const nameInput = await page.$('input[name*="name"]:not([class*="chat"]), input[placeholder*="Name"]:not([class*="chat"]), #first_name, #name');
      if (nameInput) {
        await nameInput.fill(userProfile.fullName || 'Abdul Bahad').catch(() => {});
      }

      const emailInput = await page.$('input[type="email"]:not([class*="chat"]), input[name*="email"]:not([class*="chat"]), #email');
      if (emailInput) {
        await emailInput.fill(userProfile.email || 'abdulbahad@nooryak.com').catch(() => {});
      }

      const phoneInput = await page.$('input[type="tel"]:not([class*="chat"]), input[name*="phone"]:not([class*="chat"]), #phone, #mobile');
      if (phoneInput) {
        await phoneInput.fill(userProfile.phone || '+91 9876543210').catch(() => {});
      }

      const portfolioInput = await page.$('input[name*="portfolio"], input[name*="website"], input[placeholder*="Portfolio"], input[placeholder*="Website"]');
      if (portfolioInput) {
        await portfolioInput.fill(portfolioUrl).catch(() => {});
        onLog(`[PORTAL ENGINE] Filled portfolio URL: ${portfolioUrl}`);
      }

      const linkedinInput = await page.$('input[name*="linkedin"], input[placeholder*="LinkedIn"]');
      if (linkedinInput) {
        await linkedinInput.fill(userProfile.linkedinUrl || 'https://www.linkedin.com/in/abdulbahad').catch(() => {});
      }

      // 3. Fill Questionnaire Textareas & Inputs using AI
      const textareas = await page.$$('textarea:not([class*="chat"]), input[type="text"]:not([name*="name"]):not([class*="chat"]):not([placeholder*="Type message"])');
      for (const area of textareas) {
        try {
          const isVisible = await area.isVisible().catch(() => false);
          if (!isVisible) continue;

          const placeholder = await area.getAttribute('placeholder').catch(() => '');
          const nameAttr = await area.getAttribute('name').catch(() => '');
          const labelText = placeholder || nameAttr || 'Why should we hire you?';

          const val = await area.inputValue().catch(() => '');
          if (!val) {
            const aiAnswer = await aiService.answerQuestion(labelText, {}, userProfile);
            await area.fill(aiAnswer).catch(() => {});
            onLog(`[PORTAL AI] Auto-filled question ("${labelText.substring(0, 30)}..."): "${aiAnswer.substring(0, 40)}..."`);
          }
        } catch {
          // Continue loop
        }
      }

      // 4. Submit Application Button Click
      const submitBtn = await page.$(
        'button[type="submit"]:not([class*="chat"]), input[type="submit"]:not([class*="chat"]), button:has-text("Submit"), button:has-text("Submit Application"), button:has-text("Apply Now"), button:has-text("Send Application")'
      );

      if (submitBtn && (await submitBtn.isVisible().catch(() => false))) {
        await submitBtn.click().catch(() => {});
        await page.waitForTimeout(3000);
        onLog(`[PORTAL ENGINE] Submitted company portal application!`, 'success');
        return true;
      }

      onLog(`[PORTAL ENGINE] Portal form inputs filled, but submit button was not present or requires login.`, 'warning');
      return false;
    } catch (err) {
      onLog(`[PORTAL ENGINE WARNING] Company portal form interaction: ${err.message}`, 'warning');
      return false;
    }
  }
}
