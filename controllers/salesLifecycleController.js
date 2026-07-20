'use strict';

const salesLifecycleService = require('../services/salesLifecycleService');
const salesFollowUpService = require('../services/salesFollowUpService');
const salesNegotiationService = require('../services/salesNegotiationService');
const saleLegalDocumentService = require('../services/saleLegalDocumentService');
const { ROLES } = require('../constants/hierarchy');

function mapError(error, res, next) {
  const map = {
    JOURNEY_REQUIRED: [400, 'Customer journey is required.'],
    JOURNEY_NOT_FOUND: [404, 'Customer journey not found.'],
    FOLLOWUP_NOT_FOUND: [404, 'Follow-up not found.'],
    NEGOTIATION_NOT_FOUND: [404, 'Negotiation not found.'],
  };
  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }
  return next(error);
}

class SalesLifecycleController {
  async getLeadLifecycle(req, res, next) {
    try {
      let { customerId, propertyId } = req.query;
      if (req.user.role === ROLES.CUSTOMER) {
        customerId = req.user.id;
      }
      if (!customerId || !propertyId) {
        return res.status(400).json({ success: false, message: 'customerId and propertyId are required.', errors: [] });
      }
      const data = await salesLifecycleService.getLeadTimeline(Number(customerId), Number(propertyId));
      return res.json({ success: true, message: 'Lead lifecycle retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async reports(req, res, next) {
    try {
      const data = await salesLifecycleService.getLifecycleReports();
      return res.json({ success: true, message: 'Lifecycle reports retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async timeline(req, res, next) {
    try {
      const data = await salesLifecycleService.getUnifiedTimeline(req.params.siteVisitId, req.user);
      return res.json({ success: true, message: 'Timeline retrieved.', data });
    } catch (error) {
      const map = {
        SITE_VISIT_NOT_FOUND: [404, 'Site visit not found.'],
        ACCESS_DENIED: [403, 'You do not have permission to perform this action.'],
      };
      if (map[error.message]) {
        const [status, message] = map[error.message];
        return res.status(status).json({ success: false, message, errors: [] });
      }
      return next(error);
    }
  }

  async listFollowUps(req, res, next) {
    try {
      const data = await salesFollowUpService.list(req.query);
      return res.json({ success: true, message: 'Follow-ups retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async createFollowUp(req, res, next) {
    try {
      const data = await salesFollowUpService.create(req.user, req.body);
      return res.status(201).json({ success: true, message: 'Follow-up created.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async updateFollowUp(req, res, next) {
    try {
      const data = await salesFollowUpService.update(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Follow-up updated.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async completeFollowUp(req, res, next) {
    try {
      const data = await salesFollowUpService.complete(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Follow-up completed.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async rescheduleFollowUp(req, res, next) {
    try {
      const data = await salesFollowUpService.reschedule(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Follow-up rescheduled.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async cancelFollowUp(req, res, next) {
    try {
      const data = await salesFollowUpService.cancel(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Follow-up cancelled.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async listNegotiations(req, res, next) {
    try {
      const data = await salesNegotiationService.list(req.query);
      return res.json({ success: true, message: 'Negotiations retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async createNegotiation(req, res, next) {
    try {
      const data = await salesNegotiationService.create(req.user, req.body);
      return res.status(201).json({ success: true, message: 'Negotiation saved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async updateNegotiation(req, res, next) {
    try {
      const data = await salesNegotiationService.update(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Negotiation updated.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async listDocuments(req, res, next) {
    try {
      const data = await saleLegalDocumentService.list(req.query, req.user);
      return res.json({ success: true, message: 'Documents retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async createDocument(req, res, next) {
    try {
      const data = await saleLegalDocumentService.create(req.user, req.body);
      return res.status(201).json({ success: true, message: 'Document uploaded.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async completeRegistration(req, res, next) {
    try {
      const data = await saleLegalDocumentService.completeRegistration(req.user, req.body);
      return res.json({ success: true, message: 'Registration completed.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }
}

module.exports = new SalesLifecycleController();
