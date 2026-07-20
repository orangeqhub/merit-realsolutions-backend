'use strict';
const { Op } = require('sequelize');
const { sequelize, User } = require('../models');
const bookingRepository = require('../repositories/bookingRepository');
const bookingSettingRepository = require('../repositories/bookingSettingRepository');
const propertyRepository = require('../repositories/propertyRepository');
const entityAssignmentService = require('./entityAssignmentService');
const propertyService = require('./propertyService');
const notificationService = require('./notificationService');
const appNotificationService = require('./appNotificationService');
const salesLifecycleService = require('./salesLifecycleService');
const userService = require('./userService');
const salesAssignmentService = require('./salesAssignmentService');
const { ROLES } = require('../constants/hierarchy');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function resolveMediaUrl(filePath) {
  if (!filePath) return null;
  if (filePath.startsWith('http://') || filePath.startsWith('https://') || filePath.startsWith('data:')) {
    return filePath;
  }
  return filePath.startsWith('/') ? filePath : `/${filePath}`;
}

class BookingService {
  calculateAmounts(entityPrice, settings) {
    const price = Number(entityPrice) || 0;
    const percent = Number(settings.bookingAmountPercent) || 10;
    const gstPercent = Number(settings.gstPercent) || 0;
    const amount = Number(((price * percent) / 100).toFixed(2));
    const gstAmount = Number(((amount * gstPercent) / 100).toFixed(2));
    const otherCharges = 0;
    const totalAmount = Number((amount + gstAmount + otherCharges).toFixed(2));
    return { amount, gstAmount, otherCharges, totalAmount };
  }

  async resolveEntity(entityType, entityId) {
    const entity = await this.findEntity(entityType, entityId);
    if (entityType === 'PROPERTY' && entity.status !== 'AVAILABLE') {
      throw new Error('ENTITY_NOT_AVAILABLE');
    }
    return entity;
  }

  async findEntity(entityType, entityId) {
    if (entityType === 'PROPERTY') {
      const property = await propertyRepository.findById(entityId);
      if (!property) throw new Error('ENTITY_NOT_FOUND');
      if (!property.isPublished) {
        throw new Error('ENTITY_NOT_AVAILABLE');
      }
      return {
        id: property.id,
        uuid: property.uuid,
        code: property.propertyCode,
        title: property.propertyTitle,
        price: property.price,
        city: property.city,
        state: property.state,
        locality: property.locality,
        thumbnail: resolveMediaUrl(property.thumbnail),
        bannerImage: resolveMediaUrl(property.bannerImage),
        status: property.status
      };
    }
    throw new Error('UNSUPPORTED_ENTITY_TYPE');
  }

  async findEntityByPropertyIdOrUuid(propertyId, propertyUuid) {
    if (propertyUuid) {
      const property = await propertyRepository.findByUuid(propertyUuid);
      if (!property) throw new Error('ENTITY_NOT_FOUND');
      return this.findEntity('PROPERTY', property.id);
    }
    return this.findEntity('PROPERTY', Number(propertyId));
  }

  async resolveEntityByPropertyIdOrUuid(propertyId, propertyUuid) {
    if (propertyUuid) {
      const property = await propertyRepository.findByUuid(propertyUuid);
      if (!property) throw new Error('ENTITY_NOT_FOUND');
      return this.resolveEntity('PROPERTY', property.id);
    }
    return this.resolveEntity('PROPERTY', Number(propertyId));
  }

  toResponse(booking, entity = null) {
    const plain = booking.get ? booking.get({ plain: true }) : booking;
    const latestPayment = (plain.payments || [])
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;

    return {
      id: plain.id,
      uuid: plain.uuid,
      bookingId: plain.bookingNumber,
      bookingNumber: plain.bookingNumber,
      bookingReference: plain.bookingReference,
      entityType: plain.entityType,
      entityId: plain.entityId,
      customerName: plain.customerName,
      mobile: plain.mobile,
      email: plain.email,
      visitDate: plain.visitDate,
      comments: plain.comments,
      amount: Number(plain.amount),
      gstAmount: Number(plain.gstAmount),
      otherCharges: Number(plain.otherCharges),
      totalAmount: Number(plain.totalAmount),
      paymentAmount: Number(plain.totalAmount),
      propertyPrice: roundMoney(plain.propertyPrice || plain.totalAmount),
      totalPaid: roundMoney(plain.totalPaid),
      remainingBalance: roundMoney(plain.remainingBalance),
      reservationExpiresAt: plain.reservationExpiresAt || plain.expiresAt,
      paymentProgress: (() => {
        const price = roundMoney(plain.propertyPrice || plain.totalAmount);
        const paid = roundMoney(plain.totalPaid);
        return price > 0 ? Math.min(100, Math.round((paid / price) * 100)) : 0;
      })(),
      status: plain.status,
      expiresAt: plain.expiresAt,
      paidAt: plain.paidAt,
      assigneeUserId: plain.assigneeUserId,
      assignee: plain.assignee
        ? {
            id: plain.assignee.id,
            name: plain.assignee.name,
            employeeCode: plain.assignee.employeeCode,
            role: plain.assignee.role,
          }
        : null,
      payment: latestPayment
        ? {
            id: latestPayment.id,
            status: latestPayment.status,
            paymentReference: latestPayment.paymentReference,
            transactionId: latestPayment.transactionId,
            amount: Number(latestPayment.amount),
            paymentMethod: latestPayment.paymentMethod,
            paidAt: latestPayment.paidAt
          }
        : null,
      entity,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
      redirectUrl: `/payment/${plain.bookingNumber}`
    };
  }

