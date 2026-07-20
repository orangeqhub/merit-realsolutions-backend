'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class SalesAreaAssignment extends Model {
    static associate(models) {
      SalesAreaAssignment.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      SalesAreaAssignment.belongsTo(models.User, { foreignKey: 'assignedBy', as: 'assigner' });
    }
  }

  SalesAreaAssignment.init({
    assigneeUserId: { type: DataTypes.INTEGER, allowNull: false },
    state: { type: DataTypes.STRING, allowNull: false },
    city: DataTypes.STRING,
    locality: DataTypes.STRING,
    assignedBy: DataTypes.INTEGER,
    assignedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    unassignedAt: DataTypes.DATE,
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    notes: DataTypes.TEXT,
  }, {
    sequelize,
    modelName: 'SalesAreaAssignment',
    tableName: 'sales_area_assignments',
  });

  return SalesAreaAssignment;
};
