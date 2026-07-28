'use strict';

const {
  CUSTOMER_STATUSES,
  FOLLOWUP_STATUSES,
  LEAD_STATUSES,
  MEETING_STATUSES,
  MEETING_TYPES,
} = require('../constants/salesCrm');

const timestamps = (Sequelize) => ({
  createdAt: { type: Sequelize.DATE, allowNull: false },
  updatedAt: { type: Sequelize.DATE, allowNull: false },
});

const userReference = (Sequelize, allowNull = true) => ({
  type: Sequelize.INTEGER,
  allowNull,
  references: { model: 'Users', key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: allowNull ? 'SET NULL' : 'CASCADE',
});

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('partner_customers', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
      customerCode: { type: Sequelize.STRING, allowNull: false, unique: true },
      name: { type: Sequelize.STRING, allowNull: false },
      email: { type: Sequelize.STRING, allowNull: true },
      mobile: { type: Sequelize.STRING, allowNull: true },
      alternateMobile: { type: Sequelize.STRING, allowNull: true },
      city: { type: Sequelize.STRING, allowNull: true },
      state: { type: Sequelize.STRING, allowNull: true },
      address: { type: Sequelize.TEXT, allowNull: true },
      source: { type: Sequelize.STRING, allowNull: true },
      status: { type: Sequelize.ENUM(...CUSTOMER_STATUSES), allowNull: false, defaultValue: 'PROSPECT' },
      notes: { type: Sequelize.TEXT, allowNull: true },
      createdBy: { type: Sequelize.INTEGER, allowNull: true },
      ...timestamps(Sequelize),
      deletedAt: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.createTable('partner_venture_assignments', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      ventureRef: { type: Sequelize.STRING, allowNull: false },
      ventureName: { type: Sequelize.STRING, allowNull: false },
      ventureCode: { type: Sequelize.STRING, allowNull: true },
      assigneeUserId: userReference(Sequelize, false),
      assignedBy: userReference(Sequelize),
      assignedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      unassignedAt: { type: Sequelize.DATE, allowNull: true },
      isActive: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      notes: { type: Sequelize.TEXT, allowNull: true },
      ...timestamps(Sequelize),
    });

    await queryInterface.createTable('partner_customer_assignments', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      customerUserId: userReference(Sequelize, false),
      assigneeUserId: userReference(Sequelize, false),
      assignedBy: userReference(Sequelize),
      assignedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      unassignedAt: { type: Sequelize.DATE, allowNull: true },
      isActive: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      notes: { type: Sequelize.TEXT, allowNull: true },
      ...timestamps(Sequelize),
    });

    await queryInterface.createTable('partner_leads', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
      leadCode: { type: Sequelize.STRING, allowNull: false, unique: true },
      name: { type: Sequelize.STRING, allowNull: false },
      email: { type: Sequelize.STRING, allowNull: true },
      mobile: { type: Sequelize.STRING, allowNull: true },
      source: { type: Sequelize.STRING, allowNull: true },
      status: { type: Sequelize.ENUM(...LEAD_STATUSES), allowNull: false, defaultValue: 'NEW' },
      budget: { type: Sequelize.DECIMAL(14, 2), allowNull: true },
      propertyId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Properties', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      ventureRef: { type: Sequelize.STRING, allowNull: true },
      ventureName: { type: Sequelize.STRING, allowNull: true },
      layoutRef: { type: Sequelize.STRING, allowNull: true },
      layoutName: { type: Sequelize.STRING, allowNull: true },
      plotRef: { type: Sequelize.STRING, allowNull: true },
      plotNumber: { type: Sequelize.STRING, allowNull: true },
      customerUserId: userReference(Sequelize),
      assigneeUserId: userReference(Sequelize),
      remarks: { type: Sequelize.TEXT, allowNull: true },
      expectedCloseDate: { type: Sequelize.DATEONLY, allowNull: true },
      createdBy: userReference(Sequelize),
      ...timestamps(Sequelize),
      deletedAt: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.createTable('partner_followups', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      leadId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'partner_leads', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      followUpDate: { type: Sequelize.DATEONLY, allowNull: false },
      followUpTime: { type: Sequelize.STRING, allowNull: true },
      notes: { type: Sequelize.TEXT, allowNull: true },
      channel: { type: Sequelize.STRING, allowNull: true, defaultValue: 'CALL' },
      status: { type: Sequelize.ENUM(...FOLLOWUP_STATUSES), allowNull: false, defaultValue: 'PENDING' },
      reminderAt: { type: Sequelize.DATE, allowNull: true },
      createdBy: userReference(Sequelize),
      ...timestamps(Sequelize),
    });

    await queryInterface.createTable('partner_meetings', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
      title: { type: Sequelize.STRING, allowNull: false },
      meetingType: { type: Sequelize.ENUM(...MEETING_TYPES), allowNull: false, defaultValue: 'OFFICE' },
      assigneeUserId: userReference(Sequelize),
      customerUserId: userReference(Sequelize),
      propertyId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Properties', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      propertyEnquiryId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'PropertyEnquiries', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      ventureRef: { type: Sequelize.STRING, allowNull: true },
      ventureName: { type: Sequelize.STRING, allowNull: true },
      meetingDate: { type: Sequelize.DATEONLY, allowNull: false },
      meetingTime: { type: Sequelize.STRING, allowNull: false },
      location: { type: Sequelize.STRING, allowNull: true },
      meetLink: { type: Sequelize.STRING, allowNull: true },
      remarks: { type: Sequelize.TEXT, allowNull: true },
      agenda: { type: Sequelize.TEXT, allowNull: true },
      outcome: { type: Sequelize.STRING(64), allowNull: true },
      outcomeNotes: { type: Sequelize.TEXT, allowNull: true },
      sendEmail: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      sendWhatsApp: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      notifyInApp: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      reminderStages: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
      scheduledAt: { type: Sequelize.DATE, allowNull: true },
      status: { type: Sequelize.ENUM(...MEETING_STATUSES), allowNull: false, defaultValue: 'UPCOMING' },
      createdBy: userReference(Sequelize),
      ...timestamps(Sequelize),
      deletedAt: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.createTable('partner_meeting_participants', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      meetingId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'partner_meetings', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      userId: userReference(Sequelize, false),
      role: { type: Sequelize.STRING(64), allowNull: false },
      popupSnoozedUntil: { type: Sequelize.DATE, allowNull: true },
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('partner_meeting_participants', ['meetingId', 'userId'], { unique: true });

    await queryInterface.createTable('partner_meeting_reminder_logs', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      meetingId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'partner_meetings', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      recipientId: userReference(Sequelize, false),
      recipientRole: { type: Sequelize.STRING(64), allowNull: false },
      reminderStage: { type: Sequelize.STRING(32), allowNull: false },
      notificationId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'partner_notifications', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      sentAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      createdAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('partner_meeting_reminder_logs', ['meetingId', 'recipientId', 'reminderStage'], { unique: true });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('partner_meeting_reminder_logs');
    await queryInterface.dropTable('partner_meeting_participants');
    await queryInterface.dropTable('partner_meetings');
    await queryInterface.dropTable('partner_followups');
    await queryInterface.dropTable('partner_leads');
    await queryInterface.dropTable('partner_customer_assignments');
    await queryInterface.dropTable('partner_venture_assignments');
    await queryInterface.dropTable('partner_customers');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_partner_meetings_status";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_partner_meetings_meetingType";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_partner_followups_status";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_partner_leads_status";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_partner_customers_status";');
  },
};
