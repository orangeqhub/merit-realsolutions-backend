'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('Properties', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()')
      },
      propertyCode: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true
      },
      propertyTitle: {
        type: Sequelize.STRING,
        allowNull: false
      },
      propertyType: {
        type: Sequelize.STRING,
        allowNull: false
      },
      category: {
        type: Sequelize.STRING,
        allowNull: false
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      shortDescription: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      state: {
        type: Sequelize.STRING,
        allowNull: false
      },
      district: {
        type: Sequelize.STRING,
        allowNull: true
      },
      city: {
        type: Sequelize.STRING,
        allowNull: false
      },
      locality: {
        type: Sequelize.STRING,
        allowNull: true
      },
      address: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      pincode: {
        type: Sequelize.STRING,
        allowNull: true
      },
      latitude: {
        type: Sequelize.DECIMAL(10, 7),
        allowNull: true
      },
      longitude: {
        type: Sequelize.DECIMAL(10, 7),
        allowNull: true
      },
      price: {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false
      },
      pricePerSqFt: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: true
      },
      negotiable: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      totalArea: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: true
      },
      builtUpArea: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: true
      },
      unit: {
        type: Sequelize.STRING,
        allowNull: true
      },
      bedrooms: {
        type: Sequelize.INTEGER,
        allowNull: true
      },
      bathrooms: {
        type: Sequelize.INTEGER,
        allowNull: true
      },
      facing: {
        type: Sequelize.STRING,
        allowNull: true
      },
      parking: {
        type: Sequelize.INTEGER,
        allowNull: true
      },
      furnishing: {
        type: Sequelize.STRING,
        allowNull: true
      },
      ownerName: {
        type: Sequelize.STRING,
        allowNull: true
      },
      ownerPhone: {
        type: Sequelize.STRING,
        allowNull: true
      },
      ownerEmail: {
        type: Sequelize.STRING,
        allowNull: true
      },
      thumbnail: {
        type: Sequelize.STRING,
        allowNull: true
      },
      bannerImage: {
        type: Sequelize.STRING,
        allowNull: true
      },
      galleryImages: {
        type: Sequelize.JSONB,
        allowNull: true,
        defaultValue: []
      },
      videoUrl: {
        type: Sequelize.STRING,
        allowNull: true
      },
      status: {
        type: Sequelize.ENUM('AVAILABLE', 'RESERVED', 'SOLD', 'INACTIVE'),
        allowNull: false,
        defaultValue: 'AVAILABLE'
      },
      isPublished: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      featuredProperty: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      createdBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'Users',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      updatedBy: {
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
        allowNull: false,
        type: Sequelize.DATE
      },
      updatedAt: {
        allowNull: false,
        type: Sequelize.DATE
      },
      deletedAt: {
        type: Sequelize.DATE,
        allowNull: true
      }
    });

    await queryInterface.addIndex('Properties', ['status']);
    await queryInterface.addIndex('Properties', ['isPublished']);
    await queryInterface.addIndex('Properties', ['featuredProperty']);
    await queryInterface.addIndex('Properties', ['category']);
    await queryInterface.addIndex('Properties', ['propertyType']);
    await queryInterface.addIndex('Properties', ['city']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('Properties');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_Properties_status";');
  }
};
