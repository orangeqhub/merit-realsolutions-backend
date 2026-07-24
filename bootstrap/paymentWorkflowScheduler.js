'use strict';

const bookingService = require('../services/bookingService');
const bookingRepository = require('../repositories/bookingRepository');
const paymentSyncService = require('../services/paymentSyncService');
const propertyRepository = require('../repositories/propertyRepository');
const plotSalesEngine = require('../services/plotSalesEngine');

const EXPIRY_INTERVAL_MS = 60 * 60 * 1000;
const REMINDER_INTERVAL_MS = 6 * 60 * 60 * 1000;

async function runReservationReminders() {
  const bookings = await bookingRepository.findActiveReservedWithBalance();
  for (const booking of bookings) {
    const expiry = booking.reservationExpiresAt || booking.expiresAt;
    const daysLeft = expiry
      ? Math.max(0, Math.ceil((new Date(expiry) - new Date()) / 86400000))
      : null;
    if (daysLeft == null) continue;

    let entity = null;
    if (booking.entityType === 'PROPERTY') {
      const property = await propertyRepository.findById(booking.entityId);
      if (property) {
        entity = { title: property.propertyTitle, id: property.id };
      }
    }

    try {
      await paymentSyncService.maybeSendReservationReminder(booking, entity, daysLeft);
    } catch {
      // Non-blocking reminder delivery.
    }
  }
}

function startPaymentWorkflowScheduler() {
  if (process.env.DISABLE_PAYMENT_SCHEDULER === 'true') return;

  setTimeout(async () => {
    try {
      await bookingService.processExpiry();
      await plotSalesEngine.reservationService.processExpiredReservations();
      await runReservationReminders();
    } catch (error) {
      console.warn('[scheduler] Initial payment workflow run failed:', error.message);
    }
  }, 15000);

  setInterval(async () => {
    try {
      await bookingService.processExpiry();
      await plotSalesEngine.reservationService.processExpiredReservations();
    } catch (error) {
      console.warn('[scheduler] Reservation expiry job failed:', error.message);
    }
  }, EXPIRY_INTERVAL_MS);

  setInterval(async () => {
    try {
      await runReservationReminders();
      const financeModuleService = require('../services/financeModuleService');
      await financeModuleService.runReminders();
    } catch (error) {
      console.warn('[scheduler] Reservation/finance reminder job failed:', error.message);
    }
  }, REMINDER_INTERVAL_MS);

  console.log('[scheduler] Payment workflow scheduler started.');
}

module.exports = { startPaymentWorkflowScheduler, runReservationReminders };
