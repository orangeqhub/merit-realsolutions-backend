'use strict';

const { Op } = require('sequelize');
const {
  Property,
  Booking,
  Payment,
  PartnerMeeting,
  PartnerCustomerAssignment,
  User,
  sequelize,
} = require('../models');
const userService = require('./userService');
const appNotificationService = require('./appNotificationService');
const propertyEnquiryService = require('./propertyEnquiryService');
const bookingRepository = require('../repositories/bookingRepository');
const propertyRepository = require('../repositories/propertyRepository');
const { ROLES } = require('../constants/hierarchy');
const { buildEligibility, derivePaymentStatus } = require('./paymentEligibilityService');
const { parsePagination, buildPaginationMeta, parseSort } = require('../utils/customerPortalQuery');
const {
  bookingPermissions,
  buildBookingTimeline,
  mapPaymentDisplayStatus,
  paymentDbStatusesForFilter,
  buildPaymentTimeline,
} = require('../utils/customerPortalStatus');
const customerWishlistService = require('./customerWishlistService');

const ASSIGNEE_ATTRS = ['id', 'name', 'employeeCode', 'role', 'username', 'mobile', 'email'];

function formatCurrency(value) {
  const amount = Number(value);
  if (Number.isNaN(amount)) return '—';
  return `₹${amount.toLocaleString('en-IN')}`;
}

function daysRemaining(expiryDate) {
  if (!expiryDate) return null;
  return Math.max(0, Math.ceil((new Date(expiryDate) - new Date()) / 86400000));
}

function mapPaymentStatusLabel(status) {
  if (status === 'FULLY_PAID') return 'Fully Paid';
  if (status === 'PARTIALLY_PAID') return 'Partially Paid';
  if (status === 'PAYMENT_PENDING') return 'Payment Pending';
  if (status === 'APPROVED') return 'Approved';
  if (status === 'REJECTED') return 'Rejected';
  return status || 'None';
}

function mapBookingStatusLabel(status, paymentStatus) {
  if (status === 'PARTIALLY_PAID') return 'Payment In Progress';
  if (status === 'RESERVED' && paymentStatus === 'PAYMENT_PENDING') return 'Payment In Progress';
  if (status === 'RESERVED') return 'Reserved';
  if (status === 'FULLY_PAID') return 'Fully Paid';
  if (status === 'REGISTRATION_PENDING') return 'Registration Pending';
  if (status === 'COMPLETED') return 'Completed';
  if (status === 'EXPIRED') return 'Expired';
  if (status === 'CANCELLED') return 'Cancelled';
  return status?.replace(/_/g, ' ') || status;
}

class CustomerPortalService {
  mobileMatchClause(mobile, tableName = 'Booking') {
    const normalized = userService.normalizeMobile(mobile);
    if (!normalized) return null;
    return sequelize.where(
      sequelize.fn(
        'RIGHT',
        sequelize.fn(
          'REGEXP_REPLACE',
          sequelize.col(`${tableName}.mobile`),
          '[^0-9]',
          '',
          'g'
        ),
        10
      ),
      normalized
    );
  }

  bookingWhereForUser(user) {
    const mobileClause = this.mobileMatchClause(user.mobile, 'Booking');
    const clauses = [{ customerUserId: user.id }];
    if (mobileClause) clauses.push(mobileClause);
    return { [Op.or]: clauses };
  }

  bookingIncludeWhereForUser(user) {
    const mobileClause = this.mobileMatchClause(user.mobile, 'booking');
    const clauses = [{ customerUserId: user.id }];
    if (mobileClause) clauses.push(mobileClause);
    return { [Op.or]: clauses };
  }

  async loadPropertiesForBookings(bookings) {
    const propertyIds = bookings
      .filter((row) => row.entityType === 'PROPERTY')
      .map((row) => row.entityId);
    if (!propertyIds.length) return new Map();

    const properties = await Property.findAll({
      where: { id: { [Op.in]: propertyIds } },
      attributes: ['id', 'uuid', 'propertyTitle', 'city', 'propertyType', 'price', 'thumbnail', 'status'],
    });

    return new Map(properties.map((property) => [property.id, property.get({ plain: true })]));
  }

