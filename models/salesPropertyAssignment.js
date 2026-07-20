'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class SalesPropertyAssignment extends Model {
    static associate(models) {
      SalesPropertyAssignment.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      SalesPropertyAssignment.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      SalesPropertyAssignment.belongsTo(models.User, { foreignKey: 'assignedBy', as: 'assigner' });
    }
  }

  SalesPropertyAssignment.init({
    propertyId: { type: DataTypes.INTEGER, allowNull: false },
    assigneeUserId: { type: DataTypes.INTEGER, allowNull: false },
    assignedBy: DataTypes.INTEGER,
    assignedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    unassignedAt: DataTypes.DATE,
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    notes: DataTypes.TEXT,
  }, {
    sequelize,
    modelName: 'SalesPropertyAssignment',
    tableName: 'sales_property_assignments',
  });

  return SalesPropertyAssignment;
};
