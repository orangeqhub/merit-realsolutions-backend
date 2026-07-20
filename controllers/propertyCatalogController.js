'use strict';
const propertyCatalogService = require('../services/propertyCatalogService');

class PropertyCatalogController {
  async listTypes(req, res, next) {
    try {
      const types = await propertyCatalogService.listTypes();
      return res.status(200).json({
        success: true,
        message: 'Property types retrieved successfully.',
        data: types,
      });
    } catch (error) {
      next(error);
    }
  }

  async getCatalog(req, res, next) {
    try {
      const catalog = await propertyCatalogService.getCatalogForType(req.params.typeId);
      if (!catalog) {
        return res.status(404).json({
          success: false,
          message: 'Property type not found.',
          errors: [],
        });
      }
      return res.status(200).json({
        success: true,
        message: 'Property catalog retrieved successfully.',
        data: catalog,
      });
    } catch (error) {
      next(error);
    }
  }

  async listSpecifications(req, res, next) {
    try {
      const type = await propertyCatalogService.getTypeById(req.params.typeId);
      if (!type) {
        return res.status(404).json({
          success: false,
          message: 'Property type not found.',
          errors: [],
        });
      }
      const specifications = await propertyCatalogService.listSpecifications(type.id);
      return res.status(200).json({
        success: true,
        message: 'Property specifications retrieved successfully.',
        data: specifications,
      });
    } catch (error) {
      next(error);
    }
  }

  async listAmenities(req, res, next) {
    try {
      const type = await propertyCatalogService.getTypeById(req.params.typeId);
      if (!type) {
        return res.status(404).json({
          success: false,
          message: 'Property type not found.',
          errors: [],
        });
      }
      const amenities = await propertyCatalogService.listAmenities(type.id);
      return res.status(200).json({
        success: true,
        message: 'Property amenities retrieved successfully.',
        data: amenities,
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new PropertyCatalogController();