  async loadPlotsForBookings(bookings) {
    const plotIds = bookings
      .filter((row) => row.entityType === 'PLOT')
      .map((row) => row.entityId)
      .filter(Boolean);
    if (!plotIds.length) return new Map();

    const { PlotInventoryPlot } = require('../models');
    const plots = await PlotInventoryPlot.findAll({
      where: { id: { [Op.in]: plotIds } },
      attributes: [
        'id', 'plotRef', 'plotNumber', 'layoutRef', 'layoutName',
        'ventureRef', 'ventureName', 'totalPrice', 'status',
      ],
    });
    return new Map(plots.map((plot) => [plot.id, plot.get({ plain: true })]));
  }

  formatBooking(row, propertyMap = new Map(), plotMap = new Map()) {
    const plain = row.get ? row.get({ plain: true }) : row;
    const property = plain.entityType === 'PROPERTY'
      ? propertyMap.get(plain.entityId) || {}
      : {};
    const plot = plain.entityType === 'PLOT'
      ? plotMap.get(plain.entityId) || {}
      : {};
    const latestPayment = (plain.payments || [])
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;
    const lastApprovedPayment = (plain.payments || [])
      .filter((p) => ['APPROVED', 'SUCCESS'].includes(p.status))
      .sort((a, b) => new Date(b.paidAt || b.createdAt) - new Date(a.paidAt || a.createdAt))[0] || null;
    const perms = bookingPermissions(plain.status, latestPayment?.status);
    const eligibility = buildEligibility(plain, property.price ? property : { price: plot.totalPrice }, plain.payments || []);
    const propertyPrice = eligibility.propertyPrice;
    const totalPaid = eligibility.totalPaid;
    const remainingBalance = eligibility.remainingBalance;
    const progressPercent = eligibility.progressPercent;
    const canPay = eligibility.canPay;
    const reservationExpiresAt = plain.reservationExpiresAt || plain.expiresAt || null;
    const daysLeft = daysRemaining(reservationExpiresAt);
    const unifiedPaymentStatus = derivePaymentStatus(plain.payments || [], plain);
    const propertyTitle = plain.entityType === 'PLOT'
      ? [plot.ventureName, plot.layoutName, plot.plotNumber ? `Plot ${plot.plotNumber}` : null]
        .filter(Boolean)
        .join(' · ') || 'Plot Booking'
      : (property.propertyTitle || 'Property');

    return {
      id: plain.id,
      uuid: plain.uuid,
      bookingNumber: plain.bookingNumber,
      referenceNumber: plain.bookingNumber,
      entityType: plain.entityType,
      customerId: plain.customerUserId,
      customerName: plain.customerName,
      email: plain.email,
      mobile: plain.mobile,
      propertyTitle,
      propertyUuid: property.uuid || null,
      propertyType: property.propertyType || (plain.entityType === 'PLOT' ? 'Plot' : null),
      location: property.city || plot.ventureName || null,
      date: plain.createdAt,
      visitDate: plain.visitDate,
      amount: formatCurrency(propertyPrice || plain.totalAmount),
      amountValue: Number(propertyPrice || plain.totalAmount),
      propertyPrice: formatCurrency(propertyPrice),
      propertyPriceValue: propertyPrice,
      totalPaid: formatCurrency(totalPaid),
      totalPaidValue: totalPaid,
      remainingBalance: formatCurrency(remainingBalance),
      remainingBalanceValue: remainingBalance,
      reservationExpiresAt,
      daysRemaining: daysLeft,
      daysRemainingLabel: daysLeft != null ? `${daysLeft} Day${daysLeft === 1 ? '' : 's'}` : null,
      progressPercent,
      status: plain.status,
      displayStatus: mapBookingStatusLabel(plain.status, unifiedPaymentStatus),
      bookingStatusLabel: mapBookingStatusLabel(plain.status, unifiedPaymentStatus),
      reservationStatus: eligibility.reservationStatus,
      reservationStatusLabel: eligibility.reservationStatus === 'ACTIVE' ? 'Active' : eligibility.reservationStatus,
      paymentStatus: unifiedPaymentStatus,
      paymentStatusLabel: mapPaymentStatusLabel(unifiedPaymentStatus),
      lastPayment: lastApprovedPayment ? {
        id: lastApprovedPayment.id,
        paymentNumber: lastApprovedPayment.paymentNumber,
        amount: formatCurrency(lastApprovedPayment.amount),
        paidAt: lastApprovedPayment.paidAt,
        receiptNumber: lastApprovedPayment.receiptNumber,
      } : null,
      nextDue: remainingBalance > 0 ? {
        amount: formatCurrency(remainingBalance),
        amountValue: remainingBalance,
        dueDate: reservationExpiresAt,
        daysRemaining: daysLeft,
      } : null,
      paymentReference: latestPayment?.paymentReference || null,
      paidAt: plain.paidAt || latestPayment?.paidAt || null,
      comments: plain.comments,
      canEdit: perms.canEdit,
      canCancel: perms.canCancel,
      canPay,
      paymentEligibilityReason: eligibility.reason,
      canDelete: false,
      plot: plain.entityType === 'PLOT' ? {
        id: plot.id,
        plotRef: plot.plotRef,
        plotNumber: plot.plotNumber,
        layoutRef: plot.layoutRef,
        layoutName: plot.layoutName,
        ventureRef: plot.ventureRef,
        ventureName: plot.ventureName,
      } : null,
      assignee: plain.assignee ? {
        id: plain.assignee.id,
        name: plain.assignee.name,
        mobile: plain.assignee.mobile,
        email: plain.assignee.email,
      } : null,
    };
  }

