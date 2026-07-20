'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    // Extend Properties.status enum for booking workflow
    await queryInterface.sequelize.query(`
      DO $$ BEGIN
        ALTER TYPE "enum_Properties_status" ADD VALUE IF NOT EXISTS 'BOOKED';
      EXCEPTION WHEN duplicate_object THEN null;
      END $$;
    `);
    await queryInterface.sequelize.query(`
      DO $$ BEGIN
        ALTER TYPE "enum_Properties_status" ADD VALUE IF NOT EXISTS 'REGISTERED';
      EXCEPTION WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryInterface.createTable('Bookings', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()')
      },
      bookingNumber: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true
      },
      bookingReference: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true
      },
      entityType: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'PROPERTY'
      },
      entityId: {
        type: Sequelize.INTEGER,
        allowNull: false
      },
      customerName: {
        type: Sequelize.STRING,
        allowNull: false
      },
      mobile: {
        type: Sequelize.STRING,
        allowNull: false
      },
      email: {
        type: Sequelize.STRING,
        allowNull: true
      },
      visitDate: {
        type: Sequelize.DATEONLY,
        allowNull: true
      },
      comments: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      amount: {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0
      },
      gstAmount: {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0
      },
      otherCharges: {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0
      },
      totalAmount: {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0
      },
      status: {
        type: Sequelize.ENUM(
          'PAYMENT_PENDING',
          'BOOKED',
          'RESERVED',
          'REGISTERED',
          'CANCELLED',
          'EXPIRED'
        ),
        allowNull: false,
        defaultValue: 'PAYMENT_PENDING'
      },
      channelPartnerId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'ChannelPartners', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      subAgentId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'SubAgents', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      expiresAt: {
        type: Sequelize.DATE,
        allowNull: true
      },
      paidAt: {
        type: Sequelize.DATE,
        allowNull: true
      },
      createdAt: {
        type: Sequelize.DATE,
        allowNull: false
      },
      updatedAt: {
        type: Sequelize.DATE,
        allowNull: false
      }
    });

    await queryInterface.addIndex('Bookings', ['entityType', 'entityId']);
    await queryInterface.addIndex('Bookings', ['status']);
    await queryInterface.addIndex('Bookings', ['mobile']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('Bookings');
  }
};
