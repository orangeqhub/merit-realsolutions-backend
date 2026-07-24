'use strict';

const { Model } = require('sequelize');

const { FINANCE_DOCUMENT_TYPES } = require('../constants/finance');

const DOCUMENT_TYPES = FINANCE_DOCUMENT_TYPES;

module.exports = (sequelize, DataTypes) => {
  class SaleLegalDocument extends Model {
    static associate(models) {
      SaleLegalDocument.belongsTo(models.CustomerSalesJourney, { foreignKey: 'journeyId', as: 'journey' });
      SaleLegalDocument.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      SaleLegalDocument.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      SaleLegalDocument.belongsTo(models.User, { foreignKey: 'uploadedByUserId', as: 'uploadedBy' });
      SaleLegalDocument.belongsTo(models.SaleLegalDocument, {
        foreignKey: 'previousDocumentId',
        as: 'previousVersion',
      });
    }
  }

  SaleLegalDocument.init({
    journeyId: DataTypes.INTEGER,
    bookingId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    documentType: {
      type: DataTypes.STRING(32),
      allowNull: false,
      validate: { isIn: [DOCUMENT_TYPES] },
    },
    title: { type: DataTypes.STRING, allowNull: false },
    fileUrl: { type: DataTypes.STRING, allowNull: false },
    fileName: DataTypes.STRING,
    version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    previousDocumentId: DataTypes.INTEGER,
    visibleToCustomer: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    uploadedByUserId: DataTypes.INTEGER,
    deletedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'SaleLegalDocument',
    tableName: 'sale_legal_documents',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return SaleLegalDocument;
};
