'use strict';

const { Property } = require('../models');
const salesCrmService = require('./salesCrmService');
const salesLifecycleService = require('./salesLifecycleService');
const bookingService = require('./bookingService');
const ventureCatalogService = require('./ventureCatalogService');
const financialSummaryService = require('./financialSummaryService');

function formatVenture(row) {
  const plain = row.get ? row.get({ plain: true }) : row;
  const meta = plain.metadata || {};
  return {
    id: plain.refId,
    refId: plain.refId,
    name: plain.name,
    code: plain.code,
    location: [plain.locality, plain.city, plain.state].filter(Boolean).join(', '),
    status: plain.isActive ? (meta.status || 'Active') : 'Inactive',
  };
}

const plotSalesEngine = require('./plotSalesEngine');

class AdminDashboardService {
  async computeCollectedRevenue() {
    return financialSummaryService.computeCollectedRevenue();
  }

  async getOverview() {
    const [
      crm,
      lifecycle,
      publishedProperties,
      totalProperties,
      financialMetrics,
      recentBookingResult,
      ventureRows,
      plotSales,
    ] = await Promise.all([
      salesCrmService.getAdminDashboardStats(),
      salesLifecycleService.getLifecycleReports(),
      Property.count({ where: { isPublished: true } }),
      Property.count(),
      financialSummaryService.getCollectionMetrics(),
      bookingService.listAdmin({ page: 1, pageSize: 8 }),
      ventureCatalogService.listActive(),
      plotSalesEngine.dashboardService.getOverview(),
    ]);

    return {
      crm,
      lifecycle,
      plotSales,
      properties: {
        published: publishedProperties,
        total: totalProperties,
      },
      bookings: {
        total: financialMetrics.bookings.total,
        active: financialMetrics.bookings.active,
        cancelled: financialMetrics.bookings.cancelled,
        expired: financialMetrics.bookings.expired,
        recent: recentBookingResult.items || [],
      },
      payments: {
        totalRevenue: financialMetrics.revenue,
        todaysCollections: financialMetrics.todaysCollections,
        monthlyCollections: financialMetrics.monthlyCollections,
        pendingApproval: financialMetrics.pendingPayments,
        approvedPayments: financialMetrics.approvedPayments,
        outstandingBalance: financialMetrics.outstandingBalance,
        reservationCount: financialMetrics.reservationCount,
        lifecycleCount: lifecycle?.payments ?? 0,
        completedSales: financialMetrics.completedSales,
        paymentFunnel: financialMetrics.paymentFunnel,
      },
      ventures: ventureRows.slice(0, 5).map(formatVenture),
      moduleDashboard: await (async () => {
        try {
          const legacyReportsFacade = require('./reports/legacyReportsFacade');
          return await legacyReportsFacade.getModuleDashboardSummary({});
        } catch {
          return null;
        }
      })(),
    };
  }
}

module.exports = new AdminDashboardService();
