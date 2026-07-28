'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class CompanyVenture extends Model {
    static associate(models) {
      CompanyVenture.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    }
  }

  CompanyVenture.init({
    refId: { type: DataTypes.STRING, allowNull: false, unique: true },
    name: { type: DataTypes.STRING, allowNull: false },
    code: DataTypes.STRING,
    state: { type: DataTypes.STRING, allowNull: false },
    district: DataTypes.STRING,
    city: DataTypes.STRING,
    locality: DataTypes.STRING,
    propertyType: DataTypes.STRING,
    basePrice: DataTypes.DECIMAL(15, 2),
    currentPrice: DataTypes.DECIMAL(15, 2),
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    metadata: { type: DataTypes.JSONB, defaultValue: {} },
    createdBy: DataTypes.INTEGER,

    // Phase 1 Venture redesign (additive — legacy columns above retained for BC)
    country: { type: DataTypes.STRING(64), defaultValue: 'India' },
    address: DataTypes.TEXT,
    landmark: DataTypes.STRING,
    mapUrl: DataTypes.TEXT,
    latitude: DataTypes.STRING(64),
    longitude: DataTypes.STRING(64),
    launchDate: DataTypes.DATEONLY,
    possessionDate: DataTypes.DATEONLY,
    shortDescription: DataTypes.TEXT,
    detailedDescription: DataTypes.TEXT,
    pricePerSqYard: DataTypes.DECIMAL(15, 2),
    registrationCharges: DataTypes.DECIMAL(15, 2),
    maintenanceCharges: DataTypes.DECIMAL(15, 2),
    priceVisibility: { type: DataTypes.STRING(32), defaultValue: 'PUBLIC' },
    lifecycleStatus: { type: DataTypes.STRING(32), defaultValue: 'Draft' },
    publishStatus: { type: DataTypes.STRING(32), defaultValue: 'DRAFT' },
    featured: { type: DataTypes.BOOLEAN, defaultValue: false },
    showOnWebsite: { type: DataTypes.BOOLEAN, defaultValue: true },
    displayOrder: { type: DataTypes.INTEGER, defaultValue: 0 },
    slug: DataTypes.STRING,
    metaTitle: DataTypes.STRING,
    metaDescription: DataTypes.TEXT,
    keywords: DataTypes.TEXT,
    banner: DataTypes.STRING(512),
    cover: DataTypes.STRING(512),
    brochure: DataTypes.STRING(512),
    introVideo: DataTypes.STRING(512),
  }, {
    sequelize,
    modelName: 'CompanyVenture',
    tableName: 'company_ventures',
  });

  return CompanyVenture;
};
