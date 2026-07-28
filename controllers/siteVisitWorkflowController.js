'use strict';

const siteVisitWorkflowService = require('../services/siteVisitWorkflowService');
const siteVisitAccessService = require('../services/siteVisitAccessService');

function mapError(error, res, next) {
  const map = {
    SITE_VISIT_NOT_FOUND: [404, 'Site visit not found.'],
    VEHICLE_REQUEST_NOT_FOUND: [404, 'Vehicle request not found.'],
    ASSIGNMENT_NOT_FOUND: [404, 'Vehicle assignment not found.'],
    SELF_ARRANGEMENT_CONFIRMATION_REQUIRED: [400, 'Self vehicle confirmation is required.'],
    ACCESS_DENIED: [403, 'You do not have permission to perform this action.'],
  };
  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }
  return next(error);
}

class SiteVisitWorkflowController {
  async get(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.getByKey(req.params.id, req.user);
      if (!data) return res.status(404).json({ success: false, message: 'Site visit not found.', errors: [] });
      return res.json({ success: true, message: 'Site visit retrieved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async list(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.listForActor(req.user, req.query);
      return res.json({ success: true, message: 'Site visits retrieved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async calendar(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.calendarEvents(req.user, req.query.from, req.query.to);
      return res.json({ success: true, message: 'Calendar events retrieved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async contactCustomer(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.markSalesContacted(req.params.id, req.user, req.body.notes);
      return res.json({ success: true, message: 'Customer contact recorded.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async confirmCustomer(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.confirmCustomer(req.params.id, req.user, req.body.notes);
      return res.json({ success: true, message: 'Customer confirmation recorded.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async requestVehicle(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.requestVehicle(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Vehicle request submitted.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async approveVehicle(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.approveVehicle(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Vehicle request approved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async rejectVehicle(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.rejectVehicle(req.params.id, req.user, req.body.reason);
      return res.json({ success: true, message: 'Vehicle request rejected.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async updateStatus(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.updateStatus(req.params.id, req.user, req.body.status, req.body.notes);
      return res.json({ success: true, message: 'Site visit status updated.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async updateOutcome(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.updateOutcome(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Visit outcome updated.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async reschedule(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.reschedule(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Site visit rescheduled.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async addNote(req, res, next) {
    try {
      const record = await siteVisitWorkflowService.resolveRequest(req.params.id);
      if (!record) {
        return res.status(404).json({ success: false, message: 'Site visit not found.', errors: [] });
      }
      await siteVisitAccessService.assertCanManage(req.user, record);
      await siteVisitWorkflowService.addNote(record.id, req.user, req.body.content, req.body.noteType);
      const data = await siteVisitWorkflowService.getByKey(record.id, req.user);
      return res.json({ success: true, message: 'Note added.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async assignVehicle(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.assignVehicle(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Vehicle assigned and visit confirmed.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async updateAssignment(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.updateAssignment(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Vehicle assignment updated.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async listVehicleRequests(req, res, next) {
    try {
      const data = await siteVisitWorkflowService.listVehicleRequests(req.user);
      return res.json({ success: true, message: 'Vehicle requests retrieved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }
}

module.exports = new SiteVisitWorkflowController();
