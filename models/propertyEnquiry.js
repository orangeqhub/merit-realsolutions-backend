'use strict';
const { Model } = require('sequelize');

const ENQUIRY_STATUSES = ['NEW', 'ASSIGNED', 'APPROVED', 'REJECTED', 'CONVERTED', 'CLOSED'];
const ENQUIRY_PURPOSES = ['BUY', 'INVESTMENT', 'COMMERCIAL', 'GENERAL'];

module.exports = (sequelize, DataTypes) => {
  class PropertyEnquiry extends Model {
    static associate(models) {
      PropertyEnquiry.belongsTo(models.Property, {
        foreignKey: 'propertyId',
        as: 'property'
      });
      PropertyEnquiry.belongsTo(models.User, {
        foreignKey: 'assigneeUserId',
        as: 'assignee',
      });
      PropertyEnquiry.belongsTo(models.User, {
        foreignKey: 'customerUserId',
        as: 'customer',
      });
    }
  }

  PropertyEnquiry.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false
    },
    mobile: {
      type: DataTypes.STRING,
      allowNull: false
    },
    alternateMobile: DataTypes.STRING,
    email: DataTypes.STRING,
    city: DataTypes.STRING,
    state: DataTypes.STRING,
    message: DataTypes.TEXT,
    propertyId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    assigneeUserId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    purpose: {
      type: DataTypes.ENUM(...ENQUIRY_PURPOSES),
      allowNull: true,
    },
    needSiteVisit: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    preferredSiteVisitDate: DataTypes.DATEONLY,
    preferredTime: DataTypes.STRING,
    vehiclePreference: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'COMPANY' },
    pickupAddress: DataTypes.TEXT,
    pickupLandmark: DataTypes.STRING,
    selfArrangementConfirmed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    expectedArrivalTime: DataTypes.STRING,
    transportRemarks: DataTypes.TEXT,
    additionalNotes: DataTypes.TEXT,
    assignmentSource: DataTypes.STRING,
    status: {
      type: DataTypes.ENUM(...ENQUIRY_STATUSES),
      allowNull: false,
      defaultValue: 'NEW'
    },
    deletedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'PropertyEnquiry',
    tableName: 'PropertyEnquiries'
  });

  PropertyEnquiry.STATUSES = ENQUIRY_STATUSES;
  PropertyEnquiry.PURPOSES = ENQUIRY_PURPOSES;

  return PropertyEnquiry;
};
