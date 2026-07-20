'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "listedByName" VARCHAR(255);
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Properties" DROP COLUMN IF EXISTS "listedByName";
    `);
  },
};
