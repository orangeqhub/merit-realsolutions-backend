'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class SalesVentureAssignment extends Model {
    static associate(models) {
      SalesVentureAssignment.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      SalesVentureAssignment.belongsTo(models.User, { foreignKey: 'assignedBy', as: 'assigner' });
    }
  }

  SalesVentureAssignment.init({
    ventureRef: { type: DataTypes.STRING, allowNull: false },
    ventureName: { type: DataTypes.STRING, allowNull: false },
    ventureCode: DataTypes.STRING,
    state: DataTypes.STRING,
    city: DataTypes.STRING,
    locality: DataTypes.STRING,
    assigneeUserId: { type: DataTypes.INTEGER, allowNull: false },
    assignedBy: DataTypes.INTEGER,
    assignedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    unassignedAt: DataTypes.DATE,
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    notes: DataTypes.TEXT,
  }, {
    sequelize,
    modelName: 'SalesVentureAssignment',
    tableName: 'sales_venture_assignments',
  });

  return SalesVentureAssignment;
};
