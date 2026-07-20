'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('website_about', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER,
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      companyImage: { type: Sequelize.STRING, allowNull: true },
      smallHeading: { type: Sequelize.STRING, allowNull: true },
      mainHeading: { type: Sequelize.STRING, allowNull: true },
      descriptionParagraph1: { type: Sequelize.TEXT, allowNull: true },
      descriptionParagraph2: { type: Sequelize.TEXT, allowNull: true },
      descriptionParagraph3: { type: Sequelize.TEXT, allowNull: true },
      experienceNumber: { type: Sequelize.STRING, allowNull: true, defaultValue: '15' },
      experienceSuffix: { type: Sequelize.STRING, allowNull: true, defaultValue: '+' },
      experienceLabel: { type: Sequelize.STRING, allowNull: true, defaultValue: 'Years of Excellence' },
      status: {
        type: Sequelize.ENUM('ACTIVE', 'INACTIVE'),
        allowNull: false,
        defaultValue: 'ACTIVE',
      },
      createdBy: { type: Sequelize.INTEGER, allowNull: true },
      updatedBy: { type: Sequelize.INTEGER, allowNull: true },
      createdAt: { allowNull: false, type: Sequelize.DATE, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updatedAt: { allowNull: false, type: Sequelize.DATE, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      deletedAt: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.createTable('website_company_highlights', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER,
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      title: { type: Sequelize.STRING, allowNull: false },
      displayOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      status: {
        type: Sequelize.ENUM('ACTIVE', 'INACTIVE'),
        allowNull: false,
        defaultValue: 'ACTIVE',
      },
      createdBy: { type: Sequelize.INTEGER, allowNull: true },
      updatedBy: { type: Sequelize.INTEGER, allowNull: true },
      createdAt: { allowNull: false, type: Sequelize.DATE, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updatedAt: { allowNull: false, type: Sequelize.DATE, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      deletedAt: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.createTable('website_statistics', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER,
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      icon: { type: Sequelize.STRING, allowNull: true },
      number: { type: Sequelize.STRING, allowNull: false, defaultValue: '0' },
      suffix: { type: Sequelize.STRING, allowNull: true, defaultValue: '+' },
      title: { type: Sequelize.STRING, allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      displayOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      status: {
        type: Sequelize.ENUM('ACTIVE', 'INACTIVE'),
        allowNull: false,
        defaultValue: 'ACTIVE',
      },
      websiteVisible: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      createdBy: { type: Sequelize.INTEGER, allowNull: true },
      updatedBy: { type: Sequelize.INTEGER, allowNull: true },
      createdAt: { allowNull: false, type: Sequelize.DATE, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updatedAt: { allowNull: false, type: Sequelize.DATE, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      deletedAt: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.createTable('website_testimonials', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER,
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      customerImage: { type: Sequelize.STRING, allowNull: true },
      customerName: { type: Sequelize.STRING, allowNull: false },
      city: { type: Sequelize.STRING, allowNull: true },
      state: { type: Sequelize.STRING, allowNull: true },
      rating: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 5 },
      customerType: {
        type: Sequelize.ENUM('BUYER', 'SELLER', 'INVESTOR', 'BUILDER', 'PARTNER'),
        allowNull: false,
        defaultValue: 'BUYER',
      },
      testimonial: { type: Sequelize.TEXT, allowNull: false },
      propertyPurchased: { type: Sequelize.STRING, allowNull: true },
      displayOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      featured: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      status: {
        type: Sequelize.ENUM('ACTIVE', 'INACTIVE'),
        allowNull: false,
        defaultValue: 'ACTIVE',
      },
      websiteVisible: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      createdBy: { type: Sequelize.INTEGER, allowNull: true },
      updatedBy: { type: Sequelize.INTEGER, allowNull: true },
      createdAt: { allowNull: false, type: Sequelize.DATE, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updatedAt: { allowNull: false, type: Sequelize.DATE, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      deletedAt: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.addIndex('website_company_highlights', ['displayOrder']);
    await queryInterface.addIndex('website_statistics', ['displayOrder']);
    await queryInterface.addIndex('website_testimonials', ['displayOrder']);
    await queryInterface.addIndex('website_testimonials', ['featured']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('website_testimonials');
    await queryInterface.dropTable('website_statistics');
    await queryInterface.dropTable('website_company_highlights');
    await queryInterface.dropTable('website_about');
  },
};
