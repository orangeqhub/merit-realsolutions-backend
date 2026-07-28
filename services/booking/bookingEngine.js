'use strict';

/**
 * Booking Engine — owns commercial Booking lifecycle.
 *
 * Converts Reservations → Bookings, manages transitions, transfer, cancel/reopen,
 * initializes payment projection (not ledger), and syncs Plot via facade only.
 */

const { Op } = require('sequelize');
const {
  sequelize,
  Booking,
  BookingParty,
  BookingTimeline,
  BookingStatusHistory,
  BookingPaymentProjection,
  PlotReservation,
} = require('../../models');
const plotLifecycleService = require('../plotSalesEngine/plotLifecycleService');
const timelineService = require('../plotSalesEngine/timelineService');
const reservationEngine = require('./reservationEngine');
const { PLOT_STATUS, TIMELINE_EVENTS } = require('../plotSalesEngine/constants');
const {
  BOOKING_ENGINE_TIMELINE_EVENTS,
  DEFAULT_PARTY_ROLE,
} = require('../../constants/bookingModule');
const { BookingError } = require('./bookingErrors');
const {
  assertTransition,
  resolveCurrentEngineStatus,
  mapEngineToLegacyStatus,
  canTransition,
  getAllowedTransitions,
  normalizeEngineStatus,
} = require('./bookingTransitions');
const {
  roundMoney,
  normalizeSource,
  resolveAgreementValue,
  buildProjectionAmounts,
  initialConvertStatus,
} = require('./bookingPolicies');
const {
  assertConvertPayload,
  loadBookingOrThrow,
  assertReservationConvertible,
  assertPlotReservedForReservation,
  assertCustomerOptional,
  assertTransferPayload,
} = require('./bookingValidators');
const {
  loadReservationOrThrow,
} = require('./reservationValidators');

const CALLER = 'booking.bookingEngine';

function trimReason(reason) {
  if (reason == null) return null;
  const text = String(reason).trim();
  return text || null;
}

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

async function generateBookingNumber(transaction) {
  const year = new Date().getFullYear();
  const prefix = `BKG-${year}`;
  const last = await Booking.findOne({
    where: { bookingNumber: { [Op.like]: `${prefix}%` } },
    order: [['id', 'DESC']],
    transaction,
  });
  let next = 1;
  if (last?.bookingNumber) {
    const parsed = parseInt(String(last.bookingNumber).slice(-6), 10);
    if (!Number.isNaN(parsed)) next = parsed + 1;
  }
  return `${prefix}${String(next).padStart(6, '0')}`;
}

async function writeBookingAudit({
  booking,
  from,
  to,
  eventType,
  title,
  description,
  reason,
  actorUserId,
  transitionType,
  override = false,
  reservationId = null,
  metadata = {},
  transaction,
  recordPlotTimeline = false,
  plot = null,
}) {
  const plain = toPlain(booking);

  await BookingTimeline.create({
    bookingId: plain.id,
    reservationId: reservationId || plain.reservationId || null,
    eventType,
    title,
    description: description || reason || title,
    actorUserId: actorUserId || null,
    createdBy: actorUserId || null,
    visibleToCustomer: false,
    metadata: {
      fromStatus: from,
      toStatus: to,
      source: CALLER,
      ...metadata,
    },
  }, { transaction });

  if (from !== to) {
    await BookingStatusHistory.create({
      bookingId: plain.id,
      reservationId: reservationId || plain.reservationId || null,
      fromStatus: from,
      toStatus: to,
      fromLegacyStatus: from ? mapEngineToLegacyStatus(from) : null,
      toLegacyStatus: mapEngineToLegacyStatus(to),
      transitionType: override ? 'ADMIN_OVERRIDE' : (transitionType || 'BOOKING'),
      reason: reason || null,
      actorUserId: actorUserId || null,
      createdBy: actorUserId || null,
      metadata: { source: CALLER, ...metadata },
    }, { transaction });
  }

  if (recordPlotTimeline && plot) {
    await timelineService.record({
      plotId: plot.id,
      plotRef: plot.plotRef,
      eventType: TIMELINE_EVENTS.STATUS_CHANGED,
      title,
      description: description || reason || title,
      reservationId: reservationId || plain.reservationId || null,
      bookingId: plain.id,
      actorUserId: actorUserId || null,
      metadata: {
        bookingNumber: plain.bookingNumber,
        engineEvent: eventType,
        fromStatus: from,
        toStatus: to,
        source: CALLER,
      },
      transaction,
    });
  }
}

