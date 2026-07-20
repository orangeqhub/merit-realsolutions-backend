'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('EntityAssignments', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true
      },
      entityType: {
        type: Sequelize.STRING,
        allowNull: false
      },
      entityId: {
        type: Sequelize.INTEGER,
        allowNull: false
      },
      channelPartnerId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'ChannelPartners',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      subAgentId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'SubAgents',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      assignedAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      assignedBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'Users',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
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

    await queryInterface.addIndex('EntityAssignments', ['entityType', 'entityId'], {
      unique: true,
      name: 'entity_assignments_entity_unique'
    });
    await queryInterface.addIndex('EntityAssignments', ['channelPartnerId']);
    await queryInterface.addIndex('EntityAssignments', ['subAgentId']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('EntityAssignments');
  }
};
