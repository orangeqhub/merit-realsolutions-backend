'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PartnerPropertyAssignment extends Model {
    static associate(models) {
      PartnerPropertyAssignment.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      PartnerPropertyAssignment.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      PartnerPropertyAssignment.belongsTo(models.User, { foreignKey: 'assignedBy', as: 'assigner' });
    }
  }

  PartnerPropertyAssignment.init({
    propertyId: { type: DataTypes.INTEGER, allowNull: false },
    assigneeUserId: { type: DataTypes.INTEGER, allowNull: false },
    assignedBy: DataTypes.INTEGER,
    assignedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    unassignedAt: DataTypes.DATE,
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    notes: DataTypes.TEXT,
  }, {
    sequelize,
    modelName: 'PartnerPropertyAssignment',
    tableName: 'partner_property_assignments',
  });

  return PartnerPropertyAssignment;
};