  async createWebsiteBooking(payload, customerUser = null) {
    if (!customerUser || customerUser.role !== ROLES.CUSTOMER) {
      throw new Error('AUTH_REQUIRED');
    }

    const normalizedMobile = userService.normalizeMobile(payload.mobile || customerUser.mobile);
    const customerMobile = userService.normalizeMobile(customerUser.mobile);
    if (normalizedMobile !== customerMobile) {
      throw new Error('MOBILE_MISMATCH');
    }

    const entityType = payload.entityType || 'PROPERTY';
    const entity = await this.findEntityByPropertyIdOrUuid(payload.propertyId, payload.propertyUuid);

    const existing = await bookingRepository.findOpenByEntityAndMobile(
      entityType,
      entity.id,
      normalizedMobile
    );
    if (existing) {
      if (['PAYMENT_PENDING', 'RESERVED', 'PARTIALLY_PAID'].includes(existing.status)) {
        const enriched = await this.toResponse(existing, entity);
        return {
          ...enriched,
          success: true,
          duplicate: true,
        };
      }
      throw new Error('DUPLICATE_BOOKING');
    }

    if (entity.status !== 'AVAILABLE') {
      throw new Error('ENTITY_NOT_AVAILABLE');
    }

    const settings = await bookingSettingRepository.getSettings();
    const amounts = this.calculateAmounts(entity.price, settings);
    const propertyPrice = roundMoney(entity.price);
    const propertyRecord = await propertyRepository.findById(entity.id);
    const assignment = await salesAssignmentService.resolvePropertyAssignee(propertyRecord);
    const assigneeUserId = assignment.assigneeUserId;

    const reservationExpiresAt = new Date();
    reservationExpiresAt.setDate(
      reservationExpiresAt.getDate() + Number(settings.bookingValidityDays || 15)
    );

    const transaction = await sequelize.transaction();
    try {
      const bookingNumber = await bookingRepository.generateBookingNumber(transaction);
      const record = await bookingRepository.create({
        bookingNumber,
        bookingReference: `REF-${bookingNumber.replace('BKG-', '')}`,
        entityType,
        entityId: entity.id,
        customerUserId: customerUser.id,
        customerName: payload.customerName || customerUser.name,
        mobile: normalizedMobile,
        email: payload.email || customerUser.email || null,
        visitDate: payload.visitDate || payload.preferredVisitDate || null,
        comments: payload.comments || null,
        ...amounts,
        propertyPrice,
        totalPaid: 0,
        remainingBalance: propertyPrice,
        status: 'RESERVED',
        assigneeUserId,
        reservationExpiresAt,
        expiresAt: reservationExpiresAt,
      }, transaction);

      await propertyRepository.updateById(entity.id, { status: 'RESERVED' }, transaction);

      await salesLifecycleService.syncReservationCreated(record, entity, transaction);

      await transaction.commit();
      const full = await bookingRepository.findById(record.id);
      entity.status = 'RESERVED';
      const response = this.toResponse(full, entity);

      try {
        await appNotificationService.notify({
          eventType: 'BOOKING_STARTED',
          recipientUserId: customerUser.id,
          recipientRole: ROLES.CUSTOMER,
          title: 'Booking Started',
          message: `Your booking ${response.bookingNumber} for ${entity.title} is reserved. Proceed to payment.`,
          level: 'INFO',
          priority: 'MEDIUM',
          entityType: 'BOOKING',
          entityId: full.id,
          metadata: { bookingNumber: response.bookingNumber, bookingId: full.id, bookingUuid: full.uuid },
        });
        if (assigneeUserId) {
          const assignee = await User.findByPk(assigneeUserId);
          if (assignee) {
            await appNotificationService.notify({
              eventType: 'BOOKING_STARTED',
              recipientUserId: assignee.id,
              recipientRole: assignee.role,
              title: 'Customer Booking Started',
              message: `${customerUser.name} reserved ${entity.title}.`,
              level: 'INFO',
              priority: 'HIGH',
              entityType: 'BOOKING',
              entityId: full.id,
              metadata: { bookingNumber: response.bookingNumber, bookingId: full.id, bookingUuid: full.uuid },
            });
          }
        }
        await appNotificationService.notifyAdmins({
          eventType: 'BOOKING_STARTED',
          title: 'New Booking Started',
          message: `${customerUser.name} reserved ${entity.title}.`,
          level: 'INFO',
          priority: 'HIGH',
          entityType: 'BOOKING',
          entityId: full.id,
          metadata: { bookingNumber: response.bookingNumber, bookingId: full.id, bookingUuid: full.uuid },
        });
      } catch {
        // Non-blocking notifications.
      }

      return {
        success: true,
        bookingId: response.bookingNumber,
        bookingNumber: response.bookingNumber,
        paymentAmount: response.paymentAmount,
        redirectUrl: response.redirectUrl,
        ...response
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async getWebsiteBooking(bookingKey) {
    let booking = await bookingRepository.findByBookingNumber(bookingKey);
    if (!booking && /^\d+$/.test(String(bookingKey))) {
      booking = await bookingRepository.findById(Number(bookingKey));
    }
    if (!booking) {
      booking = await bookingRepository.findByUuid(bookingKey);
    }
    if (!booking) throw new Error('BOOKING_NOT_FOUND');

    let entity = null;
    if (booking.entityType === 'PROPERTY') {
      const property = await propertyRepository.findById(booking.entityId);
      if (property) {
        entity = {
          id: property.id,
          uuid: property.uuid,
          code: property.propertyCode,
          title: property.propertyTitle,
          price: property.price,
          city: property.city,
          state: property.state,
          locality: property.locality,
          thumbnail: resolveMediaUrl(property.thumbnail),
          bannerImage: resolveMediaUrl(property.bannerImage),
          status: property.status,
          location: [property.locality, property.city, property.state].filter(Boolean).join(', ')
        };
      }
    }

    return this.toResponse(booking, entity);
  }

  async markBookedAfterPayment(bookingId, paymentMeta, transaction) {
    const settings = await bookingSettingRepository.getSettings();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + Number(settings.bookingValidityDays || 15));

    const booking = await bookingRepository.updateById(bookingId, {
      status: 'BOOKED',
      paidAt: paymentMeta.paidAt || new Date(),
      expiresAt
    }, transaction);

    if (!booking) throw new Error('BOOKING_NOT_FOUND');

    if (booking.entityType === 'PROPERTY') {
      await propertyRepository.updateById(booking.entityId, { status: 'BOOKED' }, transaction);
    }

    const entity = booking.entityType === 'PROPERTY'
      ? await propertyRepository.findById(booking.entityId)
      : null;

    await appNotificationService.notifyAdmins({
      eventType: 'BOOKING_CREATED',
      title: 'Booking Created',
      message: `Booking ${booking.bookingNumber} for ${entity?.propertyTitle || 'property'} by ${booking.customerName}.`,
      level: 'SUCCESS',
      priority: 'HIGH',
      entityType: 'BOOKING',
      entityId: booking.id,
      metadata: { bookingNumber: booking.bookingNumber },
    }, transaction);

    const normalizedMobile = userService.normalizeMobile(booking.mobile);
    if (normalizedMobile) {
      const customer = await User.findOne({
        where: {
          role: ROLES.CUSTOMER,
          [Op.and]: [
            sequelize.where(
              sequelize.fn(
                'RIGHT',
                sequelize.fn('REGEXP_REPLACE', sequelize.col('mobile'), '[^0-9]', '', 'g'),
                10
              ),
              normalizedMobile
            ),
          ],
        },
        transaction,
      });
      if (customer) {
        await appNotificationService.notify({
          eventType: 'BOOKING_APPROVED',
          recipientUserId: customer.id,
          recipientRole: ROLES.CUSTOMER,
          title: 'Booking Confirmed',
          message: `Your booking ${booking.bookingNumber} for ${entity?.propertyTitle || 'property'} is confirmed.`,
          level: 'SUCCESS',
          priority: 'HIGH',
          entityType: 'BOOKING',
          entityId: booking.id,
          metadata: { bookingNumber: booking.bookingNumber },
        }, transaction);
      }
    }

    if (booking.assigneeUserId) {
      const assignee = await User.findByPk(booking.assigneeUserId, { transaction });
      if (assignee) {
        await appNotificationService.notify({
          eventType: 'BOOKING_CREATED',
          recipientUserId: assignee.id,
          recipientRole: assignee.role,
          title: 'New Booking',
          message: `Booking ${booking.bookingNumber} assigned for ${entity?.propertyTitle || 'property'}.`,
          level: 'SUCCESS',
          priority: 'HIGH',
          entityType: 'BOOKING',
          entityId: booking.id,
        }, transaction);
      }
    }

    return booking;
  }

  async updateAdminStatus(id, status) {
    const allowed = [
      'BOOKED', 'RESERVED', 'PARTIALLY_PAID', 'FULLY_PAID', 'REGISTRATION_PENDING',
      'COMPLETED', 'REGISTERED', 'SOLD', 'CANCELLED', 'EXPIRED',
    ];
    if (!allowed.includes(status)) throw new Error('INVALID_STATUS');

    const booking = await bookingRepository.findById(id);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');

    const transaction = await sequelize.transaction();
    try {
      const updated = await bookingRepository.updateById(id, { status }, transaction);

      if (booking.entityType === 'PROPERTY') {
        const propertyStatusMap = {
          BOOKED: 'BOOKED',
          RESERVED: 'RESERVED',
          PARTIALLY_PAID: 'RESERVED',
          FULLY_PAID: 'RESERVED',
          REGISTRATION_PENDING: 'RESERVED',
          COMPLETED: 'SOLD',
          REGISTERED: 'REGISTERED',
          SOLD: 'SOLD',
          CANCELLED: 'AVAILABLE',
          EXPIRED: 'AVAILABLE',
        };
        const nextPropertyStatus = propertyStatusMap[status];
        if (nextPropertyStatus) {
          await propertyRepository.updateById(booking.entityId, { status: nextPropertyStatus }, transaction);
        }
      }

      await transaction.commit();
      return this.toResponse(updated);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async getAdminDetail(bookingKey) {
    const financialSummaryService = require('./financialSummaryService');
    return financialSummaryService.forBooking(bookingKey);
  }

  async listAdmin(query = {}) {
    const result = await bookingRepository.findAndCount(query);
    const items = [];
    for (const row of result.rows) {
      let entity = null;
      if (row.entityType === 'PROPERTY') {
        const property = await propertyRepository.findById(row.entityId);
        if (property) {
          entity = {
            id: property.id,
            title: property.propertyTitle,
            code: property.propertyCode,
            city: property.city
          };
        }
      }
      items.push(this.toResponse(row, entity));
    }
    return { items, meta: result.meta };
  }

  async processExpiry() {
    const expired = await bookingRepository.findExpiredBooked(new Date());
    const results = [];

    for (const booking of expired) {
      const transaction = await sequelize.transaction();
      try {
        await bookingRepository.updateById(booking.id, { status: 'CANCELLED' }, transaction);
        if (booking.entityType === 'PROPERTY') {
          await propertyRepository.updateById(booking.entityId, { status: 'AVAILABLE' }, transaction);
        }
        await transaction.commit();
        results.push({ bookingId: booking.id, bookingNumber: booking.bookingNumber, status: 'CANCELLED' });

        try {
          let entity = null;
          if (booking.entityType === 'PROPERTY') {
            entity = await propertyRepository.findById(booking.entityId);
          }
          await salesLifecycleService.syncReservationExpired(booking, entity ? {
            title: entity.propertyTitle,
            id: entity.id,
          } : null);
        } catch {
          // Non-blocking lifecycle sync.
        }
      } catch (error) {
        await transaction.rollback();
        results.push({ bookingId: booking.id, error: error.message });
      }
    }

    return { processed: results.length, results };
  }

  async getSettings() {
    const settings = await bookingSettingRepository.getSettings();
    return settings.get({ plain: true });
  }

  async updateSettings(data) {
    const settings = await bookingSettingRepository.updateSettings({
      bookingValidityDays: data.bookingValidityDays != null
        ? Number(data.bookingValidityDays)
        : undefined,
      gstPercent: data.gstPercent != null ? Number(data.gstPercent) : undefined,
      bookingAmountPercent: data.bookingAmountPercent != null
        ? Number(data.bookingAmountPercent)
        : undefined
    });
    return settings.get({ plain: true });
  }
}

module.exports = new BookingService();
