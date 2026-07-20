'use strict';
const { Model } = require('sequelize');
const { CUSTOMER_STATUSES } = require('../constants/salesCrm');

module.exports = (sequelize, DataTypes) => {
  class PartnerCustomer extends Model {
    static associate(models) {
      PartnerCustomer.hasMany(models.PartnerCustomerAssignment, { foreignKey: 'customerId', as: 'assignments' });
      PartnerCustomer.hasMany(models.PartnerLead, { foreignKey: 'customerId', as: 'leads' });
    }
  }

  PartnerCustomer.init({
    uuid: { type: DataTypes.UUID, allowNull: false, unique: true, defaultValue: DataTypes.UUIDV4 },
    customerCode: { type: DataTypes.STRING, allowNull: false, unique: true },
    name: { type: DataTypes.STRING, allowNull: false },
    email: DataTypes.STRING,
    mobile: DataTypes.STRING,
    alternateMobile: DataTypes.STRING,
    city: DataTypes.STRING,
    state: DataTypes.STRING,
    address: DataTypes.TEXT,
    source: DataTypes.STRING,
    status: { type: DataTypes.ENUM(...CUSTOMER_STATUSES), allowNull: false, defaultValue: 'PROSPECT' },
    notes: DataTypes.TEXT,
    createdBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'PartnerCustomer',
    tableName: 'partner_customers',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return PartnerCustomer;
};
