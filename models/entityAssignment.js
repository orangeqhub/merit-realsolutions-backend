'use strict';
const { Model } = require('sequelize');

const ENTITY_TYPES = ['PROPERTY', 'VENTURE', 'LAYOUT', 'PLOT', 'LEAD', 'CUSTOMER', 'AREA'];

module.exports = (sequelize, DataTypes) => {
  class EntityAssignment extends Model {
    static associate(models) {
      EntityAssignment.belongsTo(models.User, {
        foreignKey: 'assigneeUserId',
        as: 'assignee',
      });
      EntityAssignment.belongsTo(models.User, {
        foreignKey: 'assignedBy',
        as: 'assigner',
      });
    }
  }

  EntityAssignment.init({
    entityType: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: {
        isIn: {
          args: [ENTITY_TYPES],
          msg: `entityType must be one of: ${ENTITY_TYPES.join(', ')}`,
        },
      },
    },
    entityId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    assigneeUserId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    assignedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    assignedBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'EntityAssignment',
    tableName: 'EntityAssignments',
  });

  EntityAssignment.ENTITY_TYPES = ENTITY_TYPES;

  return EntityAssignment;
};
