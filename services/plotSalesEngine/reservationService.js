'use strict';

const { Op } = require('sequelize');
const { sequelize, PlotReservation } = require('../../models');
const plotLifecycleService = require('./plotLifecycleService');
const timelineService = require('./timelineService');
const notificationService = require('./notificationService');
const userService = require('../userService');
const {
  PLOT_STATUS,
  RESERVATION_STATUS,
  DEFAULT_RESERVATION_DAYS,
  TIMELINE_EVENTS,
} = require('./constants');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + Number(days || DEFAULT_RESERVATION_DAYS));
  return next;
}

class ReservationService {
  async generateReservationNumber(transaction) {
    const year = new Date().getFullYear();
    const prefix = `RSV-${year}`;
    const last = await PlotReservation.findOne({
      where: { reservationNumber: { [Op.like]: `${prefix}%` } },
      order: [['id', 'DESC']],
      transaction,
    });

    let next = 1;
    if (last?.reservationNumber) {
      const parsed = parseInt(String(last.reservationNumber).slice(-6), 10);
      if (!Number.isNaN(parsed)) next = parsed + 1;
    }

    return `${prefix}${String(next).padStart(6, '0')}`;
  }

  mapToClient(record) {
    const plain = record.get ? record.get({ plain: true }) : record;
    return {
      id: plain.id,
      uuid: plain.uuid,
      reservationNumber: plain.reservationNumber,
      plotId: plain.plotId,
      plotRef: plain.plotRef,
      plotNumber: plain.plotNumber,
      layoutRef: plain.layoutRef,
      layoutName: plain.layoutName,
      ventureRef: plain.ventureRef,
      ventureName: plain.ventureName,
      customerName: plain.customerName,
      mobile: plain.mobile,
      email: plain.email,
      tokenAmount: roundMoney(plain.tokenAmount),
      reservationDate: plain.reservationDate,
      expiryDate: plain.expiryDate,
      assigneeUserId: plain.assigneeUserId,
      customerUserId: plain.customerUserId,
      bookingId: plain.bookingId,
      status: plain.status,
      source: plain.source,
      approvedAt: plain.approvedAt,
      metadata: plain.metadata || {},
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  async createReservation(payload = {}, actorUser = null) {
    const {
      plotRef,
      plotId,
      customerName,
      mobile,
      email,
      tokenAmount = 0,
      reservationDate,
      expiryDate,
      assigneeUserId = null,
      customerUserId = null,
      source = 'WEBSITE',
      autoApprove = false,
      metadata = {},
    } = payload;

    if (!customerName?.trim()) {
      const error = new Error('Customer name is required');
      error.status = 400;
      throw error;
    }

    const normalizedMobile = userService.normalizeMobile(mobile);
    if (!normalizedMobile) {
      const error = new Error('Valid mobile number is required');
      error.status = 400;
      throw error;
    }

    const transaction = await sequelize.transaction();

    try {
      const plot = plotId
        ? await plotLifecycleService.findPlotById(plotId, transaction)
        : await plotLifecycleService.findPlotByRef(plotRef, transaction);

      plotLifecycleService.assertAvailable(plot);

      const activeReservation = await PlotReservation.findOne({
        where: {
          plotId: plot.id,
          status: {
            [Op.in]: [
              RESERVATION_STATUS.PENDING_APPROVAL,
              RESERVATION_STATUS.ACTIVE,
              RESERVATION_STATUS.APPROVED,
            ],
          },
        },
        transaction,
      });

      if (activeReservation) {
        const error = new Error('Plot already has an active reservation');
        error.status = 409;
        error.code = 'ACTIVE_RESERVATION_EXISTS';
        throw error;
      }

      const reservationNumber = await this.generateReservationNumber(transaction);
      const startDate = reservationDate || new Date().toISOString().split('T')[0];
      const expiresAt = expiryDate ? new Date(expiryDate) : addDays(new Date(), DEFAULT_RESERVATION_DAYS);

      const reservation = await PlotReservation.create(
        {
          reservationNumber,
          plotId: plot.id,
          plotRef: plot.plotRef,
          plotNumber: plot.plotNumber,
          layoutRef: plot.layoutRef,
          layoutName: plot.layoutName,
          ventureRef: plot.ventureRef,
          ventureName: plot.ventureName,
          customerName: customerName.trim(),
          mobile: normalizedMobile,
          email: email?.trim() || null,
          tokenAmount: roundMoney(tokenAmount),
          reservationDate: startDate,
          expiryDate: expiresAt,
          assigneeUserId,
          customerUserId: customerUserId || actorUser?.id || null,
          status: autoApprove ? RESERVATION_STATUS.APPROVED : RESERVATION_STATUS.PENDING_APPROVAL,
          source,
          createdBy: actorUser?.id || null,
          approvedBy: autoApprove ? actorUser?.id || null : null,
          approvedAt: autoApprove ? new Date() : null,
          metadata,
        },
        { transaction }
      );

      await plotLifecycleService.updatePlotStatus({
        plotId: plot.id,
        toStatus: PLOT_STATUS.RESERVED,
        transaction,
        reservationId: reservation.id,
        actorUserId: actorUser?.id || null,
        reason: 'Reservation created',
        activeReservationId: reservation.id,
      });

      await timelineService.record({
        plotId: plot.id,
        plotRef: plot.plotRef,
        eventType: TIMELINE_EVENTS.RESERVATION_CREATED,
        title: 'Plot Reserved',
        description: `${customerName} reserved plot ${plot.plotNumber}.`,
        reservationId: reservation.id,
        actorUserId: actorUser?.id || null,
        metadata: { reservationNumber: reservation.reservationNumber, tokenAmount: reservation.tokenAmount },
        transaction,
      });

      await transaction.commit();

      const full = await PlotReservation.findByPk(reservation.id);
      const updatedPlot = await plotLifecycleService.findPlotById(plot.id);

      try {
        await notificationService.reservationCreated({
          reservation: full,
          plot: updatedPlot,
          actorUserId: actorUser?.id || null,
        });
      } catch {
        // Non-blocking
      }

      return this.mapToClient(full);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async approveReservation(reservationId, actorUser) {
    const reservation = await PlotReservation.findByPk(reservationId);
    if (!reservation) {
      const error = new Error('Reservation not found');
      error.status = 404;
      throw error;
    }

    if (![RESERVATION_STATUS.PENDING_APPROVAL, RESERVATION_STATUS.ACTIVE].includes(reservation.status)) {
      const error = new Error('Reservation cannot be approved in current status');
      error.status = 409;
      throw error;
    }

    await reservation.update({
      status: RESERVATION_STATUS.APPROVED,
      approvedBy: actorUser?.id || null,
      approvedAt: new Date(),
    });

    const plot = await plotLifecycleService.findPlotById(reservation.plotId);

    await timelineService.record({
      plotId: plot.id,
      plotRef: plot.plotRef,
      eventType: TIMELINE_EVENTS.RESERVATION_APPROVED,
      title: 'Reservation Approved',
      description: `Reservation ${reservation.reservationNumber} approved.`,
      reservationId: reservation.id,
      actorUserId: actorUser?.id || null,
    });

    try {
      await notificationService.reservationApproved({ reservation, plot });
    } catch {
      // Non-blocking
    }

    return this.mapToClient(reservation);
  }

  async cancelReservation(reservationId, actorUser, reason = 'Cancelled') {
    const transaction = await sequelize.transaction();

    try {
      const reservation = await PlotReservation.findByPk(reservationId, { transaction });
      if (!reservation) {
        const error = new Error('Reservation not found');
        error.status = 404;
        throw error;
      }

      if ([RESERVATION_STATUS.CONVERTED, RESERVATION_STATUS.EXPIRED, RESERVATION_STATUS.CANCELLED].includes(reservation.status)) {
        const error = new Error('Reservation cannot be cancelled');
        error.status = 409;
        throw error;
      }

      await reservation.update({ status: RESERVATION_STATUS.CANCELLED }, { transaction });

      const plot = await plotLifecycleService.findPlotById(reservation.plotId, transaction);

      if (plot.status === PLOT_STATUS.RESERVED && plot.activeReservationId === reservation.id) {
        await plotLifecycleService.updatePlotStatus({
          plotId: plot.id,
          toStatus: PLOT_STATUS.AVAILABLE,
          transaction,
          reservationId: reservation.id,
          bookingId: null,
          actorUserId: actorUser?.id || null,
          reason,
          activeReservationId: null,
        });
      }

      await timelineService.record({
        plotId: plot.id,
        plotRef: plot.plotRef,
        eventType: TIMELINE_EVENTS.RESERVATION_CANCELLED,
        title: 'Reservation Cancelled',
        description: reason,
        reservationId: reservation.id,
        actorUserId: actorUser?.id || null,
        transaction,
      });

      await transaction.commit();
      return this.mapToClient(reservation);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async extendReservation(reservationId, { days = 7, expiryDate } = {}, actorUser = null) {
    const reservation = await PlotReservation.findByPk(reservationId);
    if (!reservation) {
      const error = new Error('Reservation not found');
      error.status = 404;
      throw error;
    }

    if ([RESERVATION_STATUS.CONVERTED, RESERVATION_STATUS.EXPIRED, RESERVATION_STATUS.CANCELLED].includes(reservation.status)) {
      const error = new Error('Reservation cannot be extended in current status');
      error.status = 409;
      throw error;
    }

    const nextExpiry = expiryDate
      ? new Date(expiryDate)
      : addDays(reservation.expiryDate || new Date(), days);

    await reservation.update({
      expiryDate: nextExpiry,
      metadata: {
        ...(reservation.metadata || {}),
        extendedAt: new Date().toISOString(),
        extendedBy: actorUser?.id || null,
        extensionDays: days,
      },
    });

    const plot = await plotLifecycleService.findPlotById(reservation.plotId);
    await timelineService.record({
      plotId: plot.id,
      plotRef: plot.plotRef,
      eventType: TIMELINE_EVENTS.STATUS_CHANGED,
      title: 'Reservation Extended',
      description: `Reservation ${reservation.reservationNumber} extended until ${nextExpiry.toISOString().slice(0, 10)}.`,
      reservationId: reservation.id,
      actorUserId: actorUser?.id || null,
    });

    return this.mapToClient(reservation);
  }

  async processExpiredReservations(now = new Date()) {
    const expired = await PlotReservation.findAll({
      where: {
        status: {
          [Op.in]: [
            RESERVATION_STATUS.PENDING_APPROVAL,
            RESERVATION_STATUS.ACTIVE,
            RESERVATION_STATUS.APPROVED,
          ],
        },
        expiryDate: { [Op.lt]: now },
      },
    });

    const results = [];

    for (const reservation of expired) {
      const transaction = await sequelize.transaction();
      try {
        await reservation.update({ status: RESERVATION_STATUS.EXPIRED }, { transaction });
        const plot = await plotLifecycleService.findPlotById(reservation.plotId, transaction);

        if (plot.status === PLOT_STATUS.RESERVED && plot.activeReservationId === reservation.id) {
          await plotLifecycleService.updatePlotStatus({
            plotId: plot.id,
            toStatus: PLOT_STATUS.AVAILABLE,
            transaction,
            reservationId: reservation.id,
            actorUserId: null,
            reason: 'Reservation expired',
            activeReservationId: null,
          });
        }

        await timelineService.record({
          plotId: plot.id,
          plotRef: plot.plotRef,
          eventType: TIMELINE_EVENTS.RESERVATION_EXPIRED,
          title: 'Reservation Expired',
          description: `Reservation ${reservation.reservationNumber} expired after ${DEFAULT_RESERVATION_DAYS} days.`,
          reservationId: reservation.id,
          transaction,
        });

        await transaction.commit();
        results.push({ reservationId: reservation.id, status: 'EXPIRED' });

        try {
          await notificationService.reservationExpired({ reservation, plot });
        } catch {
          // Non-blocking
        }
      } catch (error) {
        await transaction.rollback();
        results.push({ reservationId: reservation.id, error: error.message });
      }
    }

    return { processed: results.length, results };
  }

  async getById(id) {
    const reservation = await PlotReservation.findByPk(id);
    if (!reservation) {
      const error = new Error('Reservation not found');
      error.status = 404;
      throw error;
    }
    return this.mapToClient(reservation);
  }

  async list(filters = {}) {
    const where = {};
    if (filters.status) where.status = filters.status;
    if (filters.plotRef) where.plotRef = filters.plotRef;
    if (filters.assigneeUserId) where.assigneeUserId = filters.assigneeUserId;
    if (filters.ventureRef) where.ventureRef = filters.ventureRef;
    if (filters.layoutRef) where.layoutRef = filters.layoutRef;

    const rows = await PlotReservation.findAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: Math.min(Number(filters.limit) || 100, 500),
    });

    return rows.map((row) => this.mapToClient(row));
  }
}

module.exports = new ReservationService();
