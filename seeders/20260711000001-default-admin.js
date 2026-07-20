'use strict';
const bcrypt = require('bcryptjs');

module.exports = {
  async up(queryInterface) {
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash('Admin@123', salt);
    const now = new Date();

    await queryInterface.bulkInsert('Users', [{
      name: 'System Administrator',
      email: 'admin@meritrealsolutions.com',
      mobile: '+910000000000',
      password: hashedPassword,
      role: 'ADMIN',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now
    }], {});
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('Users', { email: 'admin@meritrealsolutions.com' }, {});
  }
};
