'use strict';

const {
  SaleLegalDocument,
  CustomerSalesJourney,
  Booking,
  User,
} = require('../models');
const salesLifecycleService = require('./salesLifecycleService');
const leadLifecycleService = require('./leadLifecycleService');
const appNotificationService = require('./appNotificationService');
const { ROLES } = require('../constants/hierarchy');

const USER_ATTRS = ['id', 'name', 'role'];

class SaleLegalDocumentService {
  formatRow(row, actor = null) {
    const plain = row.get ? row.get({ plain: true }) : row;
    if (actor?.role === ROLES.CUSTOMER && !plain.visibleToCustomer) return null;
    return {
      id: plain.id,
      journeyId: plain.journeyId,
      bookingId: plain.bookingId,
      customerUserId: plain.customerUserId,
      documentType: plain.documentType,
      documentTypeLabel: String(plain.documentType || '').replace(/_/g, ' '),
      title: plain.title,
      fileUrl: plain.fileUrl,
      fileName: plain.fileName,
      visibleToCustomer: plain.visibleToCustomer,
      uploadedBy: plain.uploadedBy || null,
      createdAt: plain.createdAt,
    };
  }

  listIncludes() {
    return [{ model: User, as: 'uploadedBy', attributes: USER_ATTRS }];
  }

  async resolveJourney(payload) {
    if (payload.journeyId) return CustomerSalesJourney.findByPk(payload.journeyId);
    if (payload.bookingId) {
      const booking = await Booking.findByPk(payload.bookingId);
      if (!booking) return null;
      return salesLifecycleService.ensureJourneyFromBooking(booking);
    }
    return null;
  }

  async list(query = {}, actor = null) {
    const where = {};
    if (query.journeyId) where.journeyId = query.journeyId;
    if (query.bookingId) where.bookingId = query.bookingId;
    if (query.customerUserId) where.customerUserId = query.customerUserId;
    if (actor?.role === ROLES.CUSTOMER) {
      where.customerUserId = actor.id;
      where.visibleToCustomer = true;
    }

    const rows = await SaleLegalDocument.findAll({
      where,
      include: this.listIncludes(),
      order: [['createdAt', 'DESC']],
    });
    return rows.map((row) => this.formatRow(row, actor)).filter(Boolean);
  }

  async create(actor, payload) {
    const journey = await this.resolveJourney(payload);
    const row = await SaleLegalDocument.create({
      journeyId: journey?.id || payload.journeyId || null,
      bookingId: payload.bookingId || journey?.bookingId || null,
      customerUserId: payload.customerUserId || journey?.customerUserId,
      documentType: payload.documentType,
      title: payload.title,
      fileUrl: payload.fileUrl,
      fileName: payload.fileName || payload.title,
      visibleToCustomer: payload.visibleToCustomer !== false,
      uploadedByUserId: actor.id,
    });

    if (journey) {
      await journey.update({ currentStage: 'LEGAL_DOCUMENTS_SHARED' });
    }

    if (row.customerUserId && journey?.propertyId) {
      await leadLifecycleService.transition({
        customerId: row.customerUserId,
        propertyId: journey.propertyId,
        newStage: 'LEGAL_DOCUMENTS_SHARED',
        actor,
        sourceModule: 'LEGAL_DOCUMENTS',
        remarks: `${payload.title} uploaded.`,
        bookingId: row.bookingId,
        metadata: { documentId: row.id },
      });
    }

    await salesLifecycleService.recordEvent({
      journeyId: journey?.id,
      customerUserId: row.customerUserId,
      eventType: 'DOCUMENTS_UPLOADED',
      title: `${payload.title} Uploaded`,
      description: `${payload.documentType.replace(/_/g, ' ')} document uploaded.`,
      actorUserId: actor.id,
      metadata: { documentId: row.id, documentType: row.documentType },
    });

    await appNotificationService.notify({
      eventType: 'DOCUMENTS_UPLOADED',
      recipientUserId: row.customerUserId,
      recipientRole: ROLES.CUSTOMER,
      title: 'New Document Available',
      message: `${payload.title} is now available in your Documents section.`,
      level: 'INFO',
      priority: 'MEDIUM',
      entityType: 'DOCUMENT',
      entityId: row.id,
    });

    await appNotificationService.notifyAdmins({
      eventType: 'DOCUMENTS_UPLOADED',
      title: 'Document Uploaded',
      message: `${payload.title} uploaded for customer.`,
      level: 'INFO',
      priority: 'LOW',
      entityType: 'DOCUMENT',
      entityId: row.id,
    });

    return this.formatRow(await SaleLegalDocument.findByPk(row.id, { include: this.listIncludes() }), actor);
  }

  async buildSaleNotificationMetadata(journey) {
    const plain = journey.get ? journey.get({ plain: true }) : journey;
    const metadata = {
      bookingId: plain.bookingId,
      propertyId: plain.propertyId,
      customerUserId: plain.customerUserId,
    };
    if (plain.bookingId) {
      const booking = await Booking.findByPk(plain.bookingId, {
        attributes: ['id', 'uuid', 'bookingNumber'],
      });
      if (booking) {
        metadata.bookingNumber = booking.bookingNumber;
        metadata.bookingUuid = booking.uuid;
      }
    }
    return metadata;
  }

  async completeRegistration(actor, payload) {
    const journey = await this.resolveJourney(payload);
    if (!journey) throw new Error('JOURNEY_NOT_FOUND');

    await journey.update({ currentStage: 'PROPERTY_SOLD' });

    if (journey.customerUserId && journey.propertyId) {
      await leadLifecycleService.transition({
        customerId: journey.customerUserId,
        propertyId: journey.propertyId,
        newStage: 'REGISTRATION_COMPLETED',
        actor,
        sourceModule: 'REGISTRATION',
        remarks: payload.notes || 'Registration completed.',
        force: true,
      });
      await leadLifecycleService.transition({
        customerId: journey.customerUserId,
        propertyId: journey.propertyId,
        newStage: 'PROPERTY_SOLD',
        actor,
        sourceModule: 'REGISTRATION',
        remarks: 'Sale completed.',
        force: true,
      });
    }

    await salesLifecycleService.recordEvent({
      journeyId: journey.id,
      customerUserId: journey.customerUserId,
      eventType: 'REGISTRATION_COMPLETED',
      title: 'Registration Completed',
      description: payload.notes || 'Property registration completed.',
      actorUserId: actor.id,
    });

    await salesLifecycleService.recordEvent({
      journeyId: journey.id,
      customerUserId: journey.customerUserId,
      eventType: 'SALE_CLOSED',
      title: 'Sale Closed',
      description: 'Customer sale lifecycle completed.',
      actorUserId: actor.id,
    });

    await appNotificationService.notify({
      eventType: 'SALE_COMPLETED',
      recipientUserId: journey.customerUserId,
      recipientRole: ROLES.CUSTOMER,
      title: 'Registration Completed',
      message: 'Congratulations! Your property registration is complete.',
      level: 'SUCCESS',
      priority: 'HIGH',
      entityType: 'BOOKING',
      entityId: journey.bookingId,
      metadata: await this.buildSaleNotificationMetadata(journey),
    });

    await appNotificationService.notifyAdmins({
      eventType: 'SALE_COMPLETED',
      title: 'Sale Completed',
      message: 'A customer sale has been marked completed.',
      level: 'SUCCESS',
      priority: 'HIGH',
      entityType: 'BOOKING',
      entityId: journey.bookingId,
      metadata: await this.buildSaleNotificationMetadata(journey),
    });

    return journey;
  }
}

module.exports = new SaleLegalDocumentService();
