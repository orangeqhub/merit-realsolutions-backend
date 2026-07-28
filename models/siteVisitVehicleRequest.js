'use strict';

const { Model } = require('sequelize');
const { VEHICLE_REQUEST_STATUSES } = require('../constants/siteVisitWorkflow');

module.exports = (sequelize, DataTypes) => {
  class SiteVisitVehicleRequest extends Model {
    static associate(models) {
      SiteVisitVehicleRequest.belongsTo(models.SiteVisitRequest, { foreignKey: 'siteVisitRequestId', as: 'siteVisit' });
      SiteVisitVehicleRequest.belongsTo(models.User, { foreignKey: 'requestedByUserId', as: 'requester' });
      SiteVisitVehicleRequest.belongsTo(models.User, { foreignKey: 'reviewedByUserId', as: 'reviewer' });
      SiteVisitVehicleRequest.hasOne(models.SiteVisitAssignment, { foreignKey: 'vehicleRequestId', as: 'assignment' });
    }
  }

  SiteVisitVehicleRequest.init({
    uuid: { type: DataTypes.UUID, allowNull: false, unique: true, defaultValue: DataTypes.UUIDV4 },
    siteVisitRequestId: { type: DataTypes.INTEGER, allowNull: false },
    visitDate: { type: DataTypes.DATEONLY, allowNull: false },
    visitTime: { type: DataTypes.STRING, allowNull: false },
    pickupLocation: DataTypes.STRING,
    pickupAddress: DataTypes.TEXT,
    propertyLocation: DataTypes.STRING,
    numberOfVisitors: { type: DataTypes.INTEGER, defaultValue: 1 },
    specialInstructions: DataTypes.TEXT,
    remarks: DataTypes.TEXT,
    vehiclePreference: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'COMPANY' },
    selfArrangementConfirmed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    expectedArrivalTime: DataTypes.STRING,
    status: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'PENDING',
      validate: { isIn: [VEHICLE_REQUEST_STATUSES] },
    },
    requestedByUserId: DataTypes.INTEGER,
    reviewedByUserId: DataTypes.INTEGER,
    reviewedAt: DataTypes.DATE,
    rejectionReason: DataTypes.TEXT,
  }, {
    sequelize,
    modelName: 'SiteVisitVehicleRequest',
    tableName: 'site_visit_vehicle_requests',
  });

  return SiteVisitVehicleRequest;
};
