'use strict';
const { Model } = require('sequelize');
const { CONTENT_STATUSES, TESTIMONIAL_CUSTOMER_TYPES } = require('../constants/websiteContent');

module.exports = (sequelize, DataTypes) => {
  class WebsiteTestimonial extends Model {
    static associate(models) {
      WebsiteTestimonial.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      WebsiteTestimonial.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    }
  }

  WebsiteTestimonial.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    customerImage: DataTypes.STRING,
    customerName: { type: DataTypes.STRING, allowNull: false },
    city: DataTypes.STRING,
    state: DataTypes.STRING,
    rating: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
    customerType: {
      type: DataTypes.ENUM(...TESTIMONIAL_CUSTOMER_TYPES),
      allowNull: false,
      defaultValue: 'BUYER',
    },
    testimonial: { type: DataTypes.TEXT, allowNull: false },
    propertyPurchased: DataTypes.STRING,
    displayOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    featured: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    status: {
      type: DataTypes.ENUM(...CONTENT_STATUSES),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    websiteVisible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdBy: DataTypes.INTEGER,
    updatedBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'WebsiteTestimonial',
    tableName: 'website_testimonials',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return WebsiteTestimonial;
};
