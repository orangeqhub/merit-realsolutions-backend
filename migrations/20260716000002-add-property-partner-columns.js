'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('Properties');
    if (!table.channelPartnerId) {
      await queryInterface.addColumn('Properties', 'channelPartnerId', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'ChannelPartners', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      });
    }

    if (!table.subAgentId) {
      await queryInterface.addColumn('Properties', 'subAgentId', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'SubAgents', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      });
    }

    if (table.channelPartnerId && table.subAgentId) {
      const eaTable = await queryInterface.describeTable('EntityAssignments');
      if (eaTable.channelPartnerId && eaTable.subAgentId) {
        await queryInterface.sequelize.query(`
          UPDATE "Properties" p
          SET
            "channelPartnerId" = ea."channelPartnerId",
            "subAgentId" = ea."subAgentId"
          FROM "EntityAssignments" ea
          WHERE ea."entityType" = 'PROPERTY'
            AND ea."entityId" = p.id
            AND p."channelPartnerId" IS NULL
        `);
      }
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('Properties', 'subAgentId');
    await queryInterface.removeColumn('Properties', 'channelPartnerId');
  },
};
