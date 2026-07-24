'use strict';

const { PlotInventoryPlot, PlotReservation, Booking, Payment } = require('../../models');
const { Op } = require('sequelize');
const layoutStatisticsService = require('../plotInventory/layoutStatisticsService');
const { RESERVATION_STATUS } = require('./constants');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

class PlotSalesDashboardService {
  async getOverview() {
    const plots = await PlotInventoryPlot.findAll({
      attributes: ['status', 'areaSqYards', 'totalPrice'],
    });
    const plainPlots = plots.map((plot) => plot.get({ plain: true }));
    const stats = layoutStatisticsService.computeFromPlots(plainPlots);

    const activeReservations = await PlotReservation.count({
      where: {
        status: {
          [Op.in]: [
            RESERVATION_STATUS.PENDING_APPROVAL,
            RESERVATION_STATUS.ACTIVE,
            RESERVATION_STATUS.APPROVED,
          ],
        },
      },
    });

    const plotBookings = await Booking.findAll({
      where: { entityType: 'PLOT' },
      attributes: ['id', 'status', 'propertyPrice', 'totalPaid', 'remainingBalance'],
    });

    const revenueCollected = plotBookings.reduce(
      (sum, booking) => sum + Number(booking.totalPaid || 0),
      0
    );
    const pendingPayments = plotBookings.reduce(
      (sum, booking) => sum + Number(booking.remainingBalance || 0),
      0
    );

    return {
      plots: {
        total: stats.totalPlots,
        available: stats.available,
        reserved: stats.reserved,
        booked: stats.booked,
        registered: plainPlots.filter((plot) => plot.status === 'Registered').length,
        sold: stats.sold,
        blocked: stats.blocked,
      },
      reservations: {
        active: activeReservations,
      },
      bookings: {
        total: plotBookings.length,
        booked: plotBookings.filter((booking) => booking.status === 'BOOKED').length,
        registered: plotBookings.filter((booking) => booking.status === 'REGISTERED').length,
        sold: plotBookings.filter((booking) => booking.status === 'SOLD').length,
      },
      revenue: {
        collected: roundMoney(revenueCollected),
        pending: roundMoney(pendingPayments),
        totalSaleValue: roundMoney(stats.totalSaleValue),
      },
    };
  }
}

module.exports = new PlotSalesDashboardService();