  mapBookingDisplayStatus(status, paymentStatus) {
    if (status === 'CANCELLED') return 'Cancelled';
    if (status === 'EXPIRED') return 'Expired Reservation';
    if (status === 'PAYMENT_PENDING') return 'Pending Payment';
    if (status === 'RESERVED') return 'Reserved';
    if (status === 'PARTIALLY_PAID') return 'Partially Paid';
    if (status === 'FULLY_PAID') return 'Fully Paid';
    if (status === 'REGISTRATION_PENDING') return 'Registration Pending';
    if (status === 'COMPLETED') return 'Completed';
    if (paymentStatus === 'SUCCESS' || paymentStatus === 'APPROVED') return 'Payment Approved';
    if (['BOOKED', 'RESERVED', 'REGISTERED', 'SOLD'].includes(status)) return 'Approved';
    return status;
  }

  async buildBookingStats(where) {
    const bookings = await Booking.findAll({
      where,
      include: [{ model: Payment, as: 'payments' }],
      attributes: ['id', 'status'],
    });
    const stats = {
      total: bookings.length,
      pendingPayment: 0,
      paymentCompleted: 0,
      approved: 0,
      cancelled: 0,
    };
    bookings.forEach((row) => {
      const plain = row.get({ plain: true });
      const latestPayment = (plain.payments || [])
        .slice()
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
      if (plain.status === 'PAYMENT_PENDING') stats.pendingPayment += 1;
      if (['FULLY_PAID', 'REGISTRATION_PENDING', 'COMPLETED'].includes(plain.status)
        || latestPayment?.status === 'SUCCESS'
        || latestPayment?.status === 'APPROVED') {
        stats.paymentCompleted += 1;
      }
      if (['BOOKED', 'RESERVED', 'PARTIALLY_PAID', 'FULLY_PAID', 'REGISTRATION_PENDING', 'COMPLETED', 'REGISTERED', 'SOLD'].includes(plain.status)) {
        stats.approved += 1;
      }
      if (plain.status === 'CANCELLED') stats.cancelled += 1;
    });
    return stats;
  }

  userOwnsBooking(user, booking) {
    const plain = booking.get ? booking.get({ plain: true }) : booking;
    if (Number(plain.customerUserId) === Number(user.id)) return true;
    const userMobile = userService.normalizeMobile(user.mobile);
    const bookingMobile = userService.normalizeMobile(plain.mobile);
    return Boolean(userMobile && bookingMobile && userMobile === bookingMobile);
  }

  async findOwnedBooking(user, bookingKey, withRelations = false) {
    const include = withRelations
      ? [
        { model: Payment, as: 'payments' },
        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
      ]
      : [];

    let booking = await Booking.findOne({
      where: { bookingNumber: String(bookingKey) },
      include,
    });
    if (!booking && /^\d+$/.test(String(bookingKey))) {
      booking = await Booking.findByPk(Number(bookingKey), { include });
    }
    if (!booking) {
      booking = await bookingRepository.findByBookingNumber(bookingKey);
      if (booking && withRelations) {
        booking = await Booking.findByPk(booking.id, { include });
      }
    }
    if (!booking) return null;
    if (!this.userOwnsBooking(user, booking)) return null;
    return booking;
  }

