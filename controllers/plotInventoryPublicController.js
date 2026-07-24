'use strict';

const plotInventoryPublicService = require('../services/plotInventory/plotInventoryPublicService');

class PlotInventoryPublicController {
  async listVentureLayouts(req, res, next) {
    try {
      const layouts = await plotInventoryPublicService.listLayoutsByVenture(req.params.ventureId);
      return res.json({
        success: true,
        message: 'Layouts retrieved.',
        data: layouts,
      });
    } catch (error) {
      return next(error);
    }
  }

  async getLayout(req, res, next) {
    try {
      const layout = await plotInventoryPublicService.getLayoutDetail(req.params.layoutId);
      return res.json({
        success: true,
        message: 'Layout retrieved.',
        data: layout,
      });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new PlotInventoryPublicController();
