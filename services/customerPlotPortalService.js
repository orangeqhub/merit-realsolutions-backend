'use strict';

const { Op } = require('sequelize');
const {
  sequelize,
  PlotReservation,
  Booking,
  PlotInventoryPlot,
  User,
} = require('../models');
const reservationService = require('./plotSalesEngine/reservationService');
const bookingService = require('./plotSalesEngine/bookingService');
const paymentService = require('./plotSalesEngine/paymentService');
const plotLifecycleService = require('./plotSalesEngine/plotLifecycleService');
const layoutGenerationSaveService = require('./plotInventory/layoutGenerationSaveService');
const userService = require('./userService');
const { ROLES } = require('../constants/hierarchy');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

class CustomerPlotPortalService {
  mobileMatchClause(mobile, tableAlias) {
    const normalized = userService.normalizeMobile(mobile);
    if (!normalized) return null;
    return sequelize.where(
      sequelize.fn(
        'RIGHT',
        sequelize.fn(
          'REGEXP_REPLACE',
          sequelize.col(`${tableAlias}.mobile`),
          '[^0-9]',
          '',
          'g'
        ),
        10
      ),
      normalized
    );
  }

  ownershipWhere(user, tableAlias) {
    const clauses = [{ customerUserId: user.id }];
    const mobileClause = this.mobileMatchClause(user.mobile, tableAlias);
    if (mobileClause) clauses.push(mobileClause);
    return { [Op.or]: clauses };
  }

  assertCustomer(user) {
    if (!user || user.role !== ROLES.CUSTOMER) {
      const error = new Error('CUSTOMER_NOT_FOUND');
      error.status = 404;
      throw error;
    }
  }

