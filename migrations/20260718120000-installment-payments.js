'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const bookingStatuses = [
      'PARTIALLY_PAID',
      'FULLY_PAID',
      'REGISTRATION_PENDING',
      'COMPLETED',
    ];
    for (const value of bookingStatuses) {
      await queryInterface.sequelize.query(`
        DO $$ BEGIN
          ALTER TYPE "enum_Bookings_status" ADD VALUE IF NOT EXISTS '${value}';
        EXCEPTION WHEN duplicate_object THEN null;
        END $$;
      `);
    }

    const paymentStatuses = ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'];
    for (const value of paymentStatuses) {
      await queryInterface.sequelize.query(`
        DO $$ BEGIN
          ALTER TYPE "enum_Payments_status" ADD VALUE IF NOT EXISTS '${value}';
        EXCEPTION WHEN duplicate_object THEN null;
        END $$;
      `);
    }

    const bookings = await queryInterface.describeTable('Bookings');
    if (!bookings.propertyPrice) {
      await queryInterface.addColumn('Bookings', 'propertyPrice', {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: true,
        defaultValue: 0,
      });
    }
    if (!bookings.totalPaid) {
      await queryInterface.addColumn('Bookings', 'totalPaid', {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      });
    }
    if (!bookings.remainingBalance) {
      await queryInterface.addColumn('Bookings', 'remainingBalance', {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      });
    }
    if (!bookings.reservationExpiresAt) {
      await queryInterface.addColumn('Bookings', 'reservationExpiresAt', {
        type: Sequelize.DATE,
        allowNull: true,
      });
    }

    const payments = await queryInterface.describeTable('Payments');
    const paymentColumns = [
      ['paymentNumber', { type: Sequelize.STRING, allowNull: true, unique: true }],
      ['transactionReference', { type: Sequelize.STRING, allowNull: true }],
      ['proofOfPaymentUrl', { type: Sequelize.STRING, allowNull: true }],
      ['receiptNumber', { type: Sequelize.STRING, allowNull: true, unique: true }],
      ['adminRemarks', { type: Sequelize.TEXT, allowNull: true }],
      ['submittedByUserId', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      }],
      ['approvedByUserId', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      }],
      ['approvedAt', { type: Sequelize.DATE, allowNull: true }],
      ['rejectedByUserId', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      }],
      ['rejectedAt', { type: Sequelize.DATE, allowNull: true }],
    ];

    for (const [name, definition] of paymentColumns) {
      if (!payments[name]) {
        await queryInterface.addColumn('Payments', name, definition);
      }
    }

    await queryInterface.sequelize.query(`
      UPDATE "Bookings"
      SET "propertyPrice" = COALESCE("propertyPrice", "totalAmount"),
          "remainingBalance" = GREATEST(COALESCE("propertyPrice", "totalAmount") - COALESCE("totalPaid", 0), 0)
      WHERE "propertyPrice" IS NULL OR "propertyPrice" = 0;
    `);

    await queryInterface.sequelize.query(`
      UPDATE "Payments"
      SET "paymentNumber" = 'PAY-' || LPAD(id::text, 6, '0')
      WHERE "paymentNumber" IS NULL;
    `);

    await queryInterface.sequelize.query(`
      UPDATE "Payments"
      SET status = 'APPROVED'
      WHERE status = 'SUCCESS';
    `);
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('Payments', 'rejectedAt');
    await queryInterface.removeColumn('Payments', 'rejectedByUserId');
    await queryInterface.removeColumn('Payments', 'approvedAt');
    await queryInterface.removeColumn('Payments', 'approvedByUserId');
    await queryInterface.removeColumn('Payments', 'submittedByUserId');
    await queryInterface.removeColumn('Payments', 'adminRemarks');
    await queryInterface.removeColumn('Payments', 'receiptNumber');
    await queryInterface.removeColumn('Payments', 'proofOfPaymentUrl');
    await queryInterface.removeColumn('Payments', 'transactionReference');
    await queryInterface.removeColumn('Payments', 'paymentNumber');
    await queryInterface.removeColumn('Bookings', 'reservationExpiresAt');
    await queryInterface.removeColumn('Bookings', 'remainingBalance');
    await queryInterface.removeColumn('Bookings', 'totalPaid');
    await queryInterface.removeColumn('Bookings', 'propertyPrice');
  },
};
