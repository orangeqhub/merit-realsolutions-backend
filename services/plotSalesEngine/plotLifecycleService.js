'use strict';

const { PlotInventoryPlot, PlotStatusHistory } = require('../../models');
const { PLOT_LIFECYCLE, PLOT_STATUS } = require('./constants');

class PlotLifecycleService {
  canTransition(fromStatus, toStatus) {
    const allowed = PLOT_LIFECYCLE[fromStatus] || [];
    return allowed.includes(toStatus);
  }

  assertTransition(fromStatus, toStatus) {
    if (!this.canTransition(fromStatus, toStatus)) {
      const error = new Error(
        `Invalid plot status transition: ${fromStatus || 'null'} → ${toStatus}`
      );
      error.status = 409;
      error.code = 'INVALID_PLOT_TRANSITION';
      throw error;
    }
  }

  async updatePlotStatus({
    plotId,
    toStatus,
    transaction,
    reservationId = null,
    bookingId = null,
    actorUserId = null,
    reason = null,
    metadata = {},
    activeReservationId = undefined,
    activeBookingId = undefined,
  }) {
    const plot = await PlotInventoryPlot.findByPk(plotId, { transaction, lock: transaction?.LOCK?.UPDATE });
    if (!plot) {
      const error = new Error('Plot not found');
      error.status = 404;
      throw error;
    }

    const fromStatus = plot.status;
    if (fromStatus !== toStatus) {
      this.assertTransition(fromStatus, toStatus);
    }

    const updates = {
      status: toStatus,
      statusChangedAt: new Date(),
    };

    if (activeReservationId !== undefined) updates.activeReservationId = activeReservationId;
    if (activeBookingId !== undefined) updates.activeBookingId = activeBookingId;

    await plot.update(updates, { transaction });

    if (fromStatus !== toStatus) {
      await PlotStatusHistory.create(
        {
          plotId: plot.id,
          plotRef: plot.plotRef,
          fromStatus,
          toStatus,
          reservationId,
          bookingId,
          actorUserId,
          reason,
          metadata,
        },
        { transaction }
      );
    }

    return plot.reload({ transaction });
  }

  async findPlotByRef(plotRef, transaction) {
    const plot = await PlotInventoryPlot.findOne({
      where: { plotRef },
      transaction,
    });
    if (!plot) {
      const error = new Error('Plot not found');
      error.status = 404;
      throw error;
    }
    return plot;
  }

  async findPlotById(plotId, transaction) {
    const plot = await PlotInventoryPlot.findByPk(plotId, { transaction });
    if (!plot) {
      const error = new Error('Plot not found');
      error.status = 404;
      throw error;
    }
    return plot;
  }

  assertAvailable(plot) {
    if (plot.status !== PLOT_STATUS.AVAILABLE) {
      const error = new Error('Plot is not available for reservation');
      error.status = 409;
      error.code = 'PLOT_NOT_AVAILABLE';
      throw error;
    }
  }

  assertReserved(plot) {
    if (plot.status !== PLOT_STATUS.RESERVED) {
      const error = new Error('Plot must be reserved before booking');
      error.status = 409;
      error.code = 'PLOT_NOT_RESERVED';
      throw error;
    }
  }
}

module.exports = new PlotLifecycleService();