  async getBookingByNumber(user, bookingNumber) {
    return this.getBookingDetail(user, bookingNumber);
  }

  async updateBookingForCustomer(user, bookingKey, data) {
    const booking = await this.findOwnedBooking(user, bookingKey, true);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');

    const plain = booking.get({ plain: true });
    const latestPayment = (plain.payments || [])
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
    const perms = bookingPermissions(plain.status, latestPayment?.status);
    if (!perms.canEdit) throw new Error('BOOKING_NOT_EDITABLE');

    const payload = {};
    if (data.customerName !== undefined) payload.customerName = data.customerName;
    if (data.email !== undefined) payload.email = data.email;
    if (data.mobile !== undefined) payload.mobile = data.mobile;
    if (data.comments !== undefined) payload.comments = data.comments;

    await bookingRepository.updateById(booking.id, payload);
    return this.getBookingDetail(user, booking.id);
  }

  formatMeeting(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    return {
      id: plain.id,
      uuid: plain.uuid,
      date: plain.meetingDate,
      time: plain.meetingTime,
      customerName: plain.customer?.name,
      propertyTitle: plain.property?.propertyTitle || plain.ventureName || plain.location,
      propertyUuid: plain.property?.uuid || null,
      status: plain.status === 'UPCOMING' ? 'Scheduled' : plain.status,
      notes: plain.remarks,
      location: plain.location,
    };
  }

  async fetchBookings(user, limit = 50) {
    const bookings = await Booking.findAll({
      where: {
        [Op.and]: [
          this.bookingWhereForUser(user),
          { status: { [Op.ne]: 'CANCELLED' } },
        ],
      },
      include: [{ model: Payment, as: 'payments' }],
      order: [['createdAt', 'DESC']],
      limit,
    });
    const propertyMap = await this.loadPropertiesForBookings(bookings);
    const plotMap = await this.loadPlotsForBookings(bookings);
    return bookings.map((booking) => this.formatBooking(booking, propertyMap, plotMap));
  }

  async getDashboard(user) {
    if (!user || user.role !== ROLES.CUSTOMER) throw new Error('CUSTOMER_NOT_FOUND');

    const [bookings, visits, assignment, notificationData, enquiries, wishlistCount, plotSummary] = await Promise.all([
      this.fetchBookings(user, 20),
      PartnerMeeting.findAll({
        where: {
          [Op.or]: [{ customerUserId: user.id }, { createdBy: user.id }],
          meetingType: 'SITE_VISIT',
          deletedAt: null,
        },
        include: [{ model: Property, as: 'property', attributes: ['id', 'propertyTitle', 'uuid'] }],
        order: [['meetingDate', 'DESC']],
        limit: 20,
      }),
      PartnerCustomerAssignment.findOne({
        where: { customerUserId: user.id, isActive: true },
        include: [{ model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS }],
      }),
      appNotificationService.listNotifications(user, { limit: 20 }),
      propertyEnquiryService.listForCustomer(user, { pageSize: 5 }),
      customerWishlistService.countForCustomer(user),
      require('./customerPlotPortalService').getDashboardSummary(user).catch(() => null),
    ]);

    const profile = await userService.formatUser(user);
    const assignee = assignment?.assignee?.get?.({ plain: true }) || assignment?.assignee || null;
    const notifications = notificationData.items || [];

    return {
      user: profile,
      stats: {
        bookings: bookings.length,
        plotReservations: plotSummary?.reservedPlots || 0,
        plotBookings: plotSummary?.bookedPlots || 0,
        outstandingAmount: plotSummary?.outstandingAmount || 0,
        visits: visits.filter((m) => m.status === 'UPCOMING').length,
        enquiries: enquiries.meta?.total || enquiries.pagination?.total || enquiries.items?.length || 0,
        wishlist: wishlistCount || 0,
        notifications: notificationData.unreadCount || 0,
      },
      bookings,
      plotReservations: plotSummary?.recentReservations || [],
      plotBookings: plotSummary?.recentPlotBookings || [],
      upcomingPayments: plotSummary?.upcomingPayments || [],
      visits: (visits.items || visits).map((m) => (m.propertyTitle ? m : this.formatMeeting(m))),
      enquiries: enquiries.items || [],
      consultant: assignee ? {
        name: assignee.name,
        mobile: assignee.mobile,
        email: assignee.email,
        whatsapp: assignee.mobile,
        photo: `https://ui-avatars.com/api/?name=${encodeURIComponent(assignee.name)}&background=c9a84c&color=0a1628`,
      } : null,
      notifications,
    };
  }

