'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PaymentTimeline extends Model {
    static associate(models) {
      PaymentTimeline.belongsTo(models.Payment, {
        foreignKey: 'paymentId',
        as: 'payment',
      });
      PaymentTimeline.belongsTo(models.User, {
        foreignKey: 'actorUserId',
        as: 'actor',
      });
      PaymentTimeline.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
    }
  }

  PaymentTimeline.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      paymentId: { type: DataTypes.INTEGER, allowNull: false },
      eventType: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
      title: DataTypes.STRING(255),
      description: DataTypes.TEXT,
      actorUserId: DataTypes.INTEGER,
      createdBy: DataTypes.INTEGER,
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
    },
    {
      sequelize,
      modelName: 'PaymentTimeline',
      tableName: 'payment_timeline',
      indexes: [
        { fields: ['paymentId'], name: 'payment_timeline_payment_id_idx' },
        { fields: ['eventType'], name: 'payment_timeline_event_type_idx' },
        { fields: ['createdAt'], name: 'payment_timeline_created_at_idx' },
      ],
    }
  );

  return PaymentTimeline;
};
