'use strict';

/**
 * Plot Module REST controller (admin).
 * Thin HTTP layer over plotApiService + lifecycle engine.
 */

const plotApiService = require('../services/plotInventory/plotApiService');
const { PlotLifecycleError } = require('../services/plotInventory/plotLifecycleErrors');

function sendError(res, error) {
  if (error instanceof PlotLifecycleError || error.code || error.status) {
    const status = error.status || 400;
    return res.status(status).json({
      success: false,
      message: error.message,
      code: error.code || undefined,
      errors: Array.isArray(error.errors) ? error.errors : [],
      details: error.details || undefined,
    });
  }
  throw error;
}

function actorId(req) {
  return req.user?.id || null;
}

class PlotModuleController {
  /** POST /v1/admin/plots */
  async create(req, res, next) {
    try {
      const data = await plotApiService.createPlot(req.body || {}, actorId(req));
      return res.status(201).json({
        success: true,
        message: 'Plot created.',
        data,
      });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** GET /v1/admin/plots */
  async list(req, res, next) {
    try {
      const data = await plotApiService.listPlots(req.query || {});
      return res.json({
        success: true,
        data: data.items,
        pagination: data.pagination,
      });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** GET /v1/admin/plots/:plotId */
  async getById(req, res, next) {
    try {
      const data = await plotApiService.getPlot(req.params.plotId);
      return res.json({ success: true, data });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** PUT /v1/admin/plots/:plotId */
  async update(req, res, next) {
    try {
      const data = await plotApiService.updatePlot(req.params.plotId, req.body || {}, actorId(req));
      return res.json({
        success: true,
        message: 'Plot updated.',
        data,
      });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** DELETE /v1/admin/plots/:plotId */
  async remove(req, res, next) {
    try {
      const data = await plotApiService.softDeletePlot(req.params.plotId, actorId(req));
      return res.json({
        success: true,
        message: 'Plot soft-deleted.',
        data,
      });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** POST /v1/admin/plots/:plotId/lifecycle */
  async changeLifecycle(req, res, next) {
    try {
      const data = await plotApiService.changeLifecycle(
        req.params.plotId,
        req.body || {},
        actorId(req)
      );
      return res.json({
        success: true,
        message: data.noop
          ? 'Lifecycle unchanged.'
          : `Lifecycle changed to ${data.to}.`,
        data,
      });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** GET /v1/admin/plots/:plotId/timeline */
  async getTimeline(req, res, next) {
    try {
      const data = await plotApiService.getTimeline(req.params.plotId, req.query || {});
      return res.json({ success: true, data });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** GET /v1/admin/plots/:plotId/status-history */
  async getStatusHistory(req, res, next) {
    try {
      const data = await plotApiService.getStatusHistory(req.params.plotId);
      return res.json({ success: true, data });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** GET /v1/admin/plots/:plotId/price-history */
  async getPriceHistory(req, res, next) {
    try {
      const data = await plotApiService.getPriceHistory(req.params.plotId);
      return res.json({ success: true, data });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** POST /v1/admin/plots/:plotId/price-history */
  async addPriceHistory(req, res, next) {
    try {
      const data = await plotApiService.addPriceHistory(
        req.params.plotId,
        req.body || {},
        actorId(req)
      );
      return res.status(201).json({
        success: true,
        message: 'Price history entry created.',
        data,
      });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** GET /v1/admin/plots/:plotId/ownership */
  async getOwnership(req, res, next) {
    try {
      const data = await plotApiService.getOwnershipRecords(req.params.plotId);
      return res.json({ success: true, data });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** POST /v1/admin/plots/:plotId/ownership */
  async addOwnership(req, res, next) {
    try {
      const data = await plotApiService.addOwnershipRecord(
        req.params.plotId,
        req.body || {},
        actorId(req)
      );
      return res.status(201).json({
        success: true,
        message: 'Ownership record created.',
        data,
      });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** GET /v1/admin/plots/:plotId/documents */
  async getDocuments(req, res, next) {
    try {
      const data = await plotApiService.getDocuments(req.params.plotId);
      return res.json({ success: true, data });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** POST /v1/admin/plots/:plotId/documents */
  async addDocument(req, res, next) {
    try {
      const data = await plotApiService.addDocument(
        req.params.plotId,
        req.body || {},
        actorId(req)
      );
      return res.status(201).json({
        success: true,
        message: 'Document created.',
        data,
      });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** GET /v1/admin/plots/:plotId/notes */
  async getNotes(req, res, next) {
    try {
      const data = await plotApiService.getNotes(req.params.plotId);
      return res.json({ success: true, data });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }

  /** POST /v1/admin/plots/:plotId/notes */
  async addNote(req, res, next) {
    try {
      const data = await plotApiService.addNote(
        req.params.plotId,
        req.body || {},
        actorId(req)
      );
      return res.status(201).json({
        success: true,
        message: 'Note created.',
        data,
      });
    } catch (error) {
      try { return sendError(res, error); } catch (err) { return next(err); }
    }
  }
}

module.exports = new PlotModuleController();