  async listBookings(user, query = {}) {
    const { page, limit, offset } = parsePagination(query);
    const order = parseSort(query);
    const baseWhere = this.bookingWhereForUser(user);
    const where = { ...baseWhere };

    if (query.status) {
      const status = String(query.status).trim().toLowerCase();
      if (status === 'pending payment') where.status = 'PAYMENT_PENDING';
      else if (status === 'cancelled') where.status = 'CANCELLED';
      else if (status === 'approved') where.status = { [Op.in]: ['BOOKED', 'RESERVED', 'REGISTERED', 'SOLD'] };
      else where.status = String(query.status).toUpperCase();
    }
    if (query.dateFrom || query.dateTo) {
      where.createdAt = {};
      if (query.dateFrom) where.createdAt[Op.gte] = new Date(query.dateFrom);
      if (query.dateTo) where.createdAt[Op.lte] = new Date(`${query.dateTo}T23:59:59.999Z`);
    }

    const search = String(query.search || '').trim();
    const andClauses = [where];
    if (search) {
      andClauses.push({
        [Op.or]: [
          { bookingNumber: { [Op.iLike]: `%${search}%` } },
          { customerName: { [Op.iLike]: `%${search}%` } },
          { mobile: { [Op.iLike]: `%${search}%` } },
        ],
      });
    }
    const finalWhere = andClauses.length === 1 ? where : { [Op.and]: andClauses };

    const [stats, { count, rows }] = await Promise.all([
      this.buildBookingStats(baseWhere),
      Booking.findAndCountAll({
        where: finalWhere,
        include: [
          { model: Payment, as: 'payments' },
          { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS, required: false },
        ],
        distinct: true,
        order: [['createdAt', order]],
        limit,
        offset,
      }),
    ]);

    const propertyMap = await this.loadPropertiesForBookings(rows);
    const plotMap = await this.loadPlotsForBookings(rows);
    let items = rows.map((booking) => this.formatBooking(booking, propertyMap, plotMap));

    if (query.location) {
      const term = String(query.location).toLowerCase();
      items = items.filter((row) => row.location?.toLowerCase().includes(term));
    }
    if (query.propertyType) {
      const term = String(query.propertyType).toLowerCase();
      items = items.filter((row) => row.propertyType?.toLowerCase().includes(term));
    }
    if (query.assigneeUserId) {
      items = items.filter((row) => Number(row.assignee?.id) === Number(query.assigneeUserId));
    }
    if (query.status && String(query.status).trim().toLowerCase() === 'payment completed') {
      items = items.filter((row) => ['FULLY_PAID', 'REGISTRATION_PENDING', 'COMPLETED'].includes(row.status)
        || row.paymentStatus === 'SUCCESS'
        || row.paymentStatus === 'APPROVED');
    }
    if (search) {
      const term = search.toLowerCase();
      items = items.filter((row) =>
        row.bookingNumber?.toLowerCase().includes(term)
        || row.propertyTitle?.toLowerCase().includes(term)
        || row.location?.toLowerCase().includes(term)
        || row.displayStatus?.toLowerCase().includes(term)
      );
    }

    return {
      items,
      stats,
      pagination: buildPaginationMeta(count, page, limit),
    };
  }

  async getBookingDetail(user, bookingKey) {
    const booking = await this.findOwnedBooking(user, bookingKey, true);
    if (!booking) return null;
    const propertyMap = await this.loadPropertiesForBookings([booking]);
    const plotMap = await this.loadPlotsForBookings([booking]);
    const formatted = this.formatBooking(booking, propertyMap, plotMap);
    const plain = booking.get({ plain: true });
    const payments = (plain.payments || []).map((payment) => ({
      id: payment.id,
      paymentNumber: payment.paymentNumber,
      amount: formatCurrency(payment.amount),
      status: payment.status,
      displayStatus: mapPaymentDisplayStatus(payment.status),
      method: payment.paymentMethod,
      reference: payment.transactionReference || payment.paymentReference,
      receiptNumber: payment.receiptNumber,
      paidAt: payment.paidAt,
      createdAt: payment.createdAt,
    }));

    return {
      ...formatted,
      timeline: buildBookingTimeline(plain),
      payments,
      documents: [],
      notifications: [],
    };
  }