async function initializePaymentProjection({
  booking,
  agreedSaleValue,
  advancePaid = 0,
  actorUserId = null,
  transaction,
}) {
  const amounts = buildProjectionAmounts({
    agreedSaleValue,
    advancePaid,
  });

  const existing = await BookingPaymentProjection.findOne({
    where: { bookingId: booking.id },
    transaction,
  });
  if (existing) {
    await existing.update({
      ...amounts,
      lastPaymentAt: advancePaid > 0 ? new Date() : existing.lastPaymentAt,
      lastProjectedAt: new Date(),
      updatedBy: actorUserId,
    }, { transaction });
    return existing.reload({ transaction });
  }

  return BookingPaymentProjection.create({
    bookingId: booking.id,
    ...amounts,
    lastPaymentAt: advancePaid > 0 ? new Date() : null,
    lastProjectedAt: new Date(),
    createdBy: actorUserId,
    updatedBy: actorUserId,
    metadata: { source: CALLER },
  }, { transaction });
}

async function ensurePrimaryParty({
  booking,
  reservation,
  actorUserId,
  transaction,
}) {
  const existing = await BookingParty.findOne({
    where: {
      bookingId: booking.id,
      role: DEFAULT_PARTY_ROLE,
      endedAt: null,
    },
    transaction,
  });
  if (existing) return existing;

  return BookingParty.create({
    bookingId: booking.id,
    role: DEFAULT_PARTY_ROLE,
    userId: reservation.customerUserId || booking.customerUserId || null,
    displayName: reservation.customerName || booking.customerName,
    mobile: reservation.mobile || booking.mobile,
    email: reservation.email || booking.email || null,
    isPrimary: true,
    startedAt: new Date(),
    createdBy: actorUserId,
    updatedBy: actorUserId,
    metadata: { source: CALLER },
  }, { transaction });
}

class BookingEngine {
  get transitions() {
    return require('./bookingTransitions').BOOKING_TRANSITIONS;
  }

  canTransition(fromStatus, toStatus, options) {
    return canTransition(fromStatus, toStatus, options);
  }

  getAllowedTransitions(fromStatus) {
    return getAllowedTransitions(fromStatus);
  }

  resolveStatus(booking) {
    return resolveCurrentEngineStatus(booking);
  }

