'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, User } = require('../models');
const paymentRepository = require('../repositories/paymentRepository');
const bookingRepository = require('../repositories/bookingRepository');
const bookingSettingRepository = require('../repositories/bookingSettingRepository');
const propertyRepository = require('../repositories/propertyRepository');
const appNotificationService = require('./appNotificationService');
const salesLifecycleService = require('./salesLifecycleService');
const salesCommissionService = require('./salesCommissionService');
const paymentEligibilityService = require('./paymentEligibilityService');
const paymentSyncService = require('./paymentSyncService');
const paymentReceiptService = require('./paymentReceiptService');
const { assignInstallmentNumbers } = require('./financialSummaryService');
const { ROLES } = require('../constants/hierarchy');
const {
  MANUAL_PAYMENT_METHODS,
  AUTO_APPROVE_METHODS,
} = require('../constants/booking');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function isApprovedStatus(status) {
  return status === 'APPROVED' || status === 'SUCCESS';
}

class InstallmentPaymentService {
  formatPayment(payment) {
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
      gatewayPayload: plain.gatewayPayload || {},
      submittedBy: plain.submittedBy || null,
      approvedBy: plain.approvedBy || null,
      rejectedBy: plain.rejectedBy || null,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  async loadPropertyForBooking(booking) {
    if (booking.entityType !== 'PROPERTY') return null;
    const property = await propertyRepository.findById(booking.entityId);
    if (!property) return null;
    return {
      id: property.id,
      uuid: property.uuid,
      code: property.propertyCode,
      title: property.propertyTitle,
      price: Number(property.price),
      city: property.city,
      state: property.state,
      locality: property.locality,
      status: property.status,
    };
  }

  async getPaymentSummary(bookingKey, user = null) {
    const booking = await this.resolveBooking(bookingKey);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (user && booking.customerUserId && booking.customerUserId !== user.id) {
      throw new Error('FORBIDDEN');
    }

    const payments = await paymentRepository.findByBookingId(booking.id);
    const property = await this.loadPropertyForBooking(booking);
    const eligibility = await paymentEligibilityService.evaluateBooking(booking, user);
    const propertyPrice = eligibility.propertyPrice;
    const totalPaid = eligibility.totalPaid;
    const remainingBalance = eligibility.remainingBalance;
    const reservationExpiresAt = booking.reservationExpiresAt || booking.expiresAt;

    const paymentHistory = payments.map((p) => this.formatPayment(p));
    const progressPercent = eligibility.progressPercent;

    return {
      booking: {
        id: booking.id,
        bookingNumber: booking.bookingNumber,
        status: booking.status,
        customerName: booking.customerName,
        mobile: booking.mobile,
        email: booking.email,
        propertyPrice,
        totalPaid,
        remainingBalance,
        reservationExpiresAt,
        expiresAt: booking.expiresAt,
        paidAt: booking.paidAt,
        canPay: eligibility.canPay,
        paymentEligibilityReason: eligibility.reason,
        bookingStatus: eligibility.bookingStatus,
        reservationStatus: eligibility.reservationStatus,
        paymentStatus: eligibility.paymentStatus,
        progressPercent,
        paymentProgress: progressPercent,
      },
      property,
      paymentHistory,
      paymentEligibility: {
        canPay: eligibility.canPay,
        reason: eligibility.reason,
        remainingAmount: eligibility.remainingAmount,
        bookingStatus: eligibility.bookingStatus,
        reservationStatus: eligibility.reservationStatus,
        paymentStatus: eligibility.paymentStatus,
      },
      totals: {
        propertyPrice,
        totalPaid,
        remainingBalance,
        progressPercent,
      },
    };
  }

  async resolveBooking(bookingKey) {
    if (!bookingKey) return null;
    if (/^\d+$/.test(String(bookingKey))) {
      return bookingRepository.findById(Number(bookingKey));
    }
    let booking = await bookingRepository.findByBookingNumber(bookingKey);
    if (!booking) booking = await bookingRepository.findByUuid(bookingKey);
    return booking;
  }

  validatePayAmount(amount, remainingBalance) {
    const parsed = roundMoney(amount);
    if (!parsed || parsed <= 0) throw new Error('INVALID_AMOUNT');
    if (parsed > roundMoney(remainingBalance)) throw new Error('AMOUNT_EXCEEDS_BALANCE');
    return parsed;
  }

  async createInstallmentPayment(payload, customerUser = null) {
    const booking = await this.resolveBooking(payload.bookingNumber || payload.bookingId);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (customerUser && booking.customerUserId !== customerUser.id) throw new Error('FORBIDDEN');

    const eligibility = await paymentEligibilityService.assertCanPay(booking, customerUser);
    const remainingBalance = eligibility.remainingAmount;
    const amount = this.validatePayAmount(payload.amount, remainingBalance);

    const paymentMethod = String(payload.paymentMethod || 'CASH').toUpperCase();
    if (!['RAZORPAY', 'CASH', 'BANK_TRANSFER', 'CHEQUE', 'SIMULATED'].includes(paymentMethod)) {
      throw new Error('INVALID_PAYMENT_METHOD');
    }

    if (MANUAL_PAYMENT_METHODS.includes(paymentMethod)) {
      if (!payload.transactionReference && !payload.paymentReference) {
        throw new Error('TRANSACTION_REFERENCE_REQUIRED');
      }
      if (['BANK_TRANSFER', 'CHEQUE'].includes(paymentMethod) && !payload.proofOfPaymentUrl) {
        throw new Error('PROOF_REQUIRED');
      }
    }

    const transaction = await sequelize.transaction();
    try {
      const paymentNumber = await paymentRepository.generatePaymentNumber(transaction);
      const paymentReference = payload.paymentReference || `REF-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      let status = 'PENDING_APPROVAL';
      let paidAt = null;
      let receiptNumber = null;
      let approvedByUserId = null;
      let approvedAt = null;

      if (AUTO_APPROVE_METHODS.includes(paymentMethod) && payload.autoApprove !== false) {
        if (paymentMethod === 'RAZORPAY' && !payload.razorpayPaymentId && !payload.simulate) {
          status = 'INITIATED';
        } else {
          status = 'APPROVED';
          paidAt = new Date();
          receiptNumber = await paymentRepository.generateReceiptNumber(transaction);
          approvedAt = new Date();
        }
      }

      const payment = await paymentRepository.create({
        bookingId: booking.id,
        paymentNumber,
        amount,
        currency: 'INR',
        paymentMethod,
        status,
        paymentReference,
        transactionReference: payload.transactionReference || payload.razorpayPaymentId || null,
        transactionId: payload.razorpayPaymentId || payload.transactionId || null,
        proofOfPaymentUrl: payload.proofOfPaymentUrl || null,
        receiptNumber,
        submittedByUserId: customerUser?.id || null,
        approvedByUserId,
        approvedAt,
        paidAt,
        gatewayPayload: payload.gatewayPayload || {},
      }, transaction);

      if (status === 'APPROVED') {
        await this.applyApprovedPayment(booking.id, payment.id, transaction);
      } else if (status === 'PENDING_APPROVAL') {
        const entity = await this.loadPropertyForBooking(booking);
        await paymentSyncService.syncPaymentSubmitted(booking, payment, entity, transaction);
      }

      await transaction.commit();

      const refreshed = await paymentRepository.findById(payment.id);
      return {
        payment: this.formatPayment(refreshed),
        summary: await this.getPaymentSummary(booking.bookingNumber),
        requiresApproval: status === 'PENDING_APPROVAL',
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async initiateRazorpay(payload, customerUser = null) {
    const booking = await this.resolveBooking(payload.bookingNumber || payload.bookingId);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (customerUser && booking.customerUserId !== customerUser.id) throw new Error('FORBIDDEN');

    const eligibility = await paymentEligibilityService.assertCanPay(booking, customerUser);
    const amount = this.validatePayAmount(payload.amount, eligibility.remainingAmount);
    const paymentNumber = await paymentRepository.generatePaymentNumber();
    const orderId = `order_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const payment = await paymentRepository.create({
      bookingId: booking.id,
      paymentNumber,
      amount,
      currency: 'INR',
      paymentMethod: 'RAZORPAY',
      status: 'INITIATED',
      paymentReference: orderId,
      submittedByUserId: customerUser?.id || null,
      gatewayPayload: {
        provider: process.env.RAZORPAY_KEY_ID ? 'RAZORPAY' : 'SIMULATED',
        orderId,
        amount: Math.round(amount * 100),
        currency: 'INR',
      },
    });

    return {
      payment: this.formatPayment(payment),
      gateway: {
        provider: process.env.RAZORPAY_KEY_ID ? 'RAZORPAY' : 'SIMULATED',
        keyId: process.env.RAZORPAY_KEY_ID || null,
        orderId,
        amount: roundMoney(amount),
        amountPaise: Math.round(amount * 100),
        currency: 'INR',
        paymentId: payment.id,
        paymentNumber: payment.paymentNumber,
      },
    };
  }

  async verifyRazorpay(payload, customerUser = null) {
    const payment = await paymentRepository.findById(payload.paymentId);
    if (!payment) throw new Error('PAYMENT_NOT_FOUND');
    const booking = await bookingRepository.findById(payment.bookingId);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (customerUser && booking.customerUserId !== customerUser.id) throw new Error('FORBIDDEN');
    if (isApprovedStatus(payment.status)) {
      return { payment: this.formatPayment(payment), summary: await this.getPaymentSummary(booking.bookingNumber) };
    }

    const transaction = await sequelize.transaction();
    try {
      const receiptNumber = payment.receiptNumber
        || await paymentRepository.generateReceiptNumber(transaction);
      const razorpayPaymentId = payload.razorpayPaymentId || payload.transactionId || `rzp_${Date.now()}`;

      await paymentRepository.updateById(payment.id, {
        status: 'APPROVED',
        transactionReference: razorpayPaymentId,
        transactionId: razorpayPaymentId,
        receiptNumber,
        paidAt: new Date(),
        approvedAt: new Date(),
        gatewayPayload: {
          ...(payment.gatewayPayload || {}),
          verifiedAt: new Date().toISOString(),
          razorpayPaymentId,
          razorpayOrderId: payload.razorpayOrderId || payment.paymentReference,
          razorpaySignature: payload.razorpaySignature || null,
        },
      }, transaction);

      await this.applyApprovedPayment(booking.id, payment.id, transaction);
      await transaction.commit();

      const refreshed = await paymentRepository.findById(payment.id);
      return {
        payment: this.formatPayment(refreshed),
        summary: await this.getPaymentSummary(booking.bookingNumber),
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async applyApprovedPayment(bookingId, paymentId, transaction) {
    const booking = await bookingRepository.findById(bookingId, transaction);
    const payment = await paymentRepository.findById(paymentId, { transaction });
    if (!booking || !payment) throw new Error('RECORD_NOT_FOUND');

    const totalPaid = await paymentRepository.sumApprovedByBookingId(bookingId, transaction);
    const propertyPrice = roundMoney(booking.propertyPrice || booking.totalAmount);
    const remainingBalance = roundMoney(Math.max(propertyPrice - totalPaid, 0));
    const settings = await bookingSettingRepository.getSettings();
    const reservationPercent = Number(settings.bookingAmountPercent) || 10;
    const minimumReservation = roundMoney((propertyPrice * reservationPercent) / 100);

    const updates = {
      totalPaid,
      remainingBalance,
      propertyPrice,
    };

    if (!booking.paidAt) updates.paidAt = payment.paidAt || new Date();

    let nextStatus = booking.status;
    let propertyStatus = null;

    if (totalPaid <= 0) {
      nextStatus = 'PAYMENT_PENDING';
    } else if (remainingBalance <= 0) {
      nextStatus = 'FULLY_PAID';
      propertyStatus = 'RESERVED';
    } else if (totalPaid >= minimumReservation) {
      nextStatus = 'PARTIALLY_PAID';
      propertyStatus = 'RESERVED';
      if (!booking.reservationExpiresAt && !booking.expiresAt) {
        const reservationExpiresAt = new Date();
        reservationExpiresAt.setDate(
          reservationExpiresAt.getDate() + Number(settings.bookingValidityDays || 15)
        );
        updates.reservationExpiresAt = reservationExpiresAt;
        updates.expiresAt = reservationExpiresAt;
      }
    } else {
      nextStatus = 'RESERVED';
      propertyStatus = 'RESERVED';
    }

    if (booking.status === 'PAYMENT_PENDING' && totalPaid > 0 && totalPaid < minimumReservation) {
      nextStatus = 'RESERVED';
      propertyStatus = 'RESERVED';
    }

    updates.status = nextStatus;
    await bookingRepository.updateById(bookingId, updates, transaction);

    if (booking.entityType === 'PROPERTY' && propertyStatus) {
      await propertyRepository.updateById(booking.entityId, { status: propertyStatus }, transaction);
    }

    const refreshedBooking = await bookingRepository.findById(bookingId, transaction);
    const refreshedPayment = await paymentRepository.findById(paymentId, { transaction });
    const entity = await this.loadPropertyForBooking(refreshedBooking);

    try {
      await salesLifecycleService.syncPaymentCompleted(refreshedBooking, refreshedPayment, entity);
    } catch {
      // non-blocking
    }

    try {
      await salesCommissionService.generateOnPaymentVerified(
        refreshedPayment,
        refreshedBooking,
        refreshedPayment.approvedByUserId,
        transaction
      );
    } catch {
      // non-blocking
    }

    await this.notifyPaymentApproved(refreshedBooking, refreshedPayment, entity, transaction);

    try {
      await paymentSyncService.syncPaymentApproved(refreshedBooking, refreshedPayment, entity, transaction);
    } catch {
      // Non-blocking workflow sync.
    }

    if (remainingBalance <= 0) {
      await this.notifyFullyPaid(refreshedBooking, entity, transaction);
    }

    return refreshedBooking;
  }

  async approvePayment(paymentId, adminUser, remarks = null) {
    const payment = await paymentRepository.findByIdWithDetails(paymentId);
    if (!payment) throw new Error('PAYMENT_NOT_FOUND');
    if (payment.status !== 'PENDING_APPROVAL') throw new Error('PAYMENT_NOT_PENDING');

    const transaction = await sequelize.transaction();
    try {
      const receiptNumber = await paymentRepository.generateReceiptNumber(transaction);
      await paymentRepository.updateById(payment.id, {
        status: 'APPROVED',
        receiptNumber,
        paidAt: new Date(),
        approvedAt: new Date(),
        approvedByUserId: adminUser.id,
        adminRemarks: remarks || payment.adminRemarks,
      }, transaction);

      await this.applyApprovedPayment(payment.bookingId, payment.id, transaction);
      await transaction.commit();

      return paymentRepository.findByIdWithDetails(payment.id);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async rejectPayment(paymentId, adminUser, remarks = null) {
    const payment = await paymentRepository.findByIdWithDetails(paymentId);
    if (!payment) throw new Error('PAYMENT_NOT_FOUND');
    if (payment.status !== 'PENDING_APPROVAL') throw new Error('PAYMENT_NOT_PENDING');

    await paymentRepository.updateById(payment.id, {
      status: 'REJECTED',
      rejectedAt: new Date(),
      rejectedByUserId: adminUser.id,
      adminRemarks: remarks || 'Payment rejected by admin.',
    });

    const booking = await bookingRepository.findById(payment.bookingId);
    const entity = booking ? await this.loadPropertyForBooking(booking) : null;

    if (booking?.customerUserId) {
      await appNotificationService.notify({
        eventType: 'PAYMENT_REJECTED',
        recipientUserId: booking.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: 'Payment Rejected',
        message: `Your payment ${payment.paymentNumber} of ₹${Number(payment.amount).toLocaleString('en-IN')} was rejected.${remarks ? ` Reason: ${remarks}` : ''}`,
        level: 'WARNING',
        priority: 'HIGH',
        entityType: 'PAYMENT',
        entityId: payment.id,
          metadata: {
            paymentNumber: payment.paymentNumber,
            bookingNumber: booking.bookingNumber,
            customerUserId: booking.customerUserId,
          },
      });
    }

    try {
      await paymentSyncService.syncPaymentRejected(booking, payment, entity, remarks);
    } catch {
      // Non-blocking workflow sync.
    }

    return paymentRepository.findByIdWithDetails(payment.id);
  }

  async formatPaymentListItem(row, installmentNumber = null) {
    const property = row.booking ? await this.loadPropertyForBooking(row.booking) : null;
    return {
      ...this.formatPayment(row),
      installmentNumber,
      booking: row.booking ? {
        id: row.booking.id,
        bookingNumber: row.booking.bookingNumber,
        status: row.booking.status,
        customerName: row.booking.customerName,
        mobile: row.booking.mobile,
        email: row.booking.email,
        propertyPrice: roundMoney(row.booking.propertyPrice),
        totalPaid: roundMoney(row.booking.totalPaid),
        remainingBalance: roundMoney(row.booking.remainingBalance),
        reservationExpiresAt: row.booking.reservationExpiresAt || row.booking.expiresAt,
        customer: row.booking.customer || null,
        assignee: row.booking.assignee || null,
      } : null,
      property,
    };
  }

  async buildInstallmentMap(bookingIds = []) {
    const uniqueIds = [...new Set(bookingIds.filter(Boolean))];
    const mapByBooking = new Map();

    await Promise.all(uniqueIds.map(async (bookingId) => {
      const payments = await paymentRepository.findByBookingId(bookingId);
      const sorted = payments.slice().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      mapByBooking.set(
        bookingId,
        new Map(sorted.map((payment, index) => [payment.id, index + 1]))
      );
    }));

    return mapByBooking;
  }

  async listAllPayments(query = {}) {
    const result = await paymentRepository.findAllAdmin(query);
    const installmentMaps = await this.buildInstallmentMap(result.rows.map((row) => row.bookingId));
    const items = [];

    for (const row of result.rows) {
      const installmentNumber = installmentMaps.get(row.bookingId)?.get(row.id) || null;
      items.push(await this.formatPaymentListItem(row, installmentNumber));
    }

    return { items, meta: result.meta };
  }

  async listReceipts(query = {}) {
    return this.listAllPayments({
      ...query,
      receiptsOnly: true,
    });
  }

  async listPendingApprovals(query = {}) {
    const result = await paymentRepository.findPendingApproval(query);
    const items = [];
    for (const row of result.rows) {
      const property = row.booking ? await this.loadPropertyForBooking(row.booking) : null;
      items.push({
        ...this.formatPayment(row),
        booking: row.booking ? {
          id: row.booking.id,
          bookingNumber: row.booking.bookingNumber,
          status: row.booking.status,
          customerName: row.booking.customerName,
          mobile: row.booking.mobile,
          email: row.booking.email,
          propertyPrice: roundMoney(row.booking.propertyPrice),
          totalPaid: roundMoney(row.booking.totalPaid),
          remainingBalance: roundMoney(row.booking.remainingBalance),
          reservationExpiresAt: row.booking.reservationExpiresAt || row.booking.expiresAt,
          customer: row.booking.customer || null,
          assignee: row.booking.assignee || null,
        } : null,
        property,
      });
    }
    return { items, meta: result.meta };
  }

  async getPaymentDetail(paymentId) {
    const payment = await paymentRepository.findByIdWithDetails(paymentId);
    if (!payment) return null;
    const property = payment.booking ? await this.loadPropertyForBooking(payment.booking) : null;
    const installmentMaps = payment.booking
      ? await this.buildInstallmentMap([payment.bookingId])
      : new Map();
    const installmentNumber = installmentMaps.get(payment.bookingId)?.get(payment.id) || null;
    return {
      ...this.formatPayment(payment),
      installmentNumber,
      booking: payment.booking ? {
        id: payment.booking.id,
        bookingNumber: payment.booking.bookingNumber,
        status: payment.booking.status,
        customerName: payment.booking.customerName,
        mobile: payment.booking.mobile,
        email: payment.booking.email,
        propertyPrice: roundMoney(payment.booking.propertyPrice),
        totalPaid: roundMoney(payment.booking.totalPaid),
        remainingBalance: roundMoney(payment.booking.remainingBalance),
        reservationExpiresAt: payment.booking.reservationExpiresAt || payment.booking.expiresAt,
        customer: payment.booking.customer || null,
        assignee: payment.booking.assignee || null,
      } : null,
      property,
    };
  }

  async extendReservation(bookingId, days, adminUser) {
    const booking = await bookingRepository.findById(bookingId);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (!['EXPIRED', 'PARTIALLY_PAID', 'RESERVED', 'PAYMENT_PENDING'].includes(booking.status)) {
      throw new Error('BOOKING_NOT_EXTENDABLE');
    }

    const baseDate = booking.reservationExpiresAt || booking.expiresAt || new Date();
    const nextExpiry = new Date(baseDate);
    nextExpiry.setDate(nextExpiry.getDate() + Number(days || 7));

    await bookingRepository.updateById(bookingId, {
      reservationExpiresAt: nextExpiry,
      expiresAt: nextExpiry,
      status: booking.status === 'EXPIRED' ? 'PARTIALLY_PAID' : booking.status,
    });

    if (booking.entityType === 'PROPERTY' && booking.status === 'EXPIRED') {
      await propertyRepository.updateById(booking.entityId, { status: 'RESERVED' });
    }

    return bookingRepository.findById(bookingId);
  }

  async cancelBooking(bookingId, adminUser, reason = null) {
    const booking = await bookingRepository.findById(bookingId);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');

    const transaction = await sequelize.transaction();
    try {
      await bookingRepository.updateById(bookingId, { status: 'CANCELLED' }, transaction);
      if (booking.entityType === 'PROPERTY') {
        await propertyRepository.updateById(booking.entityId, { status: 'AVAILABLE' }, transaction);
      }
      await transaction.commit();
      return bookingRepository.findById(bookingId);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async markRegistrationPending(bookingId) {
    const booking = await bookingRepository.findById(bookingId);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (booking.status !== 'FULLY_PAID') throw new Error('BOOKING_NOT_FULLY_PAID');
    await bookingRepository.updateById(bookingId, { status: 'REGISTRATION_PENDING' });
    return bookingRepository.findById(bookingId);
  }

  async markCompleted(bookingId) {
    const booking = await bookingRepository.findById(bookingId);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (!['FULLY_PAID', 'REGISTRATION_PENDING'].includes(booking.status)) {
      throw new Error('INVALID_STATUS_TRANSITION');
    }

    const transaction = await sequelize.transaction();
    try {
      await bookingRepository.updateById(bookingId, { status: 'COMPLETED' }, transaction);
      if (booking.entityType === 'PROPERTY') {
        await propertyRepository.updateById(booking.entityId, { status: 'SOLD' }, transaction);
      }
      await transaction.commit();
      const completed = await bookingRepository.findById(bookingId);
      try {
        await salesLifecycleService.syncBookingCompleted(completed, null, {
          remarks: 'Booking marked completed by admin.',
        });
      } catch {
        // Non-blocking lifecycle sync.
      }
      return completed;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async notifyPaymentApproved(booking, payment, entity, transaction) {
    const amountLabel = `₹${Number(payment.amount).toLocaleString('en-IN')}`;
    if (booking.customerUserId) {
      await appNotificationService.notify({
        eventType: 'PAYMENT_RECEIVED',
        recipientUserId: booking.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: 'Payment Approved',
        message: `Your payment ${payment.paymentNumber} of ${amountLabel} has been approved.${payment.receiptNumber ? ` Receipt: ${payment.receiptNumber}` : ''}`,
        level: 'SUCCESS',
        priority: 'HIGH',
        entityType: 'PAYMENT',
        entityId: payment.id,
        metadata: {
          paymentNumber: payment.paymentNumber,
          receiptNumber: payment.receiptNumber,
          bookingNumber: booking.bookingNumber,
          bookingId: booking.id,
          bookingUuid: booking.uuid,
          customerUserId: booking.customerUserId,
        },
      }, transaction);
    }
    if (booking.assigneeUserId) {
      const assignee = await User.findByPk(booking.assigneeUserId, { transaction });
      if (assignee) {
        await appNotificationService.notify({
          eventType: 'PAYMENT_RECEIVED',
          recipientUserId: assignee.id,
          recipientRole: assignee.role,
          title: 'Customer Payment Approved',
          message: `${booking.customerName} paid ${amountLabel} for booking ${booking.bookingNumber}.`,
          level: 'INFO',
          priority: 'HIGH',
          entityType: 'PAYMENT',
          entityId: payment.id,
          metadata: {
            paymentNumber: payment.paymentNumber,
            bookingNumber: booking.bookingNumber,
            bookingId: booking.id,
            bookingUuid: booking.uuid,
            customerUserId: booking.customerUserId,
            paymentId: payment.id,
          },
        }, transaction);
      }
    }
  }

  async getPaymentReceipt(paymentId, user = null) {
    const payment = await paymentRepository.findByIdWithDetails(paymentId);
    if (!payment) throw new Error('PAYMENT_NOT_FOUND');
    const booking = payment.booking;
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (user && booking.customerUserId && booking.customerUserId !== user.id) {
      throw new Error('FORBIDDEN');
    }
    if (!isApprovedStatus(payment.status)) throw new Error('RECEIPT_NOT_AVAILABLE');

    const property = await this.loadPropertyForBooking(booking);
    const plainPayment = payment.get ? payment.get({ plain: true }) : payment;
    const plainBooking = booking.get ? booking.get({ plain: true }) : booking;
    const isFinalReceipt = roundMoney(plainBooking.remainingBalance) <= 0;

    const receiptPayload = {
      text: paymentReceiptService.buildReceiptText(plainPayment, plainBooking, property),
      html: paymentReceiptService.buildReceiptHtml(plainPayment, plainBooking, property, { isFinalReceipt }),
      filename: `${payment.receiptNumber || payment.paymentNumber}-receipt.html`,
      receiptNumber: payment.receiptNumber,
      paymentNumber: payment.paymentNumber,
      isFinalReceipt,
    };

    if (isFinalReceipt) {
      receiptPayload.nocHtml = paymentReceiptService.buildNocHtml(plainBooking, property);
    }

    return receiptPayload;
  }

  buildReceiptText(payment, booking, property = null) {
    return paymentReceiptService.buildReceiptText(payment, booking, property);
  }

  async notifyFullyPaid(booking, entity, transaction) {
    if (booking.customerUserId) {
      await appNotificationService.notify({
        eventType: 'BOOKING_FULLY_PAID',
        recipientUserId: booking.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: 'Booking Fully Paid',
        message: `Congratulations! Your booking ${booking.bookingNumber} for ${entity?.title || 'the property'} is fully paid. Legal documents and registration are now enabled.`,
        level: 'SUCCESS',
        priority: 'HIGH',
        entityType: 'BOOKING',
        entityId: booking.id,
        metadata: { bookingNumber: booking.bookingNumber },
      }, transaction);
    }
  }
}

module.exports = new InstallmentPaymentService();
