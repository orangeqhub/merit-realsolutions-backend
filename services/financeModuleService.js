'use strict';

const { Op } = require('sequelize');
const {
  Booking,
  BookingInstallment,
  PlotRegistration,
  Payment,
  User,
  SaleLegalDocument,
  PlotInventoryPlot,
} = require('../models');
const {
  REGISTRATION_STATUSES,
  REGISTRATION_STATUS_LABELS,
  INSTALLMENT_STATUSES,
  RECEIPT_TYPES,
  FINANCE_DOCUMENT_TYPES,
  FINANCE_AUDIT_ACTIONS,
} = require('../constants/finance');
const { ROLES, SALES_ROLES, AGENT_ROLES } = require('../constants/hierarchy');
const auditLogService = require('./auditLogService');
const appNotificationService = require('./appNotificationService');
const financialSummaryService = require('./financialSummaryService');
const paymentReceiptService = require('./paymentReceiptService');
const saleLegalDocumentService = require('./saleLegalDocumentService');
const plotPaymentService = require('./plotSalesEngine/paymentService');
const plotBookingService = require('./plotSalesEngine/bookingService');
const plotLifecycleService = require('./plotSalesEngine/plotLifecycleService');
const timelineService = require('./plotSalesEngine/timelineService');
const salesCommissionService = require('./salesCommissionService');
const { PLOT_STATUS, TIMELINE_EVENTS } = require('./plotSalesEngine/constants');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function startOfDay(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function monthKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function parseComments(comments) {
  if (!comments) return {};
  try {
    return typeof comments === 'string' ? JSON.parse(comments) : comments;
  } catch {
    return {};
  }
}

class FinanceModuleService {
  /** Canonical payment engines — used by M5 verification. */
  get paymentEngine() {
    return require('./payment/paymentEngine');
  }

  get receiptEngine() {
    return require('./payment/receiptInstallmentEngine');
  }

  get runtime() {
    return require('./payment/paymentRuntime');
  }

  async writeAudit({ actor, action, entityType, entityId, changes = {}, userId = null }) {
    try {
      await auditLogService.log({
        userId: userId || actor?.id || entityId,
        actorId: actor?.id || null,
        action,
        entityType,
        entityId,
        changes,
      });
    } catch {
      // Non-blocking
    }
  }

  assertCanAccessBooking(actor, booking) {
    if (!actor) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    if (actor.role === ROLES.ADMIN) return true;
    if (actor.role === ROLES.CUSTOMER) {
      if (booking.customerUserId !== actor.id) {
        const error = new Error('FORBIDDEN');
        error.status = 403;
        throw error;
      }
      return true;
    }
    if ([...SALES_ROLES, ...AGENT_ROLES].includes(actor.role)) {
      if (booking.assigneeUserId !== actor.id) {
        const error = new Error('FORBIDDEN');
        error.status = 403;
        throw error;
      }
      return true;
    }
    const error = new Error('FORBIDDEN');
    error.status = 403;
    throw error;
  }

  assertCanMutateFinance(actor) {
    if (actor?.role === ROLES.ADMIN || SALES_ROLES.includes(actor?.role)) return true;
    const error = new Error('FORBIDDEN');
    error.status = 403;
    throw error;
  }

  scopeBookingWhere(actor, extra = {}) {
    const where = { ...extra };
    if (actor?.role === ROLES.ADMIN) return where;
    if (actor?.role === ROLES.CUSTOMER) {
      where.customerUserId = actor.id;
      return where;
    }
    if ([...SALES_ROLES, ...AGENT_ROLES].includes(actor?.role)) {
      where.assigneeUserId = actor.id;
      return where;
    }
    where.id = 0;
    return where;
  }

  async nextRegistrationNumber(transaction) {
    const last = await PlotRegistration.findOne({
      order: [['id', 'DESC']],
      paranoid: false,
      transaction,
    });
    const next = (last?.id || 0) + 1;
    return `REG-${String(next).padStart(5, '0')}`;
  }

  async resolvePlotContext(booking) {
    if (booking.entityType !== 'PLOT') {
      const meta = parseComments(booking.comments);
      return {
        plotRef: meta.plotRef || null,
        plotNumber: meta.plotNumber || null,
        ventureRef: meta.ventureRef || null,
        ventureName: meta.ventureName || null,
        layoutRef: meta.layoutRef || null,
        layoutName: meta.layoutName || null,
      };
    }
    const plot = await PlotInventoryPlot.findByPk(booking.entityId).catch(() => null);
    if (!plot) {
      const meta = parseComments(booking.comments);
      return {
        plotRef: meta.plotRef || null,
        plotNumber: meta.plotNumber || null,
        ventureRef: meta.ventureRef || null,
        ventureName: meta.ventureName || null,
        layoutRef: meta.layoutRef || null,
        layoutName: meta.layoutName || null,
      };
    }
    const plain = plot.get({ plain: true });
    return {
      plotRef: plain.plotRef,
      plotNumber: plain.plotNumber,
      ventureRef: plain.ventureRef,
      ventureName: plain.ventureName,
      layoutRef: plain.layoutRef,
      layoutName: plain.layoutName,
    };
  }

  formatRegistration(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    return {
      id: plain.id,
      uuid: plain.uuid,
      registrationNumber: plain.registrationNumber,
      bookingId: plain.bookingId,
      bookingNumber: plain.booking?.bookingNumber || null,
      customerUserId: plain.customerUserId,
      customer: plain.customerName,
      mobile: plain.mobile,
      venture: plain.ventureName || plain.ventureRef || '—',
      layout: plain.layoutName || plain.layoutRef || '—',
      plotNumber: plain.plotNumber || plain.plotRef || '—',
      registrationDate: plain.registrationDate,
      scheduledAt: plain.scheduledAt,
      registrationOffice: plain.registrationOffice,
      registrationExecutive: plain.executive
        ? { id: plain.executive.id, name: plain.executive.name }
        : null,
      executiveUserId: plain.executiveUserId,
      registrationCharges: roundMoney(plain.registrationCharges),
      stampDuty: roundMoney(plain.stampDuty),
      status: plain.status,
      statusLabel: REGISTRATION_STATUS_LABELS[plain.status] || plain.status,
      remarks: plain.remarks,
      metadata: plain.metadata || {},
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  formatInstallment(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    const amount = roundMoney(plain.amount);
    const paidAmount = roundMoney(plain.paidAmount);
    let status = plain.status;
    if (!['CANCELLED', 'PAID'].includes(status) && plain.dueDate) {
      const due = new Date(plain.dueDate);
      if (paidAmount <= 0 && due < startOfDay()) status = 'OVERDUE';
      else if (paidAmount > 0 && paidAmount < amount) status = 'PARTIAL';
      else if (paidAmount >= amount && amount > 0) status = 'PAID';
    }
    return {
      id: plain.id,
      uuid: plain.uuid,
      bookingId: plain.bookingId,
      installmentNumber: plain.installmentNumber,
      dueDate: plain.dueDate,
      amount,
      paidAmount,
      pendingAmount: roundMoney(Math.max(0, amount - paidAmount)),
      paidDate: plain.paidDate,
      paymentMethod: plain.paymentMethod,
      receiptNumber: plain.receiptNumber,
      paymentId: plain.paymentId,
      status,
      remarks: plain.remarks,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  async ensureRegistrationForBooking(booking, actor = null, transaction = null) {
    const existing = await PlotRegistration.findOne({
      where: { bookingId: booking.id },
      transaction,
    });
    if (existing) return existing;

    const plot = await this.resolvePlotContext(booking);
    const registrationNumber = await this.nextRegistrationNumber(transaction);
    return PlotRegistration.create({
      registrationNumber,
      bookingId: booking.id,
      customerUserId: booking.customerUserId,
      customerName: booking.customerName,
      mobile: booking.mobile,
      ventureRef: plot.ventureRef,
      ventureName: plot.ventureName,
      layoutRef: plot.layoutRef,
      layoutName: plot.layoutName,
      plotRef: plot.plotRef,
      plotNumber: plot.plotNumber,
      registrationCharges: booking.registrationCharges || 0,
      stampDuty: booking.stampDuty || 0,
      status: 'PENDING',
      createdByUserId: actor?.id || null,
      updatedByUserId: actor?.id || null,
    }, { transaction });
  }

  async ensureInstallmentSchedule(booking, paymentPlan = [], actor = null, transaction = null) {
    const receiptInstallmentEngine = require('./payment/receiptInstallmentEngine');
    const { InstallmentSchedule } = require('../models');

    const existingLegacy = await BookingInstallment.count({
      where: { bookingId: booking.id },
      transaction,
    });
    if (existingLegacy > 0) {
      return BookingInstallment.findAll({
        where: { bookingId: booking.id },
        order: [['installmentNumber', 'ASC']],
        transaction,
      });
    }

    const existingCanonical = await InstallmentSchedule.findOne({
      where: { bookingId: booking.id, isDeleted: false },
      transaction,
    });
    if (existingCanonical) {
      return BookingInstallment.findAll({
        where: { bookingId: booking.id },
        order: [['installmentNumber', 'ASC']],
        transaction,
      });
    }

    let plan = Array.isArray(paymentPlan) ? paymentPlan.filter(Boolean) : [];
    if (!plan.length) {
      const meta = parseComments(booking.comments);
      plan = Array.isArray(meta.paymentPlan) ? meta.paymentPlan : [];
    }

    if (!plan.length) {
      const agreement = roundMoney(booking.propertyPrice);
      const advance = roundMoney(booking.totalPaid);
      const balance = roundMoney(Math.max(0, agreement - advance));
      if (balance > 0) {
        plan = [{
          installmentNumber: 1,
          amount: balance,
          dueDate: addDays(new Date(), 30).toISOString().slice(0, 10),
        }];
      }
    }

    if (!plan.length) {
      return [];
    }

    const totalAmount = roundMoney(
      plan.reduce((sum, item) => sum + Number(item.amount || item.installmentAmount || 0), 0)
    );

    await receiptInstallmentEngine.createSchedule({
      bookingId: booking.id,
      totalAmount: totalAmount || roundMoney(booking.propertyPrice || 0),
      currency: 'INR',
      dualWriteLegacy: true,
      lines: plan.map((item, index) => ({
        installmentNumber: item.installmentNumber || index + 1,
        dueDate: item.dueDate || null,
        expectedAmount: roundMoney(item.amount || item.installmentAmount || 0),
        allocationType: item.allocationType
          || (index === 0 && Number(item.amount) === Number(booking.totalPaid) ? 'ADVANCE' : 'INSTALLMENT'),
      })),
      metadata: { source: 'financeModuleService.ensureInstallmentSchedule' },
    }, {
      actorUserId: actor?.id || null,
      transaction,
    });

    const rows = await BookingInstallment.findAll({
      where: { bookingId: booking.id },
      order: [['installmentNumber', 'ASC']],
      transaction,
    });

    if (rows.length) {
      await this.writeAudit({
        actor,
        action: FINANCE_AUDIT_ACTIONS.INSTALLMENT_SCHEDULED,
        entityType: 'BOOKING',
        entityId: booking.id,
        changes: { count: rows.length },
        userId: booking.customerUserId,
      });
    }

    return rows;
  }

  async onBookingCreated(booking, { paymentPlan = [], actor = null, transaction = null } = {}) {
    await this.ensureInstallmentSchedule(booking, paymentPlan, actor, transaction);
    await this.ensureRegistrationForBooking(booking, actor, transaction);
  }

  async listRegistrations(actor, query = {}) {
    const bookingWhere = this.scopeBookingWhere(actor);
    const where = {};
    if (query.status) where.status = query.status;
    if (query.search) {
      const term = `%${query.search}%`;
      where[Op.or] = [
        { registrationNumber: { [Op.iLike]: term } },
        { customerName: { [Op.iLike]: term } },
        { plotNumber: { [Op.iLike]: term } },
        { plotRef: { [Op.iLike]: term } },
        { ventureName: { [Op.iLike]: term } },
      ];
    }

    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize || query.limit) || 20));

    const { rows, count } = await PlotRegistration.findAndCountAll({
      where,
      include: [
        {
          model: Booking,
          as: 'booking',
          required: true,
          where: bookingWhere,
          attributes: ['id', 'bookingNumber', 'assigneeUserId', 'customerUserId', 'status'],
        },
        { model: User, as: 'executive', attributes: ['id', 'name', 'mobile'] },
      ],
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      items: rows.map((row) => this.formatRegistration(row)),
      meta: {
        total: count,
        page,
        pageSize,
        totalPages: Math.ceil(count / pageSize) || 1,
      },
    };
  }

  async getRegistration(actor, id) {
    const row = await PlotRegistration.findByPk(id, {
      include: [
        { model: Booking, as: 'booking' },
        { model: User, as: 'executive', attributes: ['id', 'name', 'mobile', 'email'] },
      ],
    });
    if (!row) {
      const error = new Error('REGISTRATION_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, row.booking);
    const documents = await saleLegalDocumentService.list({ bookingId: row.bookingId }, actor);
    return {
      ...this.formatRegistration(row),
      documents,
      audit: await this.listEntityAudit('REGISTRATION', row.id),
    };
  }

  async scheduleRegistration(actor, id, payload = {}) {
    this.assertCanMutateFinance(actor);
    const row = await PlotRegistration.findByPk(id, { include: [{ model: Booking, as: 'booking' }] });
    if (!row) {
      const error = new Error('REGISTRATION_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, row.booking);

    await row.update({
      status: 'SCHEDULED',
      scheduledAt: payload.scheduledAt || payload.registrationDate || new Date(),
      registrationDate: payload.registrationDate || row.registrationDate,
      registrationOffice: payload.registrationOffice || row.registrationOffice,
      remarks: payload.remarks || row.remarks,
      updatedByUserId: actor.id,
    });

    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.REGISTRATION_SCHEDULED,
      entityType: 'REGISTRATION',
      entityId: row.id,
      changes: payload,
      userId: row.customerUserId,
    });

    await this.notifyRegistrationEvent(row, 'REGISTRATION_SCHEDULED', 'Registration Scheduled', `Registration ${row.registrationNumber} has been scheduled.`);
    return this.getRegistration(actor, row.id);
  }

  async assignExecutive(actor, id, executiveUserId) {
    this.assertCanMutateFinance(actor);
    const row = await PlotRegistration.findByPk(id, { include: [{ model: Booking, as: 'booking' }] });
    if (!row) {
      const error = new Error('REGISTRATION_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, row.booking);

    const executive = await User.findByPk(executiveUserId);
    if (!executive || ![ROLES.ADMIN, ...SALES_ROLES].includes(executive.role)) {
      const error = new Error('INVALID_EXECUTIVE');
      error.status = 400;
      throw error;
    }

    await row.update({
      executiveUserId: executive.id,
      updatedByUserId: actor.id,
      status: row.status === 'PENDING' ? 'DOCUMENTS_PENDING' : row.status,
    });

    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.REGISTRATION_EXECUTIVE_ASSIGNED,
      entityType: 'REGISTRATION',
      entityId: row.id,
      changes: { executiveUserId: executive.id },
      userId: row.customerUserId,
    });

    return this.getRegistration(actor, row.id);
  }

  async updateRegistrationStatus(actor, id, status, remarks = null) {
    this.assertCanMutateFinance(actor);
    if (!REGISTRATION_STATUSES.includes(status)) {
      const error = new Error('INVALID_STATUS');
      error.status = 400;
      throw error;
    }
    const row = await PlotRegistration.findByPk(id, { include: [{ model: Booking, as: 'booking' }] });
    if (!row) {
      const error = new Error('REGISTRATION_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, row.booking);

    await row.update({
      status,
      remarks: remarks != null ? remarks : row.remarks,
      updatedByUserId: actor.id,
      registrationDate: ['REGISTERED', 'COMPLETED'].includes(status)
        ? (row.registrationDate || new Date().toISOString().slice(0, 10))
        : row.registrationDate,
    });

    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.REGISTRATION_STATUS_UPDATED,
      entityType: 'REGISTRATION',
      entityId: row.id,
      changes: { status, remarks },
      userId: row.customerUserId,
    });

    if (status === 'REGISTERED' || status === 'COMPLETED') {
      await this.notifyRegistrationEvent(row, 'REGISTRATION_COMPLETED', 'Registration Completed', `Registration ${row.registrationNumber} is ${status.toLowerCase()}.`);
    }

    return this.getRegistration(actor, row.id);
  }

  async markRegistered(actor, id, payload = {}) {
    const result = await this.updateRegistrationStatus(actor, id, 'REGISTERED', payload.remarks);
    const row = await PlotRegistration.findByPk(id, { include: [{ model: Booking, as: 'booking' }] });
    if (row?.booking?.entityType === 'PLOT') {
      try {
        await plotLifecycleService.updatePlotStatus({
          plotId: row.booking.entityId,
          toStatus: PLOT_STATUS.REGISTERED,
          actorUserId: actor.id,
          bookingId: row.bookingId,
          reason: 'Registration marked registered',
        });
      } catch {
        // Plot may already be at a later lifecycle stage.
      }
      await timelineService.record({
        plotId: row.booking.entityId,
        plotRef: row.plotRef,
        eventType: TIMELINE_EVENTS.REGISTERED,
        title: 'Plot Registered',
        description: `Registration ${row.registrationNumber} marked registered.`,
        bookingId: row.bookingId,
        actorUserId: actor.id,
      }).catch(() => null);
    }
    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.MARKED_REGISTERED,
      entityType: 'REGISTRATION',
      entityId: id,
      userId: row?.customerUserId,
    });
    return result;
  }

  async markSold(actor, id, payload = {}) {
    this.assertCanMutateFinance(actor);
    const row = await PlotRegistration.findByPk(id, { include: [{ model: Booking, as: 'booking' }] });
    if (!row) {
      const error = new Error('REGISTRATION_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, row.booking);

    await row.update({
      status: 'COMPLETED',
      registrationDate: row.registrationDate || new Date().toISOString().slice(0, 10),
      remarks: payload.remarks || row.remarks,
      updatedByUserId: actor.id,
    });

    if (row.booking.entityType === 'PLOT') {
      await plotBookingService.updatePlotBookingStatus(row.bookingId, 'SOLD', actor);
    } else {
      await row.booking.update({ status: 'SOLD' });
    }

    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.MARKED_SOLD,
      entityType: 'REGISTRATION',
      entityId: row.id,
      changes: { bookingId: row.bookingId },
      userId: row.customerUserId,
    });

    await this.notifyRegistrationEvent(row, 'REGISTRATION_COMPLETED', 'Plot Marked Sold', `Booking ${row.booking.bookingNumber} marked sold after registration.`);
    return this.getRegistration(actor, row.id);
  }

  async uploadRegistrationDocument(actor, registrationId, payload = {}) {
    this.assertCanMutateFinance(actor);
    const row = await PlotRegistration.findByPk(registrationId, {
      include: [{ model: Booking, as: 'booking' }],
    });
    if (!row) {
      const error = new Error('REGISTRATION_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, row.booking);

    const documentType = payload.documentType || 'REGISTRATION';
    if (!FINANCE_DOCUMENT_TYPES.includes(documentType)) {
      const error = new Error('INVALID_DOCUMENT_TYPE');
      error.status = 400;
      throw error;
    }

    const previous = await SaleLegalDocument.findOne({
      where: {
        bookingId: row.bookingId,
        documentType,
        deletedAt: null,
      },
      order: [['version', 'DESC']],
    });

    const created = await saleLegalDocumentService.create(actor, {
      bookingId: row.bookingId,
      customerUserId: row.customerUserId,
      documentType,
      title: payload.title || `${documentType.replace(/_/g, ' ')}`,
      fileUrl: payload.fileUrl,
      fileName: payload.fileName,
      visibleToCustomer: payload.visibleToCustomer !== false,
    });

    if (previous) {
      await SaleLegalDocument.update(
        { previousDocumentId: previous.id, version: Number(previous.version || 1) + 1 },
        { where: { id: created.id } }
      );
    }

    if (row.status === 'PENDING') {
      await row.update({ status: 'DOCUMENTS_PENDING', updatedByUserId: actor.id });
    }

    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.DOCUMENT_UPLOADED,
      entityType: 'REGISTRATION',
      entityId: row.id,
      changes: { documentId: created.id, documentType },
      userId: row.customerUserId,
    });

    return {
      document: created,
      registration: await this.getRegistration(actor, row.id),
    };
  }

  async listDocumentVersions(actor, bookingId, documentType) {
    const booking = await Booking.findByPk(bookingId);
    if (!booking) {
      const error = new Error('BOOKING_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, booking);
    const rows = await SaleLegalDocument.findAll({
      where: { bookingId, documentType },
      order: [['version', 'DESC'], ['createdAt', 'DESC']],
      paranoid: false,
    });
    return rows.map((row) => saleLegalDocumentService.formatRow(row, actor)).filter(Boolean);
  }

  async getLedger(actor, bookingId) {
    const booking = await Booking.findByPk(bookingId);
    if (!booking) {
      const error = new Error('BOOKING_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, booking);

    const [payments, installments, registration, plotLedger] = await Promise.all([
      Payment.findAll({
        where: { bookingId },
        order: [['createdAt', 'ASC']],
      }),
      BookingInstallment.findAll({
        where: { bookingId },
        order: [['installmentNumber', 'ASC']],
      }),
      PlotRegistration.findOne({ where: { bookingId } }),
      booking.entityType === 'PLOT'
        ? plotPaymentService.getLedger(bookingId).catch(() => null)
        : Promise.resolve(null),
    ]);

    const approved = payments.filter((p) => ['APPROVED', 'SUCCESS'].includes(p.status));
    const advancePaid = approved
      .filter((p) => (p.receiptType || p.metadata?.type) === 'ADVANCE' || p.metadata?.type === 'ADVANCE')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const installmentPaid = installments.reduce((sum, row) => sum + Number(row.paidAmount || 0), 0);
    const pendingInstallments = installments
      .filter((row) => !['PAID', 'CANCELLED'].includes(row.status))
      .reduce((sum, row) => sum + Number(row.pendingAmount || row.amount || 0), 0);

    const agreementValue = roundMoney(booking.propertyPrice);
    const gst = roundMoney(booking.gstAmount);
    const discount = roundMoney(booking.discountAmount);
    const otherCharges = roundMoney(booking.otherCharges);
    const lateFee = roundMoney(booking.lateFeeAmount);
    const registrationCharges = roundMoney(registration?.registrationCharges || booking.registrationCharges || 0);
    const stampDuty = roundMoney(registration?.stampDuty || booking.stampDuty || 0);
    const totalPaid = roundMoney(booking.totalPaid || approved.reduce((s, p) => s + Number(p.amount || 0), 0));
    const outstanding = roundMoney(Math.max(0, booking.remainingBalance ?? (agreementValue + gst + otherCharges + lateFee + registrationCharges + stampDuty - discount - totalPaid)));
    const completionPct = agreementValue > 0
      ? roundMoney(Math.min(100, (totalPaid / agreementValue) * 100))
      : 0;

    const transactions = [
      ...payments.map((payment) => {
        const plain = payment.get({ plain: true });
        return {
          id: `pay-${plain.id}`,
          type: 'PAYMENT',
          title: plain.receiptType || plain.metadata?.type || 'Payment',
          amount: roundMoney(plain.amount),
          status: plain.status,
          paymentMethod: plain.paymentMethod,
          receiptNumber: plain.receiptNumber,
          reference: plain.paymentReference || plain.transactionReference,
          date: plain.paidAt || plain.createdAt,
          createdAt: plain.createdAt,
        };
      }),
      ...installments.map((item) => {
        const formatted = this.formatInstallment(item);
        return {
          id: `inst-${formatted.id}`,
          type: 'INSTALLMENT',
          title: `Installment #${formatted.installmentNumber}`,
          amount: formatted.amount,
          status: formatted.status,
          paymentMethod: formatted.paymentMethod,
          receiptNumber: formatted.receiptNumber,
          reference: null,
          date: formatted.paidDate || formatted.dueDate,
          createdAt: formatted.createdAt,
        };
      }),
    ].sort((a, b) => new Date(a.date || a.createdAt) - new Date(b.date || b.createdAt));

    return {
      booking: {
        id: booking.id,
        bookingNumber: booking.bookingNumber,
        customerName: booking.customerName,
        mobile: booking.mobile,
        status: booking.status,
      },
      plot: await this.resolvePlotContext(booking),
      summary: {
        agreementValue,
        advancePaid: roundMoney(advancePaid || (plotLedger ? 0 : 0) || Math.min(totalPaid, agreementValue)),
        installmentsPaid: roundMoney(installmentPaid),
        pendingInstallments: roundMoney(pendingInstallments),
        registrationCharges,
        stampDuty,
        gst,
        discount,
        otherCharges,
        lateFee,
        totalPaid,
        outstandingBalance: outstanding,
        paymentCompletionPct: completionPct,
      },
      installments: installments.map((row) => this.formatInstallment(row)),
      transactions,
      registration: registration ? this.formatRegistration(registration) : null,
      plotLedger,
      canEdit: actor.role === ROLES.ADMIN || SALES_ROLES.includes(actor.role),
    };
  }

  async listInstallments(actor, query = {}) {
    const bookingWhere = this.scopeBookingWhere(actor);
    const where = {};
    if (query.status) where.status = query.status;
    if (query.bookingId) where.bookingId = query.bookingId;

    const rows = await BookingInstallment.findAll({
      where,
      include: [{
        model: Booking,
        as: 'booking',
        required: true,
        where: bookingWhere,
        attributes: ['id', 'bookingNumber', 'customerName', 'mobile', 'assigneeUserId', 'customerUserId'],
      }],
      order: [['dueDate', 'ASC'], ['installmentNumber', 'ASC']],
      limit: Math.min(200, Number(query.limit) || 100),
    });

    return {
      items: rows.map((row) => ({
        ...this.formatInstallment(row),
        bookingNumber: row.booking?.bookingNumber,
        customerName: row.booking?.customerName,
        mobile: row.booking?.mobile,
      })),
    };
  }

  async recordInstallmentPayment(actor, installmentId, payload = {}) {
    this.assertCanMutateFinance(actor);
    const paymentRuntime = require('./payment/paymentRuntime');
    const installment = await BookingInstallment.findByPk(installmentId, {
      include: [{ model: Booking, as: 'booking' }],
    });
    if (!installment) {
      const error = new Error('INSTALLMENT_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, installment.booking);

    const amount = roundMoney(payload.amount ?? installment.pendingAmount ?? installment.amount);
    if (amount <= 0) {
      const error = new Error('INVALID_AMOUNT');
      error.status = 400;
      throw error;
    }

    const paymentMethod = payload.paymentMethod || 'CASH';
    const notes = payload.notes || `Installment #${installment.installmentNumber}`;

    const settled = await paymentRuntime.runInTransaction(null, async (transaction) => {
      // Ensure canonical schedule exists for allocation dual-write
      await this.ensureInstallmentSchedule(installment.booking, [], actor, transaction);

      const allocate = await paymentRuntime.buildManualAllocateForLegacy(
        installment,
        amount,
        transaction
      );

      return paymentRuntime.recordPostedPayment({
        bookingId: installment.bookingId,
        amount,
        paymentMethod,
        referenceNumber: payload.transactionReference
          || `INST-${installment.id}-${Date.now()}`,
        remarks: notes,
        receiptType: 'INSTALLMENT',
        metadata: {
          type: 'INSTALLMENT',
          installmentId: installment.id,
          installmentNumber: installment.installmentNumber,
        },
        allocate,
        actorUserId: actor?.id || null,
        verificationNotes: notes,
        reason: 'Installment payment posted',
        transaction,
      });
    });

    const paymentRecord = settled.payment;
    await installment.reload();

    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.INSTALLMENT_PAYMENT_RECORDED,
      entityType: 'INSTALLMENT',
      entityId: installment.id,
      changes: { amount, paymentId: paymentRecord.id },
      userId: installment.booking.customerUserId,
    });

    return {
      installment: this.formatInstallment(installment),
      payment: paymentRecord,
      ledger: await this.getLedger(actor, installment.bookingId),
      receipt: settled.receipt,
    };
  }

  async editInstallment(actor, installmentId, payload = {}) {
    this.assertCanMutateFinance(actor);
    const installment = await BookingInstallment.findByPk(installmentId, {
      include: [{ model: Booking, as: 'booking' }],
    });
    if (!installment) {
      const error = new Error('INSTALLMENT_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, installment.booking);

    const amount = payload.amount != null ? roundMoney(payload.amount) : roundMoney(installment.amount);
    const paidAmount = payload.paidAmount != null ? roundMoney(payload.paidAmount) : roundMoney(installment.paidAmount);
    const pendingAmount = roundMoney(Math.max(0, amount - paidAmount));
    let status = payload.status || installment.status;
    if (!INSTALLMENT_STATUSES.includes(status)) status = installment.status;
    if (status !== 'CANCELLED') {
      if (paidAmount <= 0) status = 'PENDING';
      else if (pendingAmount > 0) status = 'PARTIAL';
      else status = 'PAID';
    }

    await installment.update({
      dueDate: payload.dueDate || installment.dueDate,
      amount,
      paidAmount,
      pendingAmount,
      paymentMethod: payload.paymentMethod || installment.paymentMethod,
      remarks: payload.remarks != null ? payload.remarks : installment.remarks,
      status,
      updatedByUserId: actor.id,
    });

    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.PAYMENT_MODIFIED,
      entityType: 'INSTALLMENT',
      entityId: installment.id,
      changes: payload,
      userId: installment.booking.customerUserId,
    });

    return this.formatInstallment(await installment.reload());
  }

  async getReceipt(actor, paymentId) {
    const payment = await Payment.findByPk(paymentId, {
      include: [{ model: Booking, as: 'booking' }],
    });
    if (!payment || !payment.booking) {
      const error = new Error('PAYMENT_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, payment.booking);
    const html = paymentReceiptService.buildReceiptHtml(payment, payment.booking, null, {
      isFinalReceipt: Number(payment.booking.remainingBalance || 0) <= 0,
      receiptType: payment.receiptType || payment.metadata?.type || 'INSTALLMENT',
    });
    const text = paymentReceiptService.buildReceiptText
      ? paymentReceiptService.buildReceiptText(payment, payment.booking)
      : null;
    return {
      paymentId: payment.id,
      receiptNumber: payment.receiptNumber,
      receiptType: payment.receiptType || payment.metadata?.type || 'INSTALLMENT',
      html,
      text,
      bookingNumber: payment.booking.bookingNumber,
      amount: roundMoney(payment.amount),
      paidAt: payment.paidAt,
    };
  }

  async softDeletePayment(actor, paymentId, reason = null) {
    if (actor.role !== ROLES.ADMIN) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    const paymentRuntime = require('./payment/paymentRuntime');
    const paymentEngine = require('./payment/paymentEngine');
    const receiptInstallmentEngine = require('./payment/receiptInstallmentEngine');
    const { resolveCurrentEngineStatus } = require('./payment/paymentTransitions');
    const { PaymentReceipt } = require('../models');

    const payment = await Payment.findByPk(paymentId, {
      include: [{ model: Booking, as: 'booking' }],
    });
    if (!payment) {
      const error = new Error('PAYMENT_NOT_FOUND');
      error.status = 404;
      throw error;
    }

    const text = reason || 'Soft-deleted via finance module';
    const status = resolveCurrentEngineStatus(payment);

    await paymentRuntime.runInTransaction(null, async (transaction) => {
      if (status === 'POSTED') {
        const activeReceipt = await PaymentReceipt.findOne({
          where: { paymentId: payment.id, receiptStatus: 'ISSUED' },
          transaction,
        });
        if (activeReceipt) {
          await receiptInstallmentEngine.voidReceipt(activeReceipt.id, {
            actorUserId: actor.id,
            reason: text,
            transaction,
          });
        }
        await paymentEngine.reversePayment(payment.id, {
          actorUserId: actor.id,
          reason: text,
          transaction,
        });
      } else if (!['VOID', 'REVERSED', 'REJECTED'].includes(status)) {
        await paymentEngine.voidPayment(payment.id, {
          actorUserId: actor.id,
          reason: text,
          transaction,
        });
      }

      await payment.update({
        deletedByUserId: actor.id,
        metadata: { ...(payment.metadata || {}), deleteReason: text },
      }, { transaction });
    });

    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.PAYMENT_SOFT_DELETED,
      entityType: 'PAYMENT',
      entityId: payment.id,
      changes: { reason: text, via: 'paymentEngine' },
      userId: payment.booking?.customerUserId,
    });
    return { softDeleted: true, id: payment.id };
  }

  async getTracker(actor, query = {}) {
    const bookingWhere = this.scopeBookingWhere(actor);
    const paymentWhere = {
      status: { [Op.in]: ['APPROVED', 'SUCCESS'] },
    };
    if (query.from || query.to) {
      paymentWhere.paidAt = {};
      if (query.from) paymentWhere.paidAt[Op.gte] = new Date(query.from);
      if (query.to) paymentWhere.paidAt[Op.lte] = new Date(query.to);
    }

    const payments = await Payment.findAll({
      where: paymentWhere,
      include: [{
        model: Booking,
        as: 'booking',
        required: true,
        where: {
          ...bookingWhere,
          ...(query.customerUserId ? { customerUserId: query.customerUserId } : {}),
          ...(query.assigneeUserId ? { assigneeUserId: query.assigneeUserId } : {}),
        },
      }],
      order: [['paidAt', 'DESC']],
      limit: 1000,
    });

    const today = startOfDay();
    const weekStart = addDays(today, -6);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const sumInRange = (from, to = null) => payments
      .filter((p) => {
        const paidAt = new Date(p.paidAt || p.createdAt);
        if (paidAt < from) return false;
        if (to && paidAt > to) return false;
        return true;
      })
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const bookings = await Booking.findAll({
      where: bookingWhere,
      attributes: ['id', 'remainingBalance', 'status', 'totalPaid', 'propertyPrice', 'registrationCharges'],
    });
    const pendingPayments = bookings.filter((b) => Number(b.remainingBalance || 0) > 0).length;
    const overdueInstallments = await BookingInstallment.count({
      where: {
        status: { [Op.in]: ['PENDING', 'PARTIAL', 'OVERDUE'] },
        dueDate: { [Op.lt]: today.toISOString().slice(0, 10) },
      },
      include: [{ model: Booking, as: 'booking', required: true, where: bookingWhere }],
    });

    const expectedRows = await BookingInstallment.findAll({
      where: { status: { [Op.in]: ['PENDING', 'PARTIAL', 'OVERDUE'] } },
      include: [{ model: Booking, as: 'booking', required: true, where: bookingWhere, attributes: ['id'] }],
      attributes: ['pendingAmount', 'amount'],
    });
    const expectedCollections = expectedRows.reduce(
      (sum, row) => sum + Number(row.pendingAmount || row.amount || 0),
      0
    );

    const registrationChargesCollected = payments
      .filter((p) => (p.receiptType || p.metadata?.type) === 'REGISTRATION')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    return {
      filters: query,
      metrics: {
        todaysCollections: roundMoney(sumInRange(today)),
        weeklyCollections: roundMoney(sumInRange(weekStart)),
        monthlyCollections: roundMoney(sumInRange(monthStart)),
        pendingPayments,
        overduePayments: overdueInstallments,
        expectedCollections: roundMoney(expectedCollections || 0),
        registrationChargesCollected: roundMoney(registrationChargesCollected),
        totalRevenue: roundMoney(payments.reduce((sum, p) => sum + Number(p.amount || 0), 0)),
      },
      recentCollections: payments.slice(0, 25).map((p) => ({
        id: p.id,
        amount: roundMoney(p.amount),
        bookingNumber: p.booking?.bookingNumber,
        customerName: p.booking?.customerName,
        paymentMethod: p.paymentMethod,
        receiptNumber: p.receiptNumber,
        paidAt: p.paidAt,
      })),
    };
  }

  async getDashboard(actor) {
    const bookingWhere = this.scopeBookingWhere(actor);
    const [
      tracker,
      registrations,
      soldPlots,
      unsoldPlots,
      payments,
      installments,
    ] = await Promise.all([
      this.getTracker(actor, {}),
      PlotRegistration.findAll({
        include: [{ model: Booking, as: 'booking', required: true, where: bookingWhere }],
      }),
      PlotInventoryPlot.count({ where: { status: { [Op.in]: ['Sold', 'SOLD'] } } }).catch(() => 0),
      PlotInventoryPlot.count({ where: { status: { [Op.in]: ['Available', 'AVAILABLE'] } } }).catch(() => 0),
      Payment.findAll({
        where: { status: { [Op.in]: ['APPROVED', 'SUCCESS'] } },
        include: [{ model: Booking, as: 'booking', required: true, where: bookingWhere }],
        order: [['paidAt', 'ASC']],
        limit: 500,
      }),
      BookingInstallment.findAll({
        include: [{ model: Booking, as: 'booking', required: true, where: bookingWhere }],
      }),
    ]);

    const outstanding = await Booking.sum('remainingBalance', { where: bookingWhere });
    const monthlyRevenue = {};
    const collectionTrend = {};
    const methodBreakdown = {};
    payments.forEach((p) => {
      const key = monthKey(p.paidAt || p.createdAt);
      monthlyRevenue[key] = roundMoney((monthlyRevenue[key] || 0) + Number(p.amount || 0));
      collectionTrend[key] = (collectionTrend[key] || 0) + 1;
      const method = p.paymentMethod || 'OTHER';
      methodBreakdown[method] = roundMoney((methodBreakdown[method] || 0) + Number(p.amount || 0));
    });

    const paidInstallments = installments.filter((i) => i.status === 'PAID').length;
    const pendingInstallments = installments.filter((i) => i.status !== 'PAID' && i.status !== 'CANCELLED').length;
    const registrationStatus = {};
    registrations.forEach((row) => {
      registrationStatus[row.status] = (registrationStatus[row.status] || 0) + 1;
    });

    return {
      cards: {
        totalRevenue: tracker.metrics.totalRevenue,
        collectionsToday: tracker.metrics.todaysCollections,
        collectionsThisMonth: tracker.metrics.monthlyCollections,
        outstandingAmount: roundMoney(outstanding || 0),
        pendingRegistrations: registrations.filter((r) => !['COMPLETED', 'CANCELLED', 'REGISTERED'].includes(r.status)).length,
        completedRegistrations: registrations.filter((r) => ['COMPLETED', 'REGISTERED'].includes(r.status)).length,
        soldPlots,
        unsoldInventory: unsoldPlots,
      },
      charts: {
        monthlyRevenue: Object.entries(monthlyRevenue).map(([month, amount]) => ({ month, amount })),
        collectionTrend: Object.entries(collectionTrend).map(([month, count]) => ({ month, count })),
        paymentMethodBreakdown: Object.entries(methodBreakdown).map(([method, amount]) => ({ method, amount })),
        pendingVsPaid: [
          { label: 'Paid', value: paidInstallments },
          { label: 'Pending', value: pendingInstallments },
        ],
        registrationStatus: Object.entries(registrationStatus).map(([status, count]) => ({
          status,
          label: REGISTRATION_STATUS_LABELS[status] || status,
          count,
        })),
      },
    };
  }

  async getReports(actor, query = {}) {
    const [tracker, dashboard, commission] = await Promise.all([
      this.getTracker(actor, query),
      this.getDashboard(actor),
      actor.role === ROLES.ADMIN || SALES_ROLES.includes(actor.role)
        ? salesCommissionService.getUserCommissionSummary?.(actor.id).catch(() => null)
        : Promise.resolve(null),
    ]);

    const financial = await financialSummaryService.getReports?.(query).catch(() => null);

    let moduleReports = null;
    try {
      const legacyReportsFacade = require('./reports/legacyReportsFacade');
      const enriched = await legacyReportsFacade.getFinancialReports(query, {
        actorUserId: actor?.id || null,
        includeModuleKpis: true,
      });
      moduleReports = enriched.moduleReports || null;
    } catch {
      moduleReports = null;
    }

    return {
      revenue: {
        total: tracker.metrics.totalRevenue,
        today: tracker.metrics.todaysCollections,
        month: tracker.metrics.monthlyCollections,
      },
      collections: tracker.metrics,
      outstanding: dashboard.cards.outstandingAmount,
      registrations: dashboard.cards,
      paymentMethods: dashboard.charts.paymentMethodBreakdown,
      commission,
      financial,
      moduleReports,
      generatedAt: new Date().toISOString(),
      exportFormats: ['csv', 'excel', 'pdf'],
    };
  }

  async exportReport(actor, type = 'collections', format = 'csv') {
    const reports = await this.getReports(actor, {});
    const tracker = await this.getTracker(actor, {});
    const lines = [];

    if (type === 'collections' || type === 'revenue') {
      lines.push('Metric,Value');
      Object.entries(tracker.metrics).forEach(([key, value]) => {
        lines.push(`${key},${value}`);
      });
    } else if (type === 'outstanding') {
      lines.push('Booking,Customer,Outstanding');
      const bookings = await Booking.findAll({
        where: {
          ...this.scopeBookingWhere(actor),
          remainingBalance: { [Op.gt]: 0 },
        },
        order: [['remainingBalance', 'DESC']],
        limit: 500,
      });
      bookings.forEach((b) => {
        lines.push(`${b.bookingNumber},${b.customerName},${roundMoney(b.remainingBalance)}`);
      });
    } else if (type === 'registration') {
      const regs = await this.listRegistrations(actor, { pageSize: 500 });
      lines.push('Registration,Booking,Customer,Plot,Status,Charges,StampDuty');
      regs.items.forEach((r) => {
        lines.push([
          r.registrationNumber,
          r.bookingNumber,
          r.customer,
          r.plotNumber,
          r.status,
          r.registrationCharges,
          r.stampDuty,
        ].join(','));
      });
    } else {
      lines.push('Report,GeneratedAt');
      lines.push(`${type},${reports.generatedAt}`);
    }

    const content = lines.join('\n');
    return {
      format,
      filename: `finance-${type}-${Date.now()}.${format === 'pdf' ? 'html' : 'csv'}`,
      content: format === 'pdf'
        ? `<!DOCTYPE html><html><body><pre>${content}</pre></body></html>`
        : content,
      mimeType: format === 'pdf' ? 'text/html' : 'text/csv',
    };
  }

  async runReminders(actor = null) {
    if (actor && actor.role !== ROLES.ADMIN) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }

    const tomorrow = addDays(startOfDay(), 1).toISOString().slice(0, 10);
    const today = startOfDay().toISOString().slice(0, 10);

    const dueTomorrow = await BookingInstallment.findAll({
      where: {
        dueDate: tomorrow,
        status: { [Op.in]: ['PENDING', 'PARTIAL'] },
      },
      include: [{ model: Booking, as: 'booking' }],
    });

    const overdue = await BookingInstallment.findAll({
      where: {
        dueDate: { [Op.lt]: today },
        status: { [Op.in]: ['PENDING', 'PARTIAL', 'OVERDUE'] },
      },
      include: [{ model: Booking, as: 'booking' }],
      limit: 100,
    });

    const scheduledRegs = await PlotRegistration.findAll({
      where: { status: 'SCHEDULED' },
      include: [{ model: Booking, as: 'booking' }],
      limit: 50,
    });

    const docsPending = await PlotRegistration.findAll({
      where: { status: 'DOCUMENTS_PENDING' },
      include: [{ model: Booking, as: 'booking' }],
      limit: 50,
    });

    let sent = 0;
    for (const item of dueTomorrow) {
      // eslint-disable-next-line no-await-in-loop
      await this.notifyInstallment(item, 'INSTALLMENT_DUE_TOMORROW', 'Installment Due Tomorrow', `Installment #${item.installmentNumber} is due tomorrow.`);
      sent += 1;
    }
    for (const item of overdue) {
      if (item.status !== 'OVERDUE') {
        // eslint-disable-next-line no-await-in-loop
        await item.update({ status: 'OVERDUE' });
      }
      // eslint-disable-next-line no-await-in-loop
      await this.notifyInstallment(item, 'INSTALLMENT_OVERDUE', 'Installment Overdue', `Installment #${item.installmentNumber} is overdue.`);
      sent += 1;
    }
    for (const reg of scheduledRegs) {
      // eslint-disable-next-line no-await-in-loop
      await this.notifyRegistrationEvent(reg, 'REGISTRATION_SCHEDULED', 'Registration Scheduled', `Registration ${reg.registrationNumber} is scheduled.`);
      sent += 1;
    }
    for (const reg of docsPending) {
      // eslint-disable-next-line no-await-in-loop
      await this.notifyRegistrationEvent(reg, 'DOCUMENTS_MISSING', 'Documents Missing', `Registration documents are pending for ${reg.registrationNumber}.`);
      sent += 1;
    }

    const outstandingBookings = await Booking.findAll({
      where: { remainingBalance: { [Op.gt]: 0 }, status: { [Op.notIn]: ['CANCELLED', 'EXPIRED'] } },
      limit: 50,
    });
    for (const booking of outstandingBookings) {
      // eslint-disable-next-line no-await-in-loop
      await this.notifyBookingParties(booking, {
        eventType: 'OUTSTANDING_BALANCE',
        title: 'Outstanding Balance',
        message: `Outstanding balance of ₹${roundMoney(booking.remainingBalance)} on booking ${booking.bookingNumber}.`,
      });
      sent += 1;
    }

    return { sent, dueTomorrow: dueTomorrow.length, overdue: overdue.length };
  }

  async notifyInstallment(installment, eventType, title, message) {
    await this.notifyBookingParties(installment.booking, { eventType, title, message });
  }

  async notifyRegistrationEvent(registration, eventType, title, message) {
    const booking = registration.booking || await Booking.findByPk(registration.bookingId);
    if (!booking) return;
    await this.notifyBookingParties(booking, { eventType, title, message });
  }

  async notifyBookingParties(booking, { eventType, title, message }) {
    const recipients = [];
    if (booking.customerUserId) {
      recipients.push({ userId: booking.customerUserId, role: ROLES.CUSTOMER });
    }
    if (booking.assigneeUserId) {
      const assignee = await User.findByPk(booking.assigneeUserId);
      if (assignee) recipients.push({ userId: assignee.id, role: assignee.role });
    }
    const admins = await User.findAll({
      where: { role: ROLES.ADMIN, status: 'ACTIVE' },
      attributes: ['id', 'role'],
      limit: 5,
    });
    admins.forEach((admin) => recipients.push({ userId: admin.id, role: admin.role }));

    for (const recipient of recipients) {
      // eslint-disable-next-line no-await-in-loop
      await appNotificationService.notify({
        eventType,
        recipientUserId: recipient.userId,
        recipientRole: recipient.role,
        title,
        message,
        level: 'WARNING',
        priority: 'HIGH',
        entityType: 'BOOKING',
        entityId: booking.id,
      }).catch(() => null);
    }
  }

  async listEntityAudit(entityType, entityId, limit = 50) {
    const { AuditLog } = require('../models');
    const rows = await AuditLog.findAll({
      where: { entityType, entityId },
      order: [['createdAt', 'DESC']],
      limit,
    });
    return rows.map((row) => {
      const plain = row.get({ plain: true });
      return {
        id: plain.id,
        action: plain.action,
        actorId: plain.actorId,
        changes: plain.changes,
        createdAt: plain.createdAt,
      };
    });
  }

  async createRegistrationFromBooking(actor, bookingId, payload = {}) {
    this.assertCanMutateFinance(actor);
    const booking = await Booking.findByPk(bookingId);
    if (!booking) {
      const error = new Error('BOOKING_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    this.assertCanAccessBooking(actor, booking);
    if (payload.registrationCharges != null || payload.stampDuty != null) {
      await booking.update({
        registrationCharges: payload.registrationCharges ?? booking.registrationCharges,
        stampDuty: payload.stampDuty ?? booking.stampDuty,
      });
    }
    const row = await this.ensureRegistrationForBooking(booking, actor);
    if (payload.registrationOffice || payload.executiveUserId || payload.remarks) {
      await row.update({
        registrationOffice: payload.registrationOffice || row.registrationOffice,
        executiveUserId: payload.executiveUserId || row.executiveUserId,
        remarks: payload.remarks || row.remarks,
        registrationCharges: payload.registrationCharges ?? row.registrationCharges,
        stampDuty: payload.stampDuty ?? row.stampDuty,
        updatedByUserId: actor.id,
      });
    }
    await this.writeAudit({
      actor,
      action: FINANCE_AUDIT_ACTIONS.REGISTRATION_CREATED,
      entityType: 'REGISTRATION',
      entityId: row.id,
      userId: booking.customerUserId,
    });
    return this.getRegistration(actor, row.id);
  }
}

module.exports = new FinanceModuleService();
