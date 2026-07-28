'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('site_visit_requests', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      partnerMeetingId: { type: Sequelize.INTEGER, allowNull: false, unique: true },
      propertyEnquiryId: { type: Sequelize.INTEGER, allowNull: true },
      propertyId: { type: Sequelize.INTEGER, allowNull: true },
      customerUserId: { type: Sequelize.INTEGER, allowNull: true },
      assigneeUserId: { type: Sequelize.INTEGER, allowNull: true },
      customerName: { type: Sequelize.STRING(255), allowNull: false },
      customerMobile: { type: Sequelize.STRING(32), allowNull: true },
      customerEmail: { type: Sequelize.STRING(255), allowNull: true },
      preferredDate: { type: Sequelize.DATEONLY, allowNull: true },
      preferredTime: { type: Sequelize.STRING(64), allowNull: true },
      customerNotes: { type: Sequelize.TEXT, allowNull: true },
      workflowStatus: { type: Sequelize.STRING(32), allowNull: false, defaultValue: 'REQUESTED' },
      visitOutcome: { type: Sequelize.STRING(32), allowNull: true },
      outcomeRemarks: { type: Sequelize.TEXT, allowNull: true },
      nextFollowUpDate: { type: Sequelize.DATEONLY, allowNull: true },
      nextMeetingDate: { type: Sequelize.DATEONLY, allowNull: true },
      createdBy: { type: Sequelize.INTEGER, allowNull: true },
      deletedAt: { type: Sequelize.DATE, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    await queryInterface.createTable('site_visit_vehicle_requests', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      siteVisitRequestId: { type: Sequelize.INTEGER, allowNull: false },
      visitDate: { type: Sequelize.DATEONLY, allowNull: false },
      visitTime: { type: Sequelize.STRING(64), allowNull: false },
      pickupLocation: { type: Sequelize.STRING(255), allowNull: true },
      pickupAddress: { type: Sequelize.TEXT, allowNull: true },
      propertyLocation: { type: Sequelize.STRING(255), allowNull: true },
      numberOfVisitors: { type: Sequelize.INTEGER, allowNull: true, defaultValue: 1 },
      specialInstructions: { type: Sequelize.TEXT, allowNull: true },
      remarks: { type: Sequelize.TEXT, allowNull: true },
      status: { type: Sequelize.STRING(32), allowNull: false, defaultValue: 'PENDING' },
      requestedByUserId: { type: Sequelize.INTEGER, allowNull: true },
      reviewedByUserId: { type: Sequelize.INTEGER, allowNull: true },
      reviewedAt: { type: Sequelize.DATE, allowNull: true },
      rejectionReason: { type: Sequelize.TEXT, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    await queryInterface.addIndex('site_visit_requests', ['partnerMeetingId'], {
      name: 'site_visit_requests_meeting_idx',
    });
    await queryInterface.addIndex('site_visit_vehicle_requests', ['siteVisitRequestId'], {
      name: 'site_visit_vehicle_requests_visit_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('site_visit_vehicle_requests');
    await queryInterface.dropTable('site_visit_requests');
  },
};
