'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class BookingSetting extends Model {
    static associate() {}
  }

  BookingSetting.init({
    bookingValidityDays: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 15
    },
    gstPercent: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 0
    },
    bookingAmountPercent: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 10
    }
  }, {
    sequelize,
    modelName: 'BookingSetting',
    tableName: 'BookingSettings'
  });

  return BookingSetting;
};
