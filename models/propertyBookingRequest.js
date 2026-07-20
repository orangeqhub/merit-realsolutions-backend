'use strict';
const { Model } = require('sequelize');

const BOOKING_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];

module.exports = (sequelize, DataTypes) => {
  class PropertyBookingRequest extends Model {
    static associate(models) {
      PropertyBookingRequest.belongsTo(models.Property, {
        foreignKey: 'propertyId',
        as: 'property'
      });
      PropertyBookingRequest.belongsTo(models.User, {
        foreignKey: 'assigneeUserId',
        as: 'assignee',
      });
    }
  }

  PropertyBookingRequest.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4
    },
    customerName: {
      type: DataTypes.STRING,
      allowNull: false
    },
    mobile: {
      type: DataTypes.STRING,
      allowNull: false
    },
    email: DataTypes.STRING,
    propertyId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    preferredVisitDate: DataTypes.DATEONLY,
    comments: DataTypes.TEXT,
    assigneeUserId: DataTypes.INTEGER,
    status: {
      type: DataTypes.ENUM(...BOOKING_STATUSES),
      allowNull: false,
      defaultValue: 'PENDING'
    }
  }, {
    sequelize,
    modelName: 'PropertyBookingRequest',
    tableName: 'PropertyBookingRequests'
  });

  PropertyBookingRequest.STATUSES = BOOKING_STATUSES;

  return PropertyBookingRequest;
};
