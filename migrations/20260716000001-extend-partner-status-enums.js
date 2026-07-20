'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TYPE "enum_ChannelPartners_status" ADD VALUE IF NOT EXISTS 'PENDING';
    `);
    await queryInterface.sequelize.query(`
      ALTER TYPE "enum_ChannelPartners_status" ADD VALUE IF NOT EXISTS 'APPROVED';
    `);
    await queryInterface.sequelize.query(`
      ALTER TYPE "enum_ChannelPartners_status" ADD VALUE IF NOT EXISTS 'REJECTED';
    `);

    await queryInterface.sequelize.query(`
      ALTER TYPE "enum_SubAgents_status" ADD VALUE IF NOT EXISTS 'PENDING';
    `);
    await queryInterface.sequelize.query(`
      ALTER TYPE "enum_SubAgents_status" ADD VALUE IF NOT EXISTS 'APPROVED';
    `);
    await queryInterface.sequelize.query(`
      ALTER TYPE "enum_SubAgents_status" ADD VALUE IF NOT EXISTS 'REJECTED';
    `);
  },

  async down() {
    // PostgreSQL does not support removing enum values safely.
  },
};
