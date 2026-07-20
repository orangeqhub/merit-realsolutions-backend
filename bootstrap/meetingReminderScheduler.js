'use strict';

const meetingManagementService = require('../services/meetingManagementService');

const INTERVAL_MS = 60 * 1000;

function startMeetingReminderScheduler() {
  if (process.env.DISABLE_MEETING_SCHEDULER === 'true') return;

  setTimeout(async () => {
    try {
      const result = await meetingManagementService.processDueReminders();
      if (result.sent > 0) {
        console.log(`[scheduler] Meeting reminders sent: ${result.sent}`);
      }
    } catch (error) {
      console.warn('[scheduler] Initial meeting reminder run failed:', error.message);
    }
  }, 20000);

  setInterval(async () => {
    try {
      await meetingManagementService.processDueReminders();
    } catch (error) {
      console.warn('[scheduler] Meeting reminder job failed:', error.message);
    }
  }, INTERVAL_MS);

  console.log('[scheduler] Meeting reminder scheduler started.');
}

module.exports = { startMeetingReminderScheduler };
