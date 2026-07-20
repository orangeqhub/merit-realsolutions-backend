'use strict';

const { Op, fn, col, literal } = require('sequelize');
const { Payment, Booking, Property, User } = require('../models');
const paymentRepository = require('../repositories/paymentRepository');
const bookingRepository = require('../repositories/bookingRepository');
const propertyRepository = require('../repositories/propertyRepository');
const leadLifecycleService = require('./leadLifecycleService');
const salesLifecycleService = require('./salesLifecycleService');
const {
  buildEligibility,
  sumApprovedPayments,
} = require('./paymentEligibilityService');

const ACTIVE_BOOKING_STATUSES = [
  'BOOKED',
  'PAYMENT_PENDING',
  'RESERVED',
  'PARTIALLY_PAID',
  'FULLY_PAID',
  'REGISTRATION_PENDING',
];

const IN_PROGRESS_BOOKING_STATUSES = [
  'RESERVED',
  'PARTIALLY_PAID',
  'BOOKED',
  'PAYMENT_PENDING',
];

const COMPLETED_BOOKING_STATUSES = [
  'COMPLETED',
  'SOLD',
  'REGISTERED',
  'FULLY_PAID',
  'REGISTRATION_PENDING',
];

const SOLD_PROPERTY_STATUSES = ['SOLD', 'BOOKED'];
const APPROVED_PAYMENT_STATUSES = ['APPROVED', 'SUCCESS'];

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function isApprovedPayment(status) {
  return APPROVED_PAYMENT_STATUSES.includes(status);
}

