'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class CustomerWishlist extends Model {
    static associate(models) {
      CustomerWishlist.belongsTo(models.User, {
        foreignKey: 'customerUserId',
        as: 'customer',
      });
      CustomerWishlist.belongsTo(models.Property, {
        foreignKey: 'propertyId',
        as: 'property',
      });
    }
  }

  CustomerWishlist.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    customerUserId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    propertyId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    notes: DataTypes.TEXT,
    deletedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'CustomerWishlist',
    tableName: 'customer_wishlists',
  });

  return CustomerWishlist;
};