  /**
   * Convert Reservation → Booking (atomic).
   * Does not process payments / registration / notifications.
   */
  async convertReservationToBooking(reservationIdOrNumber, payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = assertConvertPayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const reservation = await loadReservationOrThrow(
        reservationIdOrNumber,
        transaction
      );
      assertReservationConvertible(reservation);
      const plot = await assertPlotReservedForReservation(reservation, transaction);
      await assertCustomerOptional(reservation.customerUserId);

      const agreedSaleValue = resolveAgreementValue({
        agreementValue: data.agreementValue,
        plot,
      });
      const advancePaid = roundMoney(data.advancePaid || 0);
      const engineStatus = initialConvertStatus({
        draft: data.draft,
        advancePaid,
        agreedSaleValue,
      });
      const legacyStatus = mapEngineToLegacyStatus(engineStatus);
      const bookingNumber = await generateBookingNumber(transaction);
      const bookingReference = `REF-${bookingNumber.replace('BKG-', '')}`;
      const source = normalizeSource(data.source || reservation.source);

      const booking = await Booking.create({
        bookingNumber,
        bookingReference,
        entityType: 'PLOT',
        entityId: plot.id,
        customerName: reservation.customerName,
        mobile: reservation.mobile,
        email: reservation.email || null,
        customerUserId: reservation.customerUserId,
        assigneeUserId: reservation.assigneeUserId,
        amount: advancePaid,
        gstAmount: 0,
        otherCharges: 0,
        discountAmount: 0,
        lateFeeAmount: 0,
        registrationCharges: 0,
        stampDuty: 0,
        totalAmount: agreedSaleValue,
        propertyPrice: agreedSaleValue,
        totalPaid: advancePaid,
        remainingBalance: roundMoney(Math.max(0, agreedSaleValue - advancePaid)),
        status: legacyStatus,
        bookingStatus: engineStatus,
        reservationId: reservation.id,
        plotId: plot.id,
        plotRef: plot.plotRef,
        plotNumber: plot.plotNumber,
        layoutRef: plot.layoutRef,
        layoutName: plot.layoutName,
        ventureRef: plot.ventureRef,
        ventureName: plot.ventureName,
        source,
        bookedAt: new Date(),
        version: 1,
        isDeleted: false,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        comments: data.comments,
        metadata: {
          ...data.metadata,
          source: CALLER,
          convertedFromReservation: reservation.reservationNumber,
        },
        attributes: {},
      }, { transaction });

      await ensurePrimaryParty({
        booking,
        reservation,
        actorUserId,
        transaction,
      });

      const projection = await initializePaymentProjection({
        booking,
        agreedSaleValue,
        advancePaid,
        actorUserId,
        transaction,
      });

      // Reservation-side convert (no Plot Booked — we set Booked below)
      await reservationEngine.markConverted(reservation.id, {
        actorUserId,
        reason: 'Converted to booking',
        bookingId: booking.id,
        transaction,
      });

      await plotLifecycleService.updatePlotStatus({
        plotId: plot.id,
        toStatus: PLOT_STATUS.BOOKED,
        transaction,
        reservationId: reservation.id,
        bookingId: booking.id,
        actorUserId,
        reason: 'Converted to booking',
        activeReservationId: null,
        activeBookingId: booking.id,
        metadata: {
          source: CALLER,
          bookingNumber,
        },
      });

      await writeBookingAudit({
        booking,
        from: null,
        to: engineStatus,
        eventType: BOOKING_ENGINE_TIMELINE_EVENTS.CONVERTED_FROM_RESERVATION,
        title: 'Booking created from reservation',
        description: `Converted reservation ${reservation.reservationNumber} to booking ${bookingNumber}`,
        reason: 'Converted to booking',
        actorUserId,
        transitionType: 'CONVERT',
        reservationId: reservation.id,
        transaction,
        recordPlotTimeline: true,
        plot,
        metadata: {
          reservationNumber: reservation.reservationNumber,
          agreedSaleValue,
          advancePaid,
        },
      });

      await writeBookingAudit({
        booking,
        from: engineStatus,
        to: engineStatus,
        eventType: BOOKING_ENGINE_TIMELINE_EVENTS.PAYMENT_PROJECTION_INITIALIZED,
        title: 'Payment projection initialized',
        description: `Projection expected=${projection.expectedTotal} paid=${projection.totalPaidProjected}`,
        reason: 'Projection init',
        actorUserId,
        transitionType: 'PAYMENT_PROJECTION',
        reservationId: reservation.id,
        transaction,
      });

      await timelineService.record({
        plotId: plot.id,
        plotRef: plot.plotRef,
        eventType: TIMELINE_EVENTS.BOOKING_CREATED,
        title: 'Plot Booked',
        description: `Booking ${bookingNumber} created for plot ${plot.plotNumber}.`,
        reservationId: reservation.id,
        bookingId: booking.id,
        actorUserId,
        metadata: {
          agreementValue: agreedSaleValue,
          advancePaid,
          source: CALLER,
        },
        transaction,
      });

      await booking.reload({ transaction });
      return {
        booking,
        projection,
        reservation: await PlotReservation.findByPk(reservation.id, { transaction }),
        plot: await plotLifecycleService.findPlotById(plot.id, transaction),
      };
    });
  }

  /**
   * Direct draft/confirmed booking create (admin), without reservation.
   * Still syncs Plot → Booked when plot is available/reserved.
   */
  async createBooking(payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const errors = [];
    if (!payload.plotId && !payload.plotRef) {
      errors.push({ field: 'plotRef', message: 'plotId or plotRef is required' });
    }
    if (!String(payload.customerName || '').trim()) {
      errors.push({ field: 'customerName', message: 'customerName is required' });
    }
    if (!String(payload.mobile || '').trim()) {
      errors.push({ field: 'mobile', message: 'mobile is required' });
    }
    if (errors.length) {
      const { validationFailed } = require('./bookingErrors');
      throw validationFailed(errors);
    }

    return runInTransaction(externalTx, async (transaction) => {
      const plot = payload.plotId
        ? await plotLifecycleService.findPlotById(payload.plotId, transaction)
        : await plotLifecycleService.findPlotByRef(payload.plotRef, transaction);

      if (plot.isDeleted) {
        const { reservationNotConvertible } = require('./bookingErrors');
        throw reservationNotConvertible('plot soft-deleted', { plotRef: plot.plotRef });
      }

      const agreedSaleValue = resolveAgreementValue({
        agreementValue: payload.agreementValue,
        propertyPrice: payload.propertyPrice,
        plot,
      });
      const advancePaid = roundMoney(payload.advancePaid || 0);
      const engineStatus = payload.draft ? 'DRAFT' : initialConvertStatus({
        advancePaid,
        agreedSaleValue,
      });
      const legacyStatus = mapEngineToLegacyStatus(engineStatus);
      const bookingNumber = await generateBookingNumber(transaction);
      const bookingReference = `REF-${bookingNumber.replace('BKG-', '')}`;

      const booking = await Booking.create({
        bookingNumber,
        bookingReference,
        entityType: 'PLOT',
        entityId: plot.id,
        customerName: String(payload.customerName).trim(),
        mobile: String(payload.mobile).trim(),
        email: payload.email || null,
        customerUserId: payload.customerUserId || null,
        assigneeUserId: payload.assigneeUserId || null,
        amount: advancePaid,
        gstAmount: 0,
        otherCharges: 0,
        discountAmount: 0,
        lateFeeAmount: 0,
        registrationCharges: 0,
        stampDuty: 0,
        totalAmount: agreedSaleValue,
        propertyPrice: agreedSaleValue,
        totalPaid: advancePaid,
        remainingBalance: roundMoney(Math.max(0, agreedSaleValue - advancePaid)),
        status: legacyStatus,
        bookingStatus: engineStatus,
        plotId: plot.id,
        plotRef: plot.plotRef,
        plotNumber: plot.plotNumber,
        layoutRef: plot.layoutRef,
        layoutName: plot.layoutName,
        ventureRef: plot.ventureRef,
        ventureName: plot.ventureName,
        source: normalizeSource(payload.source),
        bookedAt: new Date(),
        version: 1,
        isDeleted: false,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: { source: CALLER, ...(payload.metadata || {}) },
        attributes: {},
      }, { transaction });

      await BookingParty.create({
        bookingId: booking.id,
        role: DEFAULT_PARTY_ROLE,
        userId: payload.customerUserId || null,
        displayName: booking.customerName,
        mobile: booking.mobile,
        email: booking.email,
        isPrimary: true,
        startedAt: new Date(),
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: { source: CALLER },
      }, { transaction });

      const projection = await initializePaymentProjection({
        booking,
        agreedSaleValue,
        advancePaid,
        actorUserId,
        transaction,
      });

      if (engineStatus !== 'DRAFT') {
        await plotLifecycleService.updatePlotStatus({
          plotId: plot.id,
          toStatus: PLOT_STATUS.BOOKED,
          transaction,
          bookingId: booking.id,
          actorUserId,
          reason: 'Booking created',
          activeBookingId: booking.id,
          activeReservationId: null,
          metadata: { source: CALLER },
        });
      }

      await writeBookingAudit({
        booking,
        from: null,
        to: engineStatus,
        eventType: BOOKING_ENGINE_TIMELINE_EVENTS.BOOKING_CREATED,
        title: 'Booking created',
        description: `Booking ${bookingNumber} created`,
        reason: 'Booking created',
        actorUserId,
        transitionType: 'BOOKING',
        transaction,
        recordPlotTimeline: engineStatus !== 'DRAFT',
        plot,
      });

      await booking.reload({ transaction });
      return { booking, projection, plot };
    });
  }

  async transition(idOrNumber, toStatus, {
    actorUserId = null,
    reason = null,
    forceOverride = false,
    transaction: externalTx = null,
    syncPlot = true,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const booking = await loadBookingOrThrow(idOrNumber, transaction);
      return this.#transition(booking, toStatus, {
        actorUserId,
        reason,
        forceOverride,
        transaction,
        syncPlot,
      });
    });
  }

  async cancelBooking(idOrNumber, {
    actorUserId = null,
    reason = 'Booking cancelled',
    forceOverride = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const booking = await loadBookingOrThrow(idOrNumber, transaction);
      return this.#transition(booking, 'CANCELLED', {
        actorUserId,
        reason,
        forceOverride,
        transaction,
        syncPlot: true,
        extraUpdates: { cancelledAt: new Date() },
        eventType: BOOKING_ENGINE_TIMELINE_EVENTS.BOOKING_CANCELLED,
        title: 'Booking cancelled',
        transitionType: 'CANCEL',
      });
    });
  }

  async voidBooking(idOrNumber, {
    actorUserId = null,
    reason = 'Booking voided',
    forceOverride = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const booking = await loadBookingOrThrow(idOrNumber, transaction);
      return this.#transition(booking, 'VOID', {
        actorUserId,
        reason,
        forceOverride,
        transaction,
        syncPlot: true,
        extraUpdates: { cancelledAt: new Date() },
        eventType: BOOKING_ENGINE_TIMELINE_EVENTS.BOOKING_VOIDED,
        title: 'Booking voided',
        transitionType: 'CANCEL',
      });
    });
  }

  async reopenBooking(idOrNumber, {
    actorUserId = null,
    reason = 'Booking reopened',
    forceOverride = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const booking = await loadBookingOrThrow(idOrNumber, transaction);
      return this.#transition(booking, 'REOPENED', {
        actorUserId,
        reason,
        forceOverride,
        transaction,
        syncPlot: false,
        eventType: BOOKING_ENGINE_TIMELINE_EVENTS.BOOKING_REOPENED,
        title: 'Booking reopened',
        transitionType: 'REOPEN',
      });
    });
  }

  /**
   * Transfer commercial ownership — ends prior primary party, adds new one.
   * Does not mutate payment ledger or registration.
   */
  async transferBooking(idOrNumber, payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    const data = assertTransferPayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const booking = await loadBookingOrThrow(idOrNumber, transaction);
      await assertCustomerOptional(data.customerUserId);

      const from = resolveCurrentEngineStatus(booking);
      if (['TRANSFERRED', 'VOID', 'COMPLETED'].includes(from) && !forceOverride) {
        const { transferInvalid } = require('./bookingErrors');
        throw transferInvalid(`Cannot transfer booking in status ${from}`, { from });
      }

      // End current primary parties (preserve history)
      await BookingParty.update(
        {
          endedAt: new Date(),
          isPrimary: false,
          updatedBy: actorUserId,
        },
        {
          where: {
            bookingId: booking.id,
            endedAt: null,
            isPrimary: true,
          },
          transaction,
        }
      );

      await BookingParty.create({
        bookingId: booking.id,
        role: DEFAULT_PARTY_ROLE,
        userId: data.customerUserId,
        displayName: data.customerName,
        mobile: data.mobile,
        email: data.email,
        isPrimary: true,
        startedAt: new Date(),
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: {
          source: CALLER,
          transfer: true,
          previousCustomerName: booking.customerName,
        },
      }, { transaction });

      const decided = assertTransition(from, 'TRANSFERRED', {
        forceOverride,
        reason: data.reason,
      });

      await booking.update({
        customerName: data.customerName,
        mobile: data.mobile,
        email: data.email,
        customerUserId: data.customerUserId,
        bookingStatus: decided.to,
        status: mapEngineToLegacyStatus(decided.to),
        transferredAt: new Date(),
        transferredBy: actorUserId,
        updatedBy: actorUserId,
        version: Number(booking.version || 1) + 1,
      }, { transaction });

      let plot = null;
      if (booking.plotId || booking.entityType === 'PLOT') {
        plot = await plotLifecycleService.findPlotById(
          booking.plotId || booking.entityId,
          transaction
        );
      }

      await writeBookingAudit({
        booking,
        from: decided.from,
        to: decided.to,
        eventType: BOOKING_ENGINE_TIMELINE_EVENTS.BOOKING_TRANSFERRED,
        title: 'Booking transferred',
        description: `Transferred to ${data.customerName}`,
        reason: data.reason,
        actorUserId,
        transitionType: 'TRANSFER',
        override: decided.override,
        transaction,
        recordPlotTimeline: Boolean(plot),
        plot,
        metadata: {
          newCustomerName: data.customerName,
          newCustomerUserId: data.customerUserId,
        },
      });

      await booking.reload({ transaction });
      return booking;
    });
  }

  async #transition(booking, toStatus, {
    actorUserId,
    reason,
    forceOverride = false,
    transaction,
    syncPlot = true,
    extraUpdates = {},
    eventType = null,
    title = null,
    transitionType = 'BOOKING',
  }) {
    const from = resolveCurrentEngineStatus(booking);
    const decided = assertTransition(from, toStatus, {
      forceOverride,
      reason,
    });

    if (decided.noop) {
      await booking.reload({ transaction });
      return booking;
    }

    const updates = {
      bookingStatus: decided.to,
      status: mapEngineToLegacyStatus(decided.to),
      updatedBy: actorUserId,
      version: Number(booking.version || 1) + 1,
      ...extraUpdates,
    };
    if (decided.to === 'COMPLETED') updates.completedAt = new Date();

    await booking.update(updates, { transaction });

    let plot = null;
    const plotId = booking.plotId || (booking.entityType === 'PLOT' ? booking.entityId : null);
    if (syncPlot && plotId) {
      plot = await this.#syncPlotForStatus(booking, decided.to, {
        actorUserId,
        reason: trimReason(reason) || title,
        transaction,
      });
    } else if (plotId) {
      plot = await plotLifecycleService.findPlotById(plotId, transaction);
    }

    await writeBookingAudit({
      booking,
      from: decided.from,
      to: decided.to,
      eventType: eventType || BOOKING_ENGINE_TIMELINE_EVENTS.BOOKING_STATUS_CHANGED,
      title: title || `Booking ${decided.to}`,
      description: trimReason(reason) || title,
      reason: trimReason(reason),
      actorUserId,
      transitionType: decided.override ? 'ADMIN_OVERRIDE' : transitionType,
      override: decided.override,
      transaction,
      recordPlotTimeline: Boolean(plot),
      plot,
    });

    await booking.reload({ transaction });
    if (decided.to === 'COMPLETED') {
      try {
        await require('../commissionEngineService').calculate(booking.id, actorUserId, transaction);
      } catch (error) {
        console.error('[CommissionEngine] booking-complete calculation failed', { bookingId: booking.id, error: error.message });
      }
    }
    if (['CANCELLED', 'VOID'].includes(decided.to)) {
      try {
        await require('../commissionEngineService').cancelForBooking(booking.id, `Booking ${decided.to.toLowerCase()}`, actorUserId, transaction);
      } catch (error) {
        console.error('[CommissionEngine] booking cancellation failed', { bookingId: booking.id, error: error.message });
      }
    }
    return booking;
  }

  async #syncPlotForStatus(booking, engineStatus, {
    actorUserId,
    reason,
    transaction,
  }) {
    const plotId = booking.plotId || booking.entityId;
    const plot = await plotLifecycleService.findPlotById(plotId, transaction);

    const map = {
      CONFIRMED: PLOT_STATUS.BOOKED,
      PARTIALLY_PAID: PLOT_STATUS.BOOKED,
      FULLY_PAID: PLOT_STATUS.BOOKED,
      READY_FOR_REGISTRATION: PLOT_STATUS.BOOKED,
      REGISTERED: PLOT_STATUS.REGISTERED,
      COMPLETED: PLOT_STATUS.SOLD,
      CANCELLED: PLOT_STATUS.AVAILABLE,
      VOID: PLOT_STATUS.AVAILABLE,
      TRANSFERRED: null, // ownership change only; plot remains booked unless cancelled
      REOPENED: null,
      DRAFT: null,
    };

    const target = map[engineStatus];
    if (!target) return plot;

    const clearBookingPointer = ['CANCELLED', 'VOID'].includes(engineStatus);

    // Avoid no-op facade calls when already at target
    const currentLegacy = plot.status || '';
    if (currentLegacy === target && !clearBookingPointer) {
      return plot;
    }

    await plotLifecycleService.updatePlotStatus({
      plotId: plot.id,
      toStatus: target,
      transaction,
      bookingId: booking.id,
      reservationId: booking.reservationId || null,
      actorUserId,
      reason: reason || `Booking ${engineStatus}`,
      activeBookingId: clearBookingPointer ? null : booking.id,
      metadata: { source: CALLER, bookingStatus: engineStatus },
    });

    return plotLifecycleService.findPlotById(plot.id, transaction);
  }

  /**
   * Booking Apply API — Payment Module posts money events here.
   * Updates projection + commercial status. Never called for receipt/allocation.
   */
  async applyPaymentPosted({
    bookingId,
    paymentId = null,
    amount,
    currency = 'INR',
    postedAt = null,
    actorUserId = null,
    transaction: externalTx = null,
    metadata = {},
  } = {}) {
    const paidDelta = roundMoney(amount);
    if (!(paidDelta > 0)) {
      const { validationFailed } = require('./bookingErrors');
      throw validationFailed([{ field: 'amount', message: 'amount must be greater than 0' }]);
    }

    return runInTransaction(externalTx, async (transaction) => {
      const booking = await loadBookingOrThrow(bookingId, transaction);
      let projection = await BookingPaymentProjection.findOne({
        where: { bookingId: booking.id },
        transaction,
      });

      const agreed = roundMoney(
        projection?.agreedSaleValue
          ?? projection?.expectedTotal
          ?? booking.propertyPrice
          ?? booking.totalAmount
          ?? 0
      );
      const priorPaid = roundMoney(projection?.totalPaidProjected ?? booking.totalPaid ?? 0);
      const nextPaid = roundMoney(priorPaid + paidDelta);
      const amounts = buildProjectionAmounts({
        agreedSaleValue: agreed,
        advancePaid: nextPaid,
      });

      const appliedIds = Array.isArray(projection?.metadata?.appliedPaymentIds)
        ? [...projection.metadata.appliedPaymentIds]
        : [];
      if (paymentId != null && appliedIds.includes(Number(paymentId))) {
        // Idempotent no-op if this payment already applied
        await booking.reload({ transaction });
        return { booking, projection, noop: true };
      }
      if (paymentId != null) appliedIds.push(Number(paymentId));

      if (projection) {
        await projection.update({
          ...amounts,
          currency: currency || amounts.currency,
          lastPaymentAt: postedAt ? new Date(postedAt) : new Date(),
          lastProjectedAt: new Date(),
          projectionSource: 'PAYMENT_EVENT',
          updatedBy: actorUserId,
          metadata: {
            ...(projection.metadata || {}),
            ...metadata,
            appliedPaymentIds: appliedIds,
            source: CALLER,
          },
        }, { transaction });
        projection = await projection.reload({ transaction });
      } else {
        projection = await BookingPaymentProjection.create({
          bookingId: booking.id,
          ...amounts,
          currency: currency || amounts.currency,
          lastPaymentAt: postedAt ? new Date(postedAt) : new Date(),
          lastProjectedAt: new Date(),
          projectionSource: 'PAYMENT_EVENT',
          createdBy: actorUserId,
          updatedBy: actorUserId,
          metadata: {
            ...metadata,
            appliedPaymentIds: appliedIds,
            source: CALLER,
          },
        }, { transaction });
      }

      // Dual-write legacy booking money fields (Booking owns these columns)
      await booking.update({
        totalPaid: nextPaid,
        remainingBalance: amounts.remainingBalance,
        updatedBy: actorUserId,
      }, { transaction });

      const from = resolveCurrentEngineStatus(booking);
      let target = from;
      if (agreed > 0 && nextPaid >= agreed) target = 'FULLY_PAID';
      else if (nextPaid > 0) target = 'PARTIALLY_PAID';

      // Skip transitions from terminal / registered commercial states
      const skipStatuses = ['CANCELLED', 'VOID', 'TRANSFERRED', 'COMPLETED', 'REGISTERED'];
      if (!skipStatuses.includes(from) && target !== from) {
        // Allow CONFIRMED/DRAFT/REOPENED/PARTIALLY_PAID → paid states
        const allowedJump = canTransition(from, target)
          || (from === 'REOPENED' && ['PARTIALLY_PAID', 'FULLY_PAID', 'CONFIRMED'].includes(target))
          || (from === 'DRAFT' && ['PARTIALLY_PAID', 'FULLY_PAID', 'CONFIRMED'].includes(target));

        if (allowedJump || from === 'REOPENED' || from === 'DRAFT') {
          await this.#transition(booking, target, {
            actorUserId,
            reason: `Payment posted${paymentId ? ` #${paymentId}` : ''}`,
            forceOverride: !canTransition(from, target),
            transaction,
            syncPlot: false,
            eventType: BOOKING_ENGINE_TIMELINE_EVENTS.BOOKING_STATUS_CHANGED,
            title: `Booking ${target}`,
            transitionType: 'PAYMENT_PROJECTION',
          });
        }
      } else {
        await writeBookingAudit({
          booking,
          from,
          to: from,
          eventType: BOOKING_ENGINE_TIMELINE_EVENTS.PAYMENT_PROJECTION_INITIALIZED,
          title: 'Payment applied to projection',
          description: `Posted amount ${paidDelta}; totalPaidProjected=${nextPaid}`,
          reason: 'Payment posted',
          actorUserId,
          transitionType: 'PAYMENT_PROJECTION',
          transaction,
          metadata: { paymentId, amount: paidDelta },
        });
      }

      await booking.reload({ transaction });
      return { booking, projection, noop: false };
    });
  }

  /**
   * Booking Apply API — reverse a previously posted payment amount.
   */
  async applyPaymentReversed({
    bookingId,
    paymentId = null,
    amount,
    reason = 'Payment reversed',
    actorUserId = null,
    transaction: externalTx = null,
    metadata = {},
  } = {}) {
    const reverseDelta = roundMoney(amount);
    if (!(reverseDelta > 0)) {
      const { validationFailed } = require('./bookingErrors');
      throw validationFailed([{ field: 'amount', message: 'amount must be greater than 0' }]);
    }

    return runInTransaction(externalTx, async (transaction) => {
      const booking = await loadBookingOrThrow(bookingId, transaction);
      let projection = await BookingPaymentProjection.findOne({
        where: { bookingId: booking.id },
        transaction,
      });

      const agreed = roundMoney(
        projection?.agreedSaleValue
          ?? projection?.expectedTotal
          ?? booking.propertyPrice
          ?? booking.totalAmount
          ?? 0
      );
      const priorPaid = roundMoney(projection?.totalPaidProjected ?? booking.totalPaid ?? 0);
      const nextPaid = roundMoney(Math.max(0, priorPaid - reverseDelta));
      const amounts = buildProjectionAmounts({
        agreedSaleValue: agreed,
        advancePaid: nextPaid,
      });

      const appliedIds = Array.isArray(projection?.metadata?.appliedPaymentIds)
        ? projection.metadata.appliedPaymentIds.filter((id) => Number(id) !== Number(paymentId))
        : [];
      const reversedIds = Array.isArray(projection?.metadata?.reversedPaymentIds)
        ? [...projection.metadata.reversedPaymentIds]
        : [];
      if (paymentId != null) reversedIds.push(Number(paymentId));

      if (projection) {
        await projection.update({
          ...amounts,
          lastProjectedAt: new Date(),
          projectionSource: 'PAYMENT_EVENT',
          updatedBy: actorUserId,
          metadata: {
            ...(projection.metadata || {}),
            ...metadata,
            appliedPaymentIds: appliedIds,
            reversedPaymentIds: reversedIds,
            source: CALLER,
          },
        }, { transaction });
        projection = await projection.reload({ transaction });
      }

      await booking.update({
        totalPaid: nextPaid,
        remainingBalance: amounts.remainingBalance,
        updatedBy: actorUserId,
      }, { transaction });

      const from = resolveCurrentEngineStatus(booking);
      let target = from;
      if (nextPaid <= 0) target = from === 'FULLY_PAID' || from === 'PARTIALLY_PAID'
        ? 'CONFIRMED'
        : from;
      else if (agreed > 0 && nextPaid >= agreed) target = 'FULLY_PAID';
      else target = 'PARTIALLY_PAID';

      if (['PARTIALLY_PAID', 'FULLY_PAID', 'CONFIRMED'].includes(from) && target !== from) {
        await this.#transition(booking, target, {
          actorUserId,
          reason: reason || `Payment reversed${paymentId ? ` #${paymentId}` : ''}`,
          forceOverride: !canTransition(from, target),
          transaction,
          syncPlot: false,
          eventType: BOOKING_ENGINE_TIMELINE_EVENTS.BOOKING_STATUS_CHANGED,
          title: `Booking ${target}`,
          transitionType: 'PAYMENT_PROJECTION',
        });
      } else {
        await writeBookingAudit({
          booking,
          from,
          to: from,
          eventType: BOOKING_ENGINE_TIMELINE_EVENTS.PAYMENT_PROJECTION_INITIALIZED,
          title: 'Payment reversal applied to projection',
          description: `Reversed amount ${reverseDelta}; totalPaidProjected=${nextPaid}`,
          reason,
          actorUserId,
          transitionType: 'PAYMENT_PROJECTION',
          transaction,
          metadata: { paymentId, amount: reverseDelta },
        });
      }

      await booking.reload({ transaction });
      return { booking, projection };
    });
  }
}

module.exports = new BookingEngine();
module.exports.BookingEngine = BookingEngine;
module.exports.BookingError = BookingError;
module.exports.normalizeEngineStatus = normalizeEngineStatus;
module.exports.mapEngineToLegacyStatus = mapEngineToLegacyStatus;
