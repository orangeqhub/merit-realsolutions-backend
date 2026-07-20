'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class SiteVisitAssignment extends Model {
    static associate(models) {
      SiteVisitAssignment.belongsTo(models.SiteVisitRequest, { foreignKey: 'siteVisitRequestId', as: 'siteVisit' });
      SiteVisitAssignment.belongsTo(models.SiteVisitVehicleRequest, { foreignKey: 'vehicleRequestId', as: 'vehicleRequest' });
      SiteVisitAssignment.belongsTo(models.User, { foreignKey: 'assignedByUserId', as: 'assigner' });
    }
  }

  SiteVisitAssignment.init({
    uuid: { type: DataTypes.UUID, allowNull: false, unique: true, defaultValue: DataTypes.UUIDV4 },
    siteVisitRequestId: { type: DataTypes.INTEGER, allowNull: false },
    vehicleRequestId: DataTypes.INTEGER,
    vehicleName: DataTypes.STRING,
    vehicleNumber: DataTypes.STRING,
    driverName: DataTypes.STRING,
    driverMobile: DataTypes.STRING,
    pickupTime: DataTypes.STRING,
    pickupLocation: DataTypes.STRING,
    destination: DataTypes.STRING,
    meetingPoint: DataTypes.STRING,
    additionalNotes: DataTypes.TEXT,
    assignedByUserId: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'SiteVisitAssignment',
    tableName: 'site_visit_assignments',
  });

  return SiteVisitAssignment;
};
