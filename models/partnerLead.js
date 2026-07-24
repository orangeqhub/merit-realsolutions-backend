'use strict';
const { Model } = require('sequelize');
const { LEAD_STATUSES } = require('../constants/salesCrm');

module.exports = (sequelize, DataTypes) => {
  class PartnerLead extends Model {
    static associate(models) {
      PartnerLead.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      PartnerLead.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      PartnerLead.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      PartnerLead.hasMany(models.PartnerFollowup, { foreignKey: 'leadId', as: 'followups' });
      PartnerLead.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    }
  }

  PartnerLead.init({
    uuid: { type: DataTypes.UUID, allowNull: false, unique: true, defaultValue: DataTypes.UUIDV4 },
    leadCode: { type: DataTypes.STRING, allowNull: false, unique: true },
    name: { type: DataTypes.STRING, allowNull: false },
    email: DataTypes.STRING,
    mobile: DataTypes.STRING,
    source: DataTypes.STRING,
    status: { type: DataTypes.ENUM(...LEAD_STATUSES), allowNull: false, defaultValue: 'NEW' },
    budget: DataTypes.DECIMAL(14, 2),
    propertyId: DataTypes.INTEGER,
    ventureRef: DataTypes.STRING,
    ventureName: DataTypes.STRING,
    layoutRef: DataTypes.STRING,
    layoutName: DataTypes.STRING,
    plotRef: DataTypes.STRING,
    plotNumber: DataTypes.STRING,
    customerUserId: DataTypes.INTEGER,
    assigneeUserId: DataTypes.INTEGER,
    remarks: DataTypes.TEXT,
    expectedCloseDate: DataTypes.DATEONLY,
    createdBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'PartnerLead',
    tableName: 'partner_leads',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return PartnerLead;
};
