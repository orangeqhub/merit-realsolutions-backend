'use strict';

const { Model } = require('sequelize');
const { REGISTRATION_STATUSES } = require('../constants/finance');

module.exports = (sequelize, DataTypes) => {
  class PlotRegistration extends Model {
    static associate(models) {
      PlotRegistration.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      PlotRegistration.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      PlotRegistration.belongsTo(models.User, { foreignKey: 'executiveUserId', as: 'executive' });
      PlotRegistration.belongsTo(models.User, { foreignKey: 'createdByUserId', as: 'createdBy' });
      PlotRegistration.belongsTo(models.User, { foreignKey: 'updatedByUserId', as: 'updatedBy' });
    }
  }

  PlotRegistration.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    registrationNumber: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    bookingId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    customerUserId: DataTypes.INTEGER,
    customerName: DataTypes.STRING,
    mobile: DataTypes.STRING,
    ventureRef: DataTypes.STRING,
    ventureName: DataTypes.STRING,
    layoutRef: DataTypes.STRING,
    layoutName: DataTypes.STRING,
    plotRef: DataTypes.STRING,
    plotNumber: DataTypes.STRING,
    registrationDate: DataTypes.DATEONLY,
    scheduledAt: DataTypes.DATE,
    registrationOffice: DataTypes.STRING,
    executiveUserId: DataTypes.INTEGER,
    registrationCharges: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    stampDuty: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    status: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'PENDING',
      validate: { isIn: [REGISTRATION_STATUSES] },
    },
    remarks: DataTypes.TEXT,
    metadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdByUserId: DataTypes.INTEGER,
    updatedByUserId: DataTypes.INTEGER,
    deletedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'PlotRegistration',
    tableName: 'plot_registrations',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return PlotRegistration;
};
