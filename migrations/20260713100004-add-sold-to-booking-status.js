'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      DO $$ BEGIN
        ALTER TYPE "enum_Bookings_status" ADD VALUE IF NOT EXISTS 'SOLD';
      EXCEPTION WHEN duplicate_object THEN null;
      END $$;
    `);
  },

  async down() {
    // PostgreSQL cannot easily remove enum values; leave as no-op.
  }
};