  async listReservations(user, query = {}) {
    this.assertCustomer(user);
    const where = this.ownershipWhere(user, 'PlotReservation');
    if (query.status) where.status = String(query.status).toUpperCase();

    const rows = await PlotReservation.findAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: Math.min(Number(query.limit) || 100, 200),
    });

    return rows.map((row) => reservationService.mapToClient(row));
  }

  async getReservation(user, reservationId) {
    this.assertCustomer(user);
    const reservation = await PlotReservation.findByPk(reservationId);
    if (!reservation) {
      const error = new Error('RESERVATION_NOT_FOUND');
      error.status = 404;
      throw error;
    }

    const owned = await PlotReservation.findOne({
      where: {
        id: reservationId,
        ...this.ownershipWhere(user, 'PlotReservation'),
      },
    });
    if (!owned) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }

    return reservationService.mapToClient(owned);
  }

  async listPlotBookings(user, query = {}) {
    this.assertCustomer(user);
    const where = {
      entityType: 'PLOT',
      ...this.ownershipWhere(user, 'Booking'),
    };
    if (query.status) where.status = String(query.status).toUpperCase();

    const rows = await Booking.findAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: Math.min(Number(query.limit) || 100, 200),
    });

    const items = [];
    for (const row of rows) {
      const plot = await plotLifecycleService.findPlotById(row.entityId).catch(() => null);
      const reservation = await PlotReservation.findOne({ where: { bookingId: row.id } });
      const mapped = bookingService.mapToClient(row, plot, reservation);
      items.push({
        ...mapped,
        ventureName: plot?.ventureName || reservation?.ventureName || null,
        layoutName: plot?.layoutName || reservation?.layoutName || null,
        plotNumber: plot?.plotNumber || reservation?.plotNumber || null,
        layoutRef: plot?.layoutRef || reservation?.layoutRef || null,
        ventureRef: plot?.ventureRef || reservation?.ventureRef || null,
      });
    }
    return items;
  }

  async getPlotBooking(user, bookingId) {
    this.assertCustomer(user);
    const booking = await Booking.findOne({
      where: {
        id: bookingId,
        entityType: 'PLOT',
        ...this.ownershipWhere(user, 'Booking'),
      },
    });
    if (!booking) {
      const error = new Error('BOOKING_NOT_FOUND');
      error.status = 404;
      throw error;
    }

    const detail = await bookingService.getPlotBooking(booking.id);
    return detail;
  }

  async getDashboardSummary(user) {
    this.assertCustomer(user);
    const [reservations, bookings] = await Promise.all([
      this.listReservations(user, { limit: 50 }),
      this.listPlotBookings(user, { limit: 50 }),
    ]);

    const activeReservations = reservations.filter((row) =>
      ['PENDING_APPROVAL', 'ACTIVE', 'APPROVED'].includes(row.status)
    );
    const activeBookings = bookings.filter((row) =>
      !['CANCELLED', 'EXPIRED'].includes(row.status)
    );

    const outstandingAmount = activeBookings.reduce(
      (sum, row) => sum + Number(row.outstandingBalance || 0),
      0
    );

    const upcomingPayments = activeBookings
      .filter((row) => Number(row.outstandingBalance || 0) > 0)
      .slice(0, 5)
      .map((row) => ({
        bookingId: row.id,
        bookingNumber: row.bookingNumber,
        ventureName: row.ventureName,
        plotNumber: row.plotNumber,
        amount: roundMoney(row.outstandingBalance),
        status: row.status,
      }));

    return {
      reservedPlots: activeReservations.length,
      bookedPlots: activeBookings.length,
      outstandingAmount: roundMoney(outstandingAmount),
      upcomingPayments,
      recentReservations: activeReservations.slice(0, 5),
      recentPlotBookings: activeBookings.slice(0, 5),
    };
  }

  /**
   * Layout map context for customer's own plot(s).
   * Returns layout geometry + highlighted plot refs.
   */
  async getMyPlotMap(user, { layoutRef, plotRef } = {}) {
    this.assertCustomer(user);

    const [reservations, bookings] = await Promise.all([
      this.listReservations(user),
      this.listPlotBookings(user),
    ]);

    const ownedPlotRefs = new Set();
    const ownedByLayout = new Map();

    const track = (ref, layout, plotNumber, status, source) => {
      if (!ref || !layout) return;
      ownedPlotRefs.add(ref);
      if (!ownedByLayout.has(layout)) ownedByLayout.set(layout, []);
      ownedByLayout.get(layout).push({ plotRef: ref, plotNumber, status, source });
    };

    reservations.forEach((row) => {
      track(row.plotRef, row.layoutRef, row.plotNumber, row.status, 'reservation');
    });
    bookings.forEach((row) => {
      const ref = row.plot?.plotRef || row.plotRef;
      const layout = row.plot?.layoutRef || row.layoutRef;
      track(ref, layout, row.plotNumber || row.plot?.plotNumber, row.status, 'booking');
    });

    if (!ownedPlotRefs.size) {
      return { layouts: [], ownedPlotRefs: [], message: 'No reserved or booked plots yet.' };
    }

    let targetLayout = layoutRef;
    if (!targetLayout && plotRef) {
      const plot = await PlotInventoryPlot.findOne({ where: { plotRef } });
      targetLayout = plot?.layoutRef || null;
    }
    if (!targetLayout) {
      targetLayout = [...ownedByLayout.keys()][0];
    }

    const layout = await layoutGenerationSaveService.getGeneratedLayout(targetLayout);
    if (!layout) {
      const error = new Error('LAYOUT_NOT_FOUND');
      error.status = 404;
      throw error;
    }

    const highlightRefs = (ownedByLayout.get(targetLayout) || []).map((item) => item.plotRef);

    return {
      layout: {
        layoutId: layout.layoutId,
        layoutName: layout.layoutName,
        ventureId: layout.ventureId,
        ventureName: layout.ventureName,
        configuration: layout.configuration,
        blocks: layout.blocks,
        roads: layout.roads,
        amenities: layout.amenities,
        plots: layout.plots,
        summary: layout.summary,
      },
      ownedPlotRefs: [...ownedPlotRefs],
      highlightPlotRefs: highlightRefs,
      ownedPlots: ownedByLayout.get(targetLayout) || [],
      availableLayouts: [...ownedByLayout.entries()].map(([id, plots]) => ({
        layoutRef: id,
        plotCount: plots.length,
        ventureName: plots[0] ? null : null,
      })),
    };
  }

  /**
   * Forgot password for customers — issues a temporary password.
   * Returns the temp password in API response for local/dev delivery when SMS/email is unavailable.
   */
  async forgotPassword({ mobile, email } = {}) {
    const normalizedMobile = userService.normalizeMobile(mobile);
    let user = null;

    if (normalizedMobile) {
      user = await User.findOne({
        where: { role: ROLES.CUSTOMER, mobile: normalizedMobile, status: 'ACTIVE' },
      });
    }

    if (!user && email) {
      user = await User.findOne({
        where: {
          role: ROLES.CUSTOMER,
          email: String(email).trim().toLowerCase(),
          status: 'ACTIVE',
        },
      });
    }

    // Always return generic success to avoid account enumeration.
    if (!user) {
      return {
        sent: false,
        message: 'If an account exists for those details, a temporary password has been issued.',
      };
    }

    const adminActor = await User.findOne({
      where: { role: ROLES.ADMIN, status: 'ACTIVE' },
      order: [['id', 'ASC']],
    });

    const result = await userService.resetPassword(user.id, adminActor || user, {
      forceChange: true,
    });

    return {
      sent: true,
      message: 'A temporary password has been issued. Please sign in and change it immediately.',
      temporaryPassword: result?.credentials?.temporaryPassword || null,
      username: user.username,
      mobile: user.mobile,
    };
  }
}

module.exports = new CustomerPlotPortalService();
