'use strict';

const { Model } = require('sequelize');
const { ALL_LIFECYCLE_STAGES } = require('../constants/leadLifecycle');

module.exports = (sequelize, DataTypes) => {
  class LeadLifecycleHistory extends Model {
    static associate(models) {
      LeadLifecycleHistory.belongsTo(models.LeadLifecycle, { foreignKey: 'leadLifecycleId', as: 'lifecycle' });
      LeadLifecycleHistory.belongsTo(models.User, { foreignKey: 'changedBy', as: 'changedByUser' });
    }
  }

  LeadLifecycleHistory.init({
    leadLifecycleId: { type: DataTypes.INTEGER, allowNull: false },
    previousStage: DataTypes.STRING(48),
    newStage: {
      type: DataTypes.STRING(48),
      allowNull: false,
      validate: { isIn: [ALL_LIFECYCLE_STAGES] },
    },
    changedBy: DataTypes.INTEGER,
    changedByRole: DataTypes.STRING(32),
    changedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    remarks: DataTypes.TEXT,
    sourceModule: DataTypes.STRING(64),
    metadata: DataTypes.JSONB,
  }, {
    sequelize,
    modelName: 'LeadLifecycleHistory',
    tableName: 'lead_lifecycle_history',
  });

  return LeadLifecycleHistory;
};
