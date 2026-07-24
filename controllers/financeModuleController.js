'use strict';

const financeModuleService = require('../services/financeModuleService');

function handleError(error, res, next) {
  const map = {
    FORBIDDEN: [403, 'Access denied.'],
    REGISTRATION_NOT_FOUND: [404, 'Registration not found.'],
    BOOKING_NOT_FOUND: [404, 'Booking not found.'],
    INSTALLMENT_NOT_FOUND: [404, 'Installment not found.'],
    PAYMENT_NOT_FOUND: [404, 'Payment not found.'],
    INVALID_STATUS: [400, 'Invalid status.'],
    INVALID_AMOUNT: [400, 'Invalid amount.'],
    INVALID_EXECUTIVE: [400, 'Invalid registration executive.'],
    INVALID_DOCUMENT_TYPE: [400, 'Invalid document type.'],
  };
  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message, errors: [] });
  }
  return next(error);
}

class FinanceModuleController {
  async dashboard(req, res, next) {
    try {
      const data = await financeModuleService.getDashboard(req.user);
      return res.json({ success: true, message: 'Finance dashboard retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async tracker(req, res, next) {
    try {
      const data = await financeModuleService.getTracker(req.user, req.query);
      return res.json({ success: true, message: 'Payment tracker retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async reports(req, res, next) {
    try {
      const data = await financeModuleService.getReports(req.user, req.query);
      return res.json({ success: true, message: 'Finance reports retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async exportReport(req, res, next) {
    try {
      const data = await financeModuleService.exportReport(
        req.user,
        req.query.type || 'collections',
        req.query.format || 'csv'
      );
      res.setHeader('Content-Type', data.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${data.filename}"`);
      return res.send(data.content);
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listRegistrations(req, res, next) {
    try {
      const data = await financeModuleService.listRegistrations(req.user, req.query);
      return res.json({ success: true, message: 'Registrations retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async getRegistration(req, res, next) {
    try {
      const data = await financeModuleService.getRegistration(req.user, req.params.id);
      return res.json({ success: true, message: 'Registration retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async createRegistration(req, res, next) {
    try {
      const data = await financeModuleService.createRegistrationFromBooking(
        req.user,
        req.body.bookingId,
        req.body || {}
      );
      return res.status(201).json({ success: true, message: 'Registration created.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async scheduleRegistration(req, res, next) {
    try {
      const data = await financeModuleService.scheduleRegistration(req.user, req.params.id, req.body || {});
      return res.json({ success: true, message: 'Registration scheduled.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async assignExecutive(req, res, next) {
    try {
      const data = await financeModuleService.assignExecutive(
        req.user,
        req.params.id,
        req.body.executiveUserId
      );
      return res.json({ success: true, message: 'Executive assigned.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async updateRegistrationStatus(req, res, next) {
    try {
      const data = await financeModuleService.updateRegistrationStatus(
        req.user,
        req.params.id,
        req.body.status,
        req.body.remarks
      );
      return res.json({ success: true, message: 'Registration status updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async markRegistered(req, res, next) {
    try {
      const data = await financeModuleService.markRegistered(req.user, req.params.id, req.body || {});
      return res.json({ success: true, message: 'Marked registered.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async markSold(req, res, next) {
    try {
      const data = await financeModuleService.markSold(req.user, req.params.id, req.body || {});
      return res.json({ success: true, message: 'Marked sold.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async uploadDocument(req, res, next) {
    try {
      const data = await financeModuleService.uploadRegistrationDocument(
        req.user,
        req.params.id,
        req.body || {}
      );
      return res.status(201).json({ success: true, message: 'Document uploaded.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async documentVersions(req, res, next) {
    try {
      const data = await financeModuleService.listDocumentVersions(
        req.user,
        req.params.bookingId,
        req.query.documentType
      );
      return res.json({ success: true, message: 'Document versions retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async getLedger(req, res, next) {
    try {
      const data = await financeModuleService.getLedger(req.user, req.params.bookingId);
      return res.json({ success: true, message: 'Ledger retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listInstallments(req, res, next) {
    try {
      const data = await financeModuleService.listInstallments(req.user, req.query);
      return res.json({ success: true, message: 'Installments retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async recordInstallmentPayment(req, res, next) {
    try {
      const data = await financeModuleService.recordInstallmentPayment(
        req.user,
        req.params.id,
        req.body || {}
      );
      return res.json({ success: true, message: 'Installment payment recorded.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async editInstallment(req, res, next) {
    try {
      const data = await financeModuleService.editInstallment(req.user, req.params.id, req.body || {});
      return res.json({ success: true, message: 'Installment updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async getReceipt(req, res, next) {
    try {
      const data = await financeModuleService.getReceipt(req.user, req.params.paymentId);
      if (req.query.format === 'html') {
        res.setHeader('Content-Type', 'text/html');
        return res.send(data.html);
      }
      return res.json({ success: true, message: 'Receipt retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async softDeletePayment(req, res, next) {
    try {
      const data = await financeModuleService.softDeletePayment(
        req.user,
        req.params.paymentId,
        req.body?.reason
      );
      return res.json({ success: true, message: 'Payment soft-deleted.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async runReminders(req, res, next) {
    try {
      const data = await financeModuleService.runReminders(req.user);
      return res.json({ success: true, message: 'Finance reminders processed.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }
}

module.exports = new FinanceModuleController();
