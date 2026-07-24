'use strict';
const { Model } = require('sequelize');
const bcrypt = require('bcryptjs');
const { ROLE_LIST, USER_STATUSES } = require('../constants/hierarchy');

module.exports = (sequelize, DataTypes) => {
  class User extends Model {
    static associate(models) {
      User.belongsTo(models.User, { foreignKey: 'managerId', as: 'manager' });
      User.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      User.hasMany(models.User, { foreignKey: 'managerId', as: 'directReports' });
    }

    async checkPassword(password) {
      return bcrypt.compare(password, this.password);
    }

    toSafeJSON() {
      const values = { ...this.get() };
      delete values.password;
      return values;
    }
  }

  User.init({
    employeeCode: {
      type: DataTypes.STRING,
      unique: true,
      allowNull: true,
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    mobile: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    email: {
      type: DataTypes.STRING,
      allowNull: true,
      unique: true,
    },
    username: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    password: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    role: {
      type: DataTypes.ENUM(...ROLE_LIST),
      allowNull: false,
      defaultValue: 'CUSTOMER',
    },
    managerId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    createdBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    areaId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM(...USER_STATUSES),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    mustChangePassword: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    isFirstLogin: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    passwordChangedAt: DataTypes.DATE,
    lastLoginAt: DataTypes.DATE,
    failedLoginAttempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    accountLockedUntil: DataTypes.DATE,
    profilePhoto: DataTypes.STRING,
    address: DataTypes.TEXT,
    city: DataTypes.STRING,
    state: DataTypes.STRING,
    pincode: DataTypes.STRING,
    houseNumber: DataTypes.STRING,
    street: DataTypes.STRING,
    locality: DataTypes.STRING,
    district: DataTypes.STRING,
    country: {
      type: DataTypes.STRING,
      defaultValue: 'India',
    },
    bio: DataTypes.TEXT,
    emergencyContact: DataTypes.STRING,
    alternateMobile: DataTypes.STRING,
    gender: DataTypes.STRING,
    dateOfBirth: DataTypes.DATEONLY,
    occupation: DataTypes.STRING,
    aadhaarNumber: DataTypes.STRING,
    panNumber: DataTypes.STRING,
    agencyName: DataTypes.STRING,
    gstNumber: DataTypes.STRING,
    reraNumber: DataTypes.STRING,
    bankAccountNumber: DataTypes.STRING,
    bankIfsc: DataTypes.STRING,
    bankName: DataTypes.STRING,
    bankAccountHolder: DataTypes.STRING,
    agentApprovedAt: DataTypes.DATE,
    agentApprovedBy: DataTypes.INTEGER,
    customerType: DataTypes.STRING,
    customerNotes: DataTypes.TEXT,
    createdByRole: DataTypes.STRING,
    documents: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
  }, {
    sequelize,
    modelName: 'User',
    tableName: 'Users',
    hooks: {
      beforeSave: async (user) => {
        if (user.changed('password')) {
          const salt = await bcrypt.genSalt(10);
          user.password = await bcrypt.hash(user.password, salt);
          user.passwordChangedAt = new Date();
        }
      },
    },
  });

  User.ROLES = ROLE_LIST;
  User.STATUSES = USER_STATUSES;

  return User;
};
