'use strict';

const { SaleLegalDocument } = require('../../models');
const timelineService = require('./timelineService');
const { PLOT_DOCUMENT_TYPES, TIMELINE_EVENTS } = require('./constants');

class DocumentService {
  async uploadDocument(payload = {}, actorUser = null) {
    const {
      bookingId,
      plotId,
      plotRef,
      customerUserId,
      documentType,
      title,
      fileUrl,
      fileName,
      visibleToCustomer = true,
    } = payload;

    if (!PLOT_DOCUMENT_TYPES.includes(documentType)) {
      const error = new Error(`Invalid document type: ${documentType}`);
      error.status = 400;
      throw error;
    }

    if (!fileUrl || !title) {
      const error = new Error('Title and file URL are required');
      error.status = 400;
      throw error;
    }

    const document = await SaleLegalDocument.create({
      bookingId: bookingId || null,
      customerUserId: customerUserId || null,
      documentType,
      title,
      fileUrl,
      fileName: fileName || null,
      visibleToCustomer,
      uploadedByUserId: actorUser?.id || null,
    });

    if (plotId && plotRef) {
      const eventType =
        documentType === 'AGREEMENT' || documentType === 'SALE_AGREEMENT'
          ? TIMELINE_EVENTS.AGREEMENT_GENERATED
          : documentType === 'REGISTRATION'
            ? TIMELINE_EVENTS.REGISTERED
            : TIMELINE_EVENTS.STATUS_CHANGED;

      await timelineService.record({
        plotId,
        plotRef,
        eventType,
        title: `${title} uploaded`,
        description: `${documentType} document stored against booking.`,
        bookingId,
        actorUserId: actorUser?.id || null,
        metadata: { documentId: document.id, documentType },
      });
    }

    return document;
  }

  async listByBooking(bookingId, { customerVisibleOnly = false } = {}) {
    const where = { bookingId };
    if (customerVisibleOnly) where.visibleToCustomer = true;

    return SaleLegalDocument.findAll({
      where,
      order: [['createdAt', 'DESC']],
    });
  }
}

module.exports = new DocumentService();
