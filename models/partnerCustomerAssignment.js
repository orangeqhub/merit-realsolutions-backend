'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PartnerCustomerAssignment extends Model {
    static associate(models) {
      PartnerCustomerAssignment.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      PartnerCustomerAssignment.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      PartnerCustomerAssignment.belongsTo(models.User, { foreignKey: 'assignedBy', as: 'assigner' });
    }
  }

  PartnerCustomerAssignment.init({
    customerUserId: { type: DataTypes.INTEGER, allowNull: false },
    assigneeUserId: { type: DataTypes.INTEGER, allowNull: false },
    assignedBy: DataTypes.INTEGER,
    assignedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    unassignedAt: DataTypes.DATE,
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    notes: DataTypes.TEXT,
  }, {
    sequelize,
    modelName: 'PartnerCustomerAssignment',
    tableName: 'partner_customer_assignments',
  });

  return PartnerCustomerAssignment;
};
