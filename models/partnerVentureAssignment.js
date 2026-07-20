'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PartnerVentureAssignment extends Model {
    static associate(models) {
      PartnerVentureAssignment.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      PartnerVentureAssignment.belongsTo(models.User, { foreignKey: 'assignedBy', as: 'assigner' });
    }
  }

  PartnerVentureAssignment.init({
    ventureRef: { type: DataTypes.STRING, allowNull: false },
    ventureName: { type: DataTypes.STRING, allowNull: false },
    ventureCode: DataTypes.STRING,
    assigneeUserId: { type: DataTypes.INTEGER, allowNull: false },
    assignedBy: DataTypes.INTEGER,
    assignedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    unassignedAt: DataTypes.DATE,
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    notes: DataTypes.TEXT,
  }, {
    sequelize,
    modelName: 'PartnerVentureAssignment',
    tableName: 'partner_venture_assignments',
  });

  return PartnerVentureAssignment;
};
