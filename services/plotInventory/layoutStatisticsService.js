'use strict';

const PLOT_STATUSES = ['Available', 'Reserved', 'Booked', 'Registered', 'Sold', 'Blocked'];

function countByStatus(plots = []) {
  const counts = {};
  PLOT_STATUSES.forEach((status) => {
    counts[status] = 0;
  });
  plots.forEach((plot) => {
    const status = plot.status || 'Available';
    if (counts[status] !== undefined) counts[status] += 1;
  });
  return counts;
}

class LayoutStatisticsService {
  computeFromPlots(plots = []) {
    const statusCounts = countByStatus(plots);
    const totalPlots = plots.length;
    const totalAreaSqYards = plots.reduce(
      (sum, plot) => sum + (Number(plot.areaSqYards) || 0),
      0
    );
    const totalSaleValue = plots.reduce(
      (sum, plot) => sum + (Number(plot.totalPrice) || 0),
      0
    );

    return {
      totalPlots,
      totalAreaSqYards: Math.round(totalAreaSqYards * 100) / 100,
      totalSaleValue: Math.round(totalSaleValue * 100) / 100,
      available: statusCounts.Available || 0,
      reserved: statusCounts.Reserved || 0,
      booked: statusCounts.Booked || 0,
      registered: statusCounts.Registered || 0,
      sold: statusCounts.Sold || 0,
      blocked: statusCounts.Blocked || 0,
      statusCounts,
    };
  }
}

module.exports = new LayoutStatisticsService();
