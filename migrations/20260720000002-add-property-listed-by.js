'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "propertyListedBy" VARCHAR(64);
      ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "builderId" INTEGER;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Properties" DROP COLUMN IF EXISTS "propertyListedBy";
      ALTER TABLE "Properties" DROP COLUMN IF EXISTS "builderId";
    `);
  },
};
