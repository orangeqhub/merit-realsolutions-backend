'use strict';

const {
  PropertyType,
  PropertySpecificationMaster,
  PropertyAmenityMaster,
} = require('../models');
const PROPERTY_SCHEMA = require('../seeds/propertySchemaSeed');

class PropertyCatalogService {
  async seedSchema() {
    for (const [typeIndex, entry] of PROPERTY_SCHEMA.entries()) {
      const [propertyType] = await PropertyType.findOrCreate({
        where: { name: entry.name },
        defaults: {
          name: entry.name,
          category: entry.category,
        },
      });

      if (propertyType.category !== entry.category) {
        await propertyType.update({ category: entry.category });
      }

      for (const [specIndex, specName] of entry.specifications.entries()) {
        const [spec] = await PropertySpecificationMaster.findOrCreate({
          where: {
            propertyTypeId: propertyType.id,
            name: specName,
          },
          defaults: {
            propertyTypeId: propertyType.id,
            name: specName,
            sortOrder: specIndex,
          },
        });
        if (spec.sortOrder !== specIndex) {
          await spec.update({ sortOrder: specIndex });
        }
      }

      for (const [amenityIndex, amenityName] of entry.amenities.entries()) {
        const [amenity] = await PropertyAmenityMaster.findOrCreate({
          where: {
            propertyTypeId: propertyType.id,
            name: amenityName,
          },
          defaults: {
            propertyTypeId: propertyType.id,
            name: amenityName,
            sortOrder: amenityIndex,
          },
        });
        if (amenity.sortOrder !== amenityIndex) {
          await amenity.update({ sortOrder: amenityIndex });
        }
      }
    }
  }

  async listTypes() {
    return PropertyType.findAll({
      order: [['id', 'ASC']],
      attributes: ['id', 'name', 'category'],
    });
  }

  async getTypeById(id) {
    return PropertyType.findByPk(id, {
      attributes: ['id', 'name', 'category'],
    });
  }

  async listSpecifications(propertyTypeId) {
    return PropertySpecificationMaster.findAll({
      where: { propertyTypeId },
      order: [['sortOrder', 'ASC'], ['id', 'ASC']],
      attributes: ['id', 'propertyTypeId', 'name', 'sortOrder'],
    });
  }

  async listAmenities(propertyTypeId) {
    return PropertyAmenityMaster.findAll({
      where: { propertyTypeId },
      order: [['sortOrder', 'ASC'], ['id', 'ASC']],
      attributes: ['id', 'propertyTypeId', 'name', 'sortOrder'],
    });
  }

  async getCatalogForType(propertyTypeId) {
    const type = await this.getTypeById(propertyTypeId);
    if (!type) return null;

    const [specifications, amenities] = await Promise.all([
      this.listSpecifications(propertyTypeId),
      this.listAmenities(propertyTypeId),
    ]);

    return {
      ...type.get({ plain: true }),
      specifications,
      amenities,
    };
  }
}

module.exports = new PropertyCatalogService();
