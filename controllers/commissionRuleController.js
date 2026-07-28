'use strict';

const commissionRuleService = require('../services/commissionRuleService');

const errors = {
  COMMISSION_RULE_NOT_FOUND: [404, 'Commission rule not found.'],
  INVALID_COMMISSION_EMPLOYEE: [400, 'Select a valid sales employee, agent, team leader, or channel partner.'],
  EMPLOYEE_ROLE_MISMATCH: [400, 'The selected role does not match the sales person.'],
  INVALID_COMMISSION_VALUE: [400, 'Commission value must be zero or greater.'],
  INVALID_COMMISSION_TYPE: [400, 'Invalid commission type.'],
  INVALID_PERCENTAGE: [400, 'Percentage commission must be between 0.01% and 100%.'],
  EFFECTIVE_FROM_REQUIRED: [400, 'Effective From is required.'],
  INVALID_EFFECTIVE_DATES: [400, 'Effective To cannot be before Effective From.'],
  INVALID_PRIORITY: [400, 'Priority must be a whole number of at least 1.'],
  INVALID_RULE_STATUS: [400, 'Invalid commission rule status.'],
  ACTIVE_RULE_OVERLAP: [409, 'Only one active commission rule is allowed for this person during overlapping dates.'],
};

function respondError(error, res, next) {
  const match = errors[error.message];
  if (match) return res.status(match[0]).json({ success: false, message: match[1], errors: [] });
  return next(error);
}

class CommissionRuleController {
  async list(req, res, next) { try { res.json({ success: true, data: await commissionRuleService.list(req.query) }); } catch (error) { respondError(error, res, next); } }
  async stats(req, res, next) { try { res.json({ success: true, data: await commissionRuleService.stats() }); } catch (error) { respondError(error, res, next); } }
  async create(req, res, next) { try { res.status(201).json({ success: true, data: await commissionRuleService.create(req.body, req.user.id) }); } catch (error) { respondError(error, res, next); } }
  async update(req, res, next) { try { res.json({ success: true, data: await commissionRuleService.update(req.params.id, req.body, req.user.id) }); } catch (error) { respondError(error, res, next); } }
  async setStatus(req, res, next) { try { res.json({ success: true, data: await commissionRuleService.setStatus(req.params.id, req.body.status, req.user.id) }); } catch (error) { respondError(error, res, next); } }
  async remove(req, res, next) { try { await commissionRuleService.remove(req.params.id); res.status(204).send(); } catch (error) { respondError(error, res, next); } }
}

module.exports = new CommissionRuleController();
