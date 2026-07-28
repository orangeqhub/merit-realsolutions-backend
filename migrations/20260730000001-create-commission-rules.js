'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('commission_rules', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      employeeId: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'Users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      role: { type: Sequelize.STRING, allowNull: false },
      commissionType: { type: Sequelize.ENUM('PERCENTAGE', 'FIXED_AMOUNT'), allowNull: false },
      commissionValue: { type: Sequelize.DECIMAL(15, 2), allowNull: false },
      effectiveFrom: { type: Sequelize.DATEONLY, allowNull: false },
      effectiveTo: { type: Sequelize.DATEONLY, allowNull: true },
      priority: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      status: { type: Sequelize.ENUM('ACTIVE', 'INACTIVE', 'SCHEDULED', 'EXPIRED'), allowNull: false, defaultValue: 'ACTIVE' },
      notes: { type: Sequelize.TEXT, allowNull: true },
      createdBy: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'Users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      updatedBy: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'Users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('commission_rules', ['employeeId', 'status', 'effectiveFrom'], { name: 'commission_rules_employee_status_from_idx' });
  },
  async down(queryInterface) { await queryInterface.dropTable('commission_rules'); },
};
