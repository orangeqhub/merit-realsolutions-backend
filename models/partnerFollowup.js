'use strict';
const { Model } = require('sequelize');
const { FOLLOWUP_STATUSES } = require('../constants/salesCrm');

module.exports = (sequelize, DataTypes) => {
  class PartnerFollowup extends Model {
    static associate(models) {
      PartnerFollowup.belongsTo(models.PartnerLead, { foreignKey: 'leadId', as: 'lead' });
      PartnerFollowup.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    }
  }

  PartnerFollowup.init({
    leadId: { type: DataTypes.INTEGER, allowNull: false },
    followUpDate: { type: DataTypes.DATEONLY, allowNull: false },
    followUpTime: DataTypes.STRING,
    notes: DataTypes.TEXT,
    channel: { type: DataTypes.STRING, allowNull: true, defaultValue: 'CALL' },
    status: { type: DataTypes.ENUM(...FOLLOWUP_STATUSES), allowNull: false, defaultValue: 'PENDING' },
    reminderAt: DataTypes.DATE,
    createdBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'PartnerFollowup',
    tableName: 'partner_followups',
  });

  return PartnerFollowup;
};
