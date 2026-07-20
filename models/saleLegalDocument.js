'use strict';

const { Model } = require('sequelize');

const DOCUMENT_TYPES = ['SALE_AGREEMENT', 'REGISTRATION', 'RECEIPT', 'TAX', 'LEGAL', 'NOC'];

module.exports = (sequelize, DataTypes) => {
  class SaleLegalDocument extends Model {
    static associate(models) {
      SaleLegalDocument.belongsTo(models.CustomerSalesJourney, { foreignKey: 'journeyId', as: 'journey' });
      SaleLegalDocument.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      SaleLegalDocument.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      SaleLegalDocument.belongsTo(models.User, { foreignKey: 'uploadedByUserId', as: 'uploadedBy' });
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
    visibleToCustomer: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    uploadedByUserId: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'SaleLegalDocument',
    tableName: 'sale_legal_documents',
  });

  return SaleLegalDocument;
};