  async cancelBooking(user, bookingKey) {
    const booking = await this.findOwnedBooking(user, bookingKey);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (booking.status !== 'PAYMENT_PENDING') {
      throw new Error('BOOKING_CANNOT_BE_CANCELLED');
    }

    const transaction = await sequelize.transaction();
    try {
      await bookingRepository.updateById(booking.id, { status: 'CANCELLED' }, transaction);

      if (booking.entityType === 'PROPERTY') {
        const property = await Property.findByPk(booking.entityId, { transaction });
        if (property?.status === 'BOOKED') {
          await propertyRepository.updateById(booking.entityId, { status: 'AVAILABLE' }, transaction);
        }
      }

      await transaction.commit();

      try {
        await appNotificationService.notify({
          eventType: 'BOOKING_CANCELLED',
          recipientUserId: user.id,
          recipientRole: ROLES.CUSTOMER,
          title: 'Booking Cancelled',
          message: `Booking ${booking.bookingNumber} has been cancelled.`,
          level: 'INFO',
          priority: 'MEDIUM',
          entityType: 'BOOKING',
          entityId: booking.id,
          metadata: { bookingNumber: booking.bookingNumber },
        });
        if (booking.assigneeUserId) {
          const assignee = await User.findByPk(booking.assigneeUserId);
          if (assignee) {
            await appNotificationService.notify({
              eventType: 'BOOKING_CANCELLED',
              recipientUserId: assignee.id,
              recipientRole: assignee.role,
              title: 'Booking Cancelled',
              message: `${user.name} cancelled booking ${booking.bookingNumber}.`,
              level: 'INFO',
              priority: 'MEDIUM',
              entityType: 'BOOKING',
              entityId: booking.id,
              metadata: { bookingNumber: booking.bookingNumber },
            });
          }
        }
        await appNotificationService.notifyAdmins({
          eventType: 'BOOKING_CANCELLED',
          title: 'Booking Cancelled',
          message: `${user.name} cancelled booking ${booking.bookingNumber}.`,
          level: 'INFO',
          priority: 'MEDIUM',
          entityType: 'BOOKING',
          entityId: booking.id,
          metadata: { bookingNumber: booking.bookingNumber },
        });
      } catch {
        // Non-blocking notifications.
      }

      const propertyMap = await this.loadPropertiesForBookings([booking]);
      return this.formatBooking(
        { ...booking.get({ plain: true }), status: 'CANCELLED' },
        propertyMap
      );
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  formatPayment(row, propertyMap = new Map(), bookingPlain = null) {
    const plain = row.get ? row.get({ plain: true }) : row;
    const booking = bookingPlain || plain.booking || {};
    const property = booking.entityType === 'PROPERTY'
      ? propertyMap.get(booking.entityId) || {}
      : {};

    return {
      id: plain.id,
      uuid: plain.uuid,
      referenceNumber: plain.paymentNumber || plain.paymentReference || `PAY-${String(plain.id).padStart(6, '0')}`,
      paymentNumber: plain.paymentNumber,
      receiptNumber: plain.receiptNumber,
      transactionReference: plain.transactionReference || plain.transactionId,
      bookingId: plain.bookingId,
      bookingNumber: booking.bookingNumber,
      propertyTitle: property.propertyTitle || 'Property',
      propertyUuid: property.uuid || null,
      propertyType: property.propertyType || null,
      location: property.city || null,
      amount: formatCurrency(plain.amount),
      amountValue: Number(plain.amount),
      status: plain.status,
      displayStatus: mapPaymentDisplayStatus(plain.status),
      paymentMethod: plain.paymentMethod,
      paymentReference: plain.paymentReference,
      transactionId: plain.transactionId,
      paidAt: plain.paidAt,
      createdAt: plain.createdAt,
      canEdit: false,
      canDelete: false,
      canDownloadReceipt: plain.status === 'APPROVED' || plain.status === 'SUCCESS',
    };
  }

  async buildPaymentStats(bookingWhere) {
    const payments = await Payment.findAll({
      include: [{
        model: Booking,
        as: 'booking',
        where: bookingWhere,
        required: true,
        attributes: ['id'],
      }],
      attributes: ['status'],
    });
    const stats = { total: payments.length, success: 0, failed: 0, pending: 0 };
    payments.forEach((row) => {
      if (row.status === 'SUCCESS' || row.status === 'APPROVED') stats.success += 1;
      else if (row.status === 'FAILED' || row.status === 'REJECTED') stats.failed += 1;
      else stats.pending += 1;
    });
    return stats;
  }

  async listPayments(user, query = {}) {
    const { page, limit, offset } = parsePagination(query);
    const order = parseSort(query);
    const bookingWhere = this.bookingIncludeWhereForUser(user);
    const paymentWhere = {};

    if (query.status) {
      const statuses = paymentDbStatusesForFilter(query.status);
      if (statuses?.length) paymentWhere.status = { [Op.in]: statuses };
    }
    if (query.dateFrom || query.dateTo) {
      paymentWhere.createdAt = {};
      if (query.dateFrom) paymentWhere.createdAt[Op.gte] = new Date(query.dateFrom);
      if (query.dateTo) paymentWhere.createdAt[Op.lte] = new Date(`${query.dateTo}T23:59:59.999Z`);
    }

    const search = String(query.search || '').trim();
    const andClauses = [paymentWhere];
    if (search) {
      andClauses.push({
        [Op.or]: [
          { paymentReference: { [Op.iLike]: `%${search}%` } },
          { transactionId: { [Op.iLike]: `%${search}%` } },
          sequelize.where(sequelize.cast(sequelize.col('Payment.id'), 'varchar'), { [Op.iLike]: `%${search.replace(/^PAY-/i, '')}%` }),
          { '$booking.bookingNumber$': { [Op.iLike]: `%${search}%` } },
        ],
      });
    }
    const finalWhere = andClauses.length === 1 ? paymentWhere : { [Op.and]: andClauses };

    const [stats, { count, rows }] = await Promise.all([
      this.buildPaymentStats(bookingWhere),
      Payment.findAndCountAll({
        where: finalWhere,
        include: [{
          model: Booking,
          as: 'booking',
          where: bookingWhere,
          required: true,
        }, {
          model: User,
          as: 'submittedBy',
          attributes: ['id', 'name'],
          required: false,
        }],
        distinct: true,
        order: [['createdAt', order]],
        limit,
        offset,
      }),
    ]);

    const propertyMap = await this.loadPropertiesForBookings(rows.map((row) => row.booking).filter(Boolean));
    const sorted = [...rows].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const runningByBooking = new Map();
    let items = sorted.map((row) => {
      const plain = row.get ? row.get({ plain: true }) : row;
      const booking = plain.booking || {};
      const bookingKey = booking.id;
      const approved = ['APPROVED', 'SUCCESS'].includes(plain.status);
      const prev = runningByBooking.get(bookingKey) || 0;
      const runningBalance = approved ? Math.max(0, Number(booking.propertyPrice || 0) - (prev + Number(plain.amount || 0))) : prev;
      if (approved) runningByBooking.set(bookingKey, prev + Number(plain.amount || 0));
      const formatted = this.formatPayment(row, propertyMap, booking);
      return {
        ...formatted,
        runningBalance: formatCurrency(runningBalance),
        runningBalanceValue: runningBalance,
        pendingAmount: formatCurrency(Math.max(0, Number(booking.remainingBalance || 0))),
        pendingAmountValue: Number(booking.remainingBalance || 0),
        generatedBy: plain.submittedBy?.name || 'Customer',
        approvalStatus: formatted.displayStatus,
      };
    }).reverse();

    if (query.location) {
      const term = String(query.location).toLowerCase();
      items = items.filter((row) => row.location?.toLowerCase().includes(term));
    }
    if (query.propertyType) {
      const term = String(query.propertyType).toLowerCase();
      items = items.filter((row) => row.propertyType?.toLowerCase().includes(term));
    }

    return {
      items,
      stats,
      pagination: buildPaginationMeta(count, page, limit),
    };
  }

  async getPaymentDetail(user, paymentKey) {
    const bookingWhere = this.bookingIncludeWhereForUser(user);
    const where = {};
    if (/^\d+$/.test(String(paymentKey))) where.id = Number(paymentKey);
    else where.uuid = String(paymentKey);

    const payment = await Payment.findOne({
      where,
      include: [{
        model: Booking,
        as: 'booking',
        where: bookingWhere,
        required: true,
        include: [
          { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
          { model: Payment, as: 'payments' },
        ],
      }, {
        model: User,
        as: 'submittedBy',
        attributes: ['id', 'name'],
        required: false,
      }],
    });
    if (!payment) return null;

    const propertyMap = await this.loadPropertiesForBookings([payment.booking]);
    const formatted = this.formatPayment(payment, propertyMap);
    const plain = payment.get({ plain: true });
    const bookingPlain = payment.booking?.get ? payment.booking.get({ plain: true }) : payment.booking;
    const eligibility = bookingPlain
      ? buildEligibility(bookingPlain, propertyMap.get(bookingPlain.entityId), bookingPlain.payments || [plain])
      : null;

    return {
      ...formatted,
      timeline: buildPaymentTimeline(plain),
      bookingStatus: payment.booking?.status,
      bookingStatusLabel: bookingPlain ? mapBookingStatusLabel(bookingPlain.status, derivePaymentStatus([plain], bookingPlain)) : null,
      financialSummary: eligibility ? {
        propertyPrice: formatCurrency(eligibility.propertyPrice),
        totalPaid: formatCurrency(eligibility.totalPaid),
        remainingBalance: formatCurrency(eligibility.remainingBalance),
        progressPercent: eligibility.progressPercent,
      } : null,
      adminRemarks: plain.adminRemarks || null,
      approvedAt: plain.approvedAt,
      rejectedAt: plain.rejectedAt,
      generatedBy: plain.submittedBy?.name || 'Customer',
      assignee: payment.booking?.assignee ? {
        id: payment.booking.assignee.id,
        name: payment.booking.assignee.name,
        mobile: payment.booking.assignee.mobile,
        email: payment.booking.assignee.email,
      } : null,
    };
  }

  async listWishlist(user, query = {}) {
    return customerWishlistService.listForCustomer(user, query);
  }

  async getWishlistItem(user, id) {
    return customerWishlistService.getForCustomer(user, id);
  }

  async addWishlistItem(user, data) {
    return customerWishlistService.addForCustomer(user, data.propertyUuid, data.notes);
  }

  async syncWishlist(user, data) {
    return customerWishlistService.syncForCustomer(user, data.propertyUuids || []);
  }

  async updateWishlistItem(user, id, data) {
    return customerWishlistService.updateForCustomer(user, id, data);
  }

  async deleteWishlistItem(user, id) {
    return customerWishlistService.softDeleteForCustomer(user, id);
  }

  async listEnquiries(user, query = {}) {
    return propertyEnquiryService.listForCustomer(user, query);
  }

  async listSiteVisits(user, query = {}) {
    return propertyEnquiryService.listSiteVisitsForCustomer(user, query);
  }

  async getEnquiry(user, id) {
    return propertyEnquiryService.getEnquiryForCustomer(user, id);
  }

  async updateEnquiry(user, id, data) {
    return propertyEnquiryService.updateEnquiryForCustomer(user, id, data);
  }

  async deleteEnquiry(user, id) {
    return propertyEnquiryService.softDeleteEnquiryForCustomer(user, id);
  }

  async getSiteVisit(user, id) {
    return propertyEnquiryService.getSiteVisitForCustomer(user, id);
  }

  async updateSiteVisit(user, id, data) {
    return propertyEnquiryService.updateSiteVisitForCustomer(user, id, data);
  }

  async deleteSiteVisit(user, id) {
    return propertyEnquiryService.softDeleteSiteVisitForCustomer(user, id);
  }

  async listNotifications(user) {
    return appNotificationService.listNotifications(user, { limit: 100 });
  }

  async markNotificationRead(user, id) {
    return appNotificationService.markRead(user, id);
  }

  async markAllNotificationsRead(user) {
    return appNotificationService.markAllRead(user);
  }
}

module.exports = new CustomerPortalService();
