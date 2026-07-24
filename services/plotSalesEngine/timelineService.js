'use strict';

const { PlotTimelineEvent } = require('../../models');
const { TIMELINE_EVENTS } = require('./constants');

class TimelineService {
  async record({
    plotId,
    plotRef,
    eventType,
    title,
    description = null,
    reservationId = null,
    bookingId = null,
    actorUserId = null,
    metadata = {},
    visibleToCustomer = true,
    transaction,
  }) {
    return PlotTimelineEvent.create(
      {
        plotId,
        plotRef,
        eventType,
        title,
        description,
        reservationId,
        bookingId,
        actorUserId,
        metadata,
        visibleToCustomer,
      },
      { transaction }
    );
  }

  async listByPlot(plotId, { customerVisibleOnly = false } = {}) {
    const where = { plotId };
    if (customerVisibleOnly) where.visibleToCustomer = true;

    return PlotTimelineEvent.findAll({
      where,
      order: [['createdAt', 'ASC']],
    });
  }

  async listByPlotRef(plotRef, options = {}) {
    const plotLifecycleService = require('./plotLifecycleService');
    const plot = await plotLifecycleService.findPlotByRef(plotRef);
    return this.listByPlot(plot.id, options);
  }

  get EVENTS() {
    return TIMELINE_EVENTS;
  }
}

module.exports = new TimelineService();
