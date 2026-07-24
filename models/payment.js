'use strict';

const { Model } = require('sequelize');

const { PAYMENT_STATUSES } = require('../constants/booking');



module.exports = (sequelize, DataTypes) => {

  class Payment extends Model {

    static associate(models) {

      Payment.belongsTo(models.Booking, {

        foreignKey: 'bookingId',

        as: 'booking'

      });

      Payment.belongsTo(models.User, {

        foreignKey: 'submittedByUserId',

        as: 'submittedBy'

      });

      Payment.belongsTo(models.User, {

        foreignKey: 'approvedByUserId',

        as: 'approvedBy'

      });

      Payment.belongsTo(models.User, {

        foreignKey: 'rejectedByUserId',

        as: 'rejectedBy'

      });

    }

  }



  Payment.init({

    uuid: {

      type: DataTypes.UUID,

      allowNull: false,

      unique: true,

      defaultValue: DataTypes.UUIDV4

    },

    paymentNumber: {

      type: DataTypes.STRING,

      allowNull: true,

      unique: true

    },

    bookingId: {

      type: DataTypes.INTEGER,

      allowNull: false

    },

    amount: {

      type: DataTypes.DECIMAL(15, 2),

      allowNull: false

    },

    currency: {

      type: DataTypes.STRING,

      allowNull: false,

      defaultValue: 'INR'

    },

    paymentMethod: DataTypes.STRING,

    status: {

      type: DataTypes.ENUM(...PAYMENT_STATUSES),

      allowNull: false,

      defaultValue: 'INITIATED'

    },

    paymentReference: DataTypes.STRING,

    transactionReference: DataTypes.STRING,

    transactionId: DataTypes.STRING,

    proofOfPaymentUrl: DataTypes.STRING,

    receiptNumber: {

      type: DataTypes.STRING,

      allowNull: true,

      unique: true

    },

    adminRemarks: DataTypes.TEXT,

    submittedByUserId: DataTypes.INTEGER,

    approvedByUserId: DataTypes.INTEGER,

    approvedAt: DataTypes.DATE,

    rejectedByUserId: DataTypes.INTEGER,

    rejectedAt: DataTypes.DATE,

    gatewayPayload: {

      type: DataTypes.JSONB,

      defaultValue: {}

    },

    metadata: {

      type: DataTypes.JSONB,

      allowNull: false,

      defaultValue: {}

    },

    receiptType: DataTypes.STRING(32),

    paidAt: DataTypes.DATE,

    deletedAt: DataTypes.DATE,

    deletedByUserId: DataTypes.INTEGER,

  }, {

    sequelize,

    modelName: 'Payment',

    tableName: 'Payments',

    paranoid: true,

    deletedAt: 'deletedAt',

  });



  Payment.STATUSES = PAYMENT_STATUSES;



  return Payment;

};

