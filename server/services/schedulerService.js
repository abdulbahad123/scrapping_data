import { getSettings } from '../db/database.js';

export class SchedulerService {
  constructor(startJobEngineCallback, isRunningCheckCallback, emitLogCallback) {
    this.startJobEngine = startJobEngineCallback;
    this.isRunningCheck = isRunningCheckCallback;
    this.emitLog = emitLogCallback;
    this.timer = null;
    this.lastRunKey = null;
  }

  start() {
    if (this.timer) clearInterval(this.timer);
    
    // Check schedule every 30 seconds
    this.timer = setInterval(() => this.checkSchedule(), 30000);
    console.log('[SCHEDULER] Automatic background scheduler active.');
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async checkSchedule() {
    try {
      const settings = await getSettings();
      const enabled = settings.scheduleEnabled === true || settings.scheduleEnabled === 'true';
      if (!enabled) return;

      const scheduleTime = settings.scheduleTime || '10:00'; // e.g. "10:00"
      const scheduleDays = Array.isArray(settings.scheduleDays) ? settings.scheduleDays : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

      const now = new Date();
      const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const currentDay = daysOfWeek[now.getDay()];

      const hours = String(now.getHours()).padStart(2, '0');
      const minutes = String(now.getMinutes()).padStart(2, '0');
      const currentTimeStr = `${hours}:${minutes}`;

      const runKey = `${now.toISOString().split('T')[0]}_${currentTimeStr}_${currentDay}`;

      // Check if current day and time match schedule
      if (scheduleDays.includes(currentDay) && currentTimeStr === scheduleTime) {
        if (this.lastRunKey === runKey) return; // Already triggered for this minute

        if (this.isRunningCheck && this.isRunningCheck()) {
          console.log('[SCHEDULER] Engine is already running. Skipping scheduled trigger.');
          return;
        }

        this.lastRunKey = runKey;
        await this.emitLog(`⏰ [AUTOMATED SCHEDULER] Scheduled trigger time reached (${scheduleTime}, ${currentDay})! Automatically starting auto-apply engine...`, 'info', 'SYSTEM');

        if (this.startJobEngine) {
          await this.startJobEngine();
        }
      }
    } catch (err) {
      console.error('[SCHEDULER ERROR]', err.message);
    }
  }
}