function startOfDay(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOfMonth(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function computeDaysRemaining(expiryDate) {
  if (!expiryDate) return null;
  const diff = new Date(expiryDate).getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

function assignInstallmentNumbers(payments = []) {
  const sorted = payments
    .slice()
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  return sorted.map((payment, index) => ({
    ...payment,
    installmentNumber: index + 1,
  }));
}

function formatPaymentRow(payment, installmentNumber = null) {
  const plain = payment.get ? payment.get({ plain: true }) : payment;
  return {
    id: plain.id,
    uuid: plain.uuid,
    paymentNumber: plain.paymentNumber,
    bookingId: plain.bookingId,
    amount: roundMoney(plain.amount),
    currency: plain.currency,
    paymentMethod: plain.paymentMethod,
    status: plain.status,
    paymentReference: plain.paymentReference,
    transactionReference: plain.transactionReference || plain.transactionId,
    transactionId: plain.transactionId,
    proofOfPaymentUrl: plain.proofOfPaymentUrl,
    receiptNumber: plain.receiptNumber,
    adminRemarks: plain.adminRemarks,
    paidAt: plain.paidAt,
    approvedAt: plain.approvedAt,
    rejectedAt: plain.rejectedAt,
    installmentNumber,
    submittedBy: plain.submittedBy || null,
    approvedBy: plain.approvedBy || null,
    rejectedBy: plain.rejectedBy || null,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

function splitPaymentsByStatus(payments = []) {
  const numbered = assignInstallmentNumbers(payments);
  const approved = [];
  const pending = [];
  const rejected = [];

  numbered.forEach((payment) => {
    const row = formatPaymentRow(payment, payment.installmentNumber);
    if (isApprovedPayment(payment.status)) approved.push(row);
    else if (payment.status === 'PENDING_APPROVAL' || payment.status === 'INITIATED') pending.push(row);
    else if (payment.status === 'REJECTED') rejected.push(row);
  });

  return {
    approved,
    pending,
    rejected,
    all: numbered.map((payment) => formatPaymentRow(payment, payment.installmentNumber)),
  };
}

function buildReservationSummary(booking, eligibility) {
  const expiryDate = booking.reservationExpiresAt || booking.expiresAt || null;
  const daysRemaining = computeDaysRemaining(expiryDate);

  return {
    status: eligibility.reservationStatus,
    reservedDate: booking.createdAt,
    expiryDate,
    daysRemaining,
    isExpired: daysRemaining != null ? daysRemaining < 0 : false,
  };
}

function buildFinancialSummary(eligibility, paymentGroups) {
  const approvedTotal = roundMoney(
    paymentGroups.approved.reduce((sum, row) => sum + Number(row.amount || 0), 0)
  );
  const pendingTotal = roundMoney(
    paymentGroups.pending.reduce((sum, row) => sum + Number(row.amount || 0), 0)
  );
  const rejectedTotal = roundMoney(
    paymentGroups.rejected.reduce((sum, row) => sum + Number(row.amount || 0), 0)
  );

  return {
    propertyPrice: eligibility.propertyPrice,
    totalPaid: eligibility.totalPaid,
    remainingBalance: eligibility.remainingBalance,
    progressPercent: eligibility.progressPercent,
    approvedPaymentsTotal: approvedTotal,
    pendingApprovalTotal: pendingTotal,
    rejectedPaymentsTotal: rejectedTotal,
    approvedPaymentsCount: paymentGroups.approved.length,
    pendingPaymentsCount: paymentGroups.pending.length,
    rejectedPaymentsCount: paymentGroups.rejected.length,
  };
}

class FinancialSummaryService {
  async loadPropertyForBooking(booking) {
    if (!booking || booking.entityType !== 'PROPERTY') return null;
    const property = await propertyRepository.findById(booking.entityId);
    if (!property) return null;
    const plain = property.get ? property.get({ plain: true }) : property;
    return {
      id: plain.id,
      uuid: plain.uuid,
      code: plain.propertyCode,
      title: plain.propertyTitle,
      price: Number(plain.price),
      city: plain.city,
      state: plain.state,
      locality: plain.locality,
      status: plain.status,
    };
  }

  async computeCollectedRevenue() {
    const bookings = await Booking.findAll({
      where: {
        status: { [Op.notIn]: ['CANCELLED', 'EXPIRED'] },
        totalPaid: { [Op.gt]: 0 },
      },
      attributes: ['entityType', 'entityId', 'status', 'totalPaid'],
      raw: true,
    });

    const propertyIds = [
      ...new Set(
        bookings
          .filter((row) => row.entityType === 'PROPERTY')
          .map((row) => row.entityId)
      ),
    ];

    const properties = propertyIds.length
      ? await Property.findAll({
          where: { id: propertyIds },
          attributes: ['id', 'status'],
          raw: true,
        })
      : [];

    const propertyStatusById = Object.fromEntries(
      properties.map((row) => [row.id, row.status])
    );

    const total = bookings.reduce((sum, booking) => {
      const paid = Number(booking.totalPaid || 0);
      if (paid <= 0) return sum;

      if (IN_PROGRESS_BOOKING_STATUSES.includes(booking.status)) {
        return sum + paid;
      }

      if (COMPLETED_BOOKING_STATUSES.includes(booking.status)) {
        if (booking.entityType !== 'PROPERTY') return sum + paid;
        const propertyStatus = propertyStatusById[booking.entityId];
        if (SOLD_PROPERTY_STATUSES.includes(propertyStatus)) {
          return sum + paid;
        }
      }

      return sum;
    }, 0);

    return roundMoney(total);
  }

  async getQualifyingBookingIds() {
    const bookings = await Booking.findAll({
      where: { status: { [Op.notIn]: ['CANCELLED', 'EXPIRED'] } },
      attributes: ['id', 'entityType', 'entityId', 'status', 'totalPaid'],
      raw: true,
    });

    const propertyIds = [
      ...new Set(
        bookings
          .filter((row) => row.entityType === 'PROPERTY')
          .map((row) => row.entityId)
      ),
    ];

    const properties = propertyIds.length
      ? await Property.findAll({
          where: { id: propertyIds },
          attributes: ['id', 'status'],
          raw: true,
        })
      : [];

    const propertyStatusById = Object.fromEntries(
      properties.map((row) => [row.id, row.status])
    );

    return bookings
      .filter((booking) => {
        if (IN_PROGRESS_BOOKING_STATUSES.includes(booking.status)) return true;
        if (COMPLETED_BOOKING_STATUSES.includes(booking.status)) {
          if (booking.entityType !== 'PROPERTY') return true;
          return SOLD_PROPERTY_STATUSES.includes(propertyStatusById[booking.entityId]);
        }
        return false;
      })
      .map((booking) => booking.id);
  }

  async sumApprovedPaymentsForBookings(bookingIds, startDate, endDate = null) {
    if (!bookingIds.length) return 0;

    const where = {
      bookingId: { [Op.in]: bookingIds },
      status: { [Op.in]: APPROVED_PAYMENT_STATUSES },
      approvedAt: { [Op.gte]: startDate },
    };
    if (endDate) where.approvedAt[Op.lt] = endDate;

    const row = await Payment.findOne({
      attributes: [[fn('COALESCE', fn('SUM', col('amount')), 0), 'total']],
      where,
      raw: true,
    });

    return roundMoney(row?.total || 0);
  }

  async getCollectionMetrics(referenceDate = new Date()) {
    const todayStart = startOfDay(referenceDate);
    const monthStart = startOfMonth(referenceDate);
    const tomorrowStart = new Date(todayStart);
    tomorrowStart.setDate(tomorrowStart.getDate() + 1);

    const qualifyingBookingIds = await this.getQualifyingBookingIds();

    const [
      todaysCollections,
      monthlyCollections,
      pendingPayments,
      approvedPaymentsCount,
      outstandingBalanceRow,
      reservationCount,
      totalBookings,
      activeBookings,
      cancelledBookings,
      expiredReservations,
      collectedRevenue,
      lifecycle,
    ] = await Promise.all([
      this.sumApprovedPaymentsForBookings(qualifyingBookingIds, todayStart, tomorrowStart),
      this.sumApprovedPaymentsForBookings(qualifyingBookingIds, monthStart),
      Payment.count({ where: { status: 'PENDING_APPROVAL' } }),
      Payment.count({ where: { status: { [Op.in]: APPROVED_PAYMENT_STATUSES } } }),
      Booking.findOne({
        attributes: [[fn('COALESCE', fn('SUM', col('remainingBalance')), 0), 'total']],
        where: { status: { [Op.in]: ACTIVE_BOOKING_STATUSES } },
        raw: true,
      }),
      Booking.count({
        where: {
          status: { [Op.in]: ['RESERVED', 'PARTIALLY_PAID', 'BOOKED', 'PAYMENT_PENDING'] },
        },
      }),
      Booking.count(),
      Booking.count({ where: { status: { [Op.in]: ACTIVE_BOOKING_STATUSES } } }),
      Booking.count({ where: { status: 'CANCELLED' } }),
      Booking.count({ where: { status: 'EXPIRED' } }),
      this.computeCollectedRevenue(),
      salesLifecycleService.getLifecycleReports(),
    ]);

    return {
      todaysCollections,
      monthlyCollections,
      pendingPayments,
      approvedPayments: approvedPaymentsCount,
      outstandingBalance: roundMoney(outstandingBalanceRow?.total || 0),
      reservationCount,
      bookings: {
        total: totalBookings,
        active: activeBookings,
        cancelled: cancelledBookings,
        expired: expiredReservations,
      },
      revenue: collectedRevenue,
      completedSales: lifecycle?.soldProperties ?? 0,
      paymentFunnel: {
        enquiries: lifecycle?.totalEnquiries ?? 0,
        negotiations: lifecycle?.negotiations ?? 0,
        bookings: lifecycle?.bookings ?? 0,
        payments: lifecycle?.payments ?? 0,
        sold: lifecycle?.soldProperties ?? 0,
        conversionRate: lifecycle?.conversionRate ?? 0,
      },
    };
  }

  async forBooking(bookingKey) {
    const paymentEligibilityService = require('./paymentEligibilityService');
    const booking = await paymentEligibilityService.resolveBooking(bookingKey);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');

    const propertyRecord = booking.entityType === 'PROPERTY'
      ? await propertyRepository.findById(booking.entityId)
      : null;
    const propertyPlain = propertyRecord
      ? (propertyRecord.get ? propertyRecord.get({ plain: true }) : propertyRecord)
      : null;

    const payments = await paymentRepository.findByBookingId(booking.id, {
      include: [
        { model: User, as: 'submittedBy', attributes: ['id', 'name'] },
        { model: User, as: 'approvedBy', attributes: ['id', 'name'] },
        { model: User, as: 'rejectedBy', attributes: ['id', 'name'] },
      ],
    });

    const eligibility = buildEligibility(booking, propertyPlain, payments);
    const paymentGroups = splitPaymentsByStatus(payments);
    const property = await this.loadPropertyForBooking(booking);

    let lifecycle = null;
    if (booking.customerUserId && booking.entityType === 'PROPERTY') {
      try {
        lifecycle = await leadLifecycleService.getTimelineView(
          booking.customerUserId,
          booking.entityId
        );
      } catch {
        lifecycle = null;
      }
    }

    const plain = booking.get ? booking.get({ plain: true }) : booking;

    return {
      booking: {
        id: plain.id,
        uuid: plain.uuid,
        bookingNumber: plain.bookingNumber,
        bookingReference: plain.bookingReference,
        status: plain.status,
        customerName: plain.customerName,
        mobile: plain.mobile,
        email: plain.email,
        entityType: plain.entityType,
        entityId: plain.entityId,
        createdAt: plain.createdAt,
        updatedAt: plain.updatedAt,
        paidAt: plain.paidAt,
        bookingStatus: eligibility.bookingStatus,
        paymentStatus: eligibility.paymentStatus,
      },
      property,
      customer: plain.customerUserId
        ? { id: plain.customerUserId, name: plain.customerName, mobile: plain.mobile, email: plain.email }
        : null,
      assignee: plain.assignee
        ? {
            id: plain.assignee.id,
            name: plain.assignee.name,
            employeeCode: plain.assignee.employeeCode,
            role: plain.assignee.role,
          }
        : null,
      financialSummary: buildFinancialSummary(eligibility, paymentGroups),
      reservation: buildReservationSummary(booking, eligibility),
      payments: paymentGroups,
      receipts: paymentGroups.approved.filter((row) => row.receiptNumber),
      lifecycle,
    };
  }

  async forCustomer(customerUserId) {
    const bookings = await Booking.findAll({
      where: { customerUserId },
      order: [['createdAt', 'DESC']],
    });

    const summaries = [];
    for (const booking of bookings) {
      summaries.push(await this.forBooking(booking.id));
    }

    const aggregate = summaries.reduce(
      (acc, row) => ({
        propertyPrice: roundMoney(acc.propertyPrice + Number(row.financialSummary.propertyPrice || 0)),
        totalPaid: roundMoney(acc.totalPaid + Number(row.financialSummary.totalPaid || 0)),
        remainingBalance: roundMoney(acc.remainingBalance + Number(row.financialSummary.remainingBalance || 0)),
      }),
      { propertyPrice: 0, totalPaid: 0, remainingBalance: 0 }
    );

    return { bookings: summaries, financialSummary: aggregate };
  }

  async getReports(query = {}) {
    const metrics = await this.getCollectionMetrics();
    const paymentMethods = await Payment.findAll({
      attributes: [
        'paymentMethod',
        [fn('COUNT', col('id')), 'count'],
        [fn('COALESCE', fn('SUM', col('amount')), 0), 'total'],
      ],
      where: { status: { [Op.in]: APPROVED_PAYMENT_STATUSES } },
      group: ['paymentMethod'],
      raw: true,
    });

    const statusBreakdown = await Payment.findAll({
      attributes: [
        'status',
        [fn('COUNT', col('id')), 'count'],
        [fn('COALESCE', fn('SUM', col('amount')), 0), 'total'],
      ],
      group: ['status'],
      raw: true,
    });

    return {
      summary: metrics,
      paymentMethods: paymentMethods.map((row) => ({
        method: row.paymentMethod || 'UNKNOWN',
        count: Number(row.count || 0),
        total: roundMoney(row.total),
      })),
      paymentStatuses: statusBreakdown.map((row) => ({
        status: row.status,
        count: Number(row.count || 0),
        total: roundMoney(row.total),
      })),
      generatedAt: new Date().toISOString(),
      filters: query,
    };
  }
}

module.exports = new FinancialSummaryService();
module.exports.roundMoney = roundMoney;
module.exports.isApprovedPayment = isApprovedPayment;
module.exports.assignInstallmentNumbers = assignInstallmentNumbers;
module.exports.splitPaymentsByStatus = splitPaymentsByStatus;
