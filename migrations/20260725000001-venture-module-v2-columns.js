'use strict';

/**
 * Phase 1 Venture redesign — additive columns only.
 * Does not drop legacy columns (code, propertyType, locality, basePrice, currentPrice, isActive, metadata).
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = 'company_ventures';
    const desc = await queryInterface.describeTable(table).catch(() => null);
    if (!desc) return;

    const add = async (column, definition) => {
      if (desc[column]) return;
      await queryInterface.addColumn(table, column, definition);
    };

    await add('country', { type: Sequelize.STRING(64), allowNull: true, defaultValue: 'India' });
    await add('address', { type: Sequelize.TEXT, allowNull: true });
    await add('landmark', { type: Sequelize.STRING(255), allowNull: true });
    await add('mapUrl', { type: Sequelize.TEXT, allowNull: true });
    await add('latitude', { type: Sequelize.STRING(64), allowNull: true });
    await add('longitude', { type: Sequelize.STRING(64), allowNull: true });
    await add('launchDate', { type: Sequelize.DATEONLY, allowNull: true });
    await add('possessionDate', { type: Sequelize.DATEONLY, allowNull: true });
    await add('shortDescription', { type: Sequelize.TEXT, allowNull: true });
    await add('detailedDescription', { type: Sequelize.TEXT, allowNull: true });
    await add('pricePerSqYard', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('registrationCharges', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('maintenanceCharges', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('priceVisibility', { type: Sequelize.STRING(32), allowNull: true, defaultValue: 'PUBLIC' });
    await add('lifecycleStatus', { type: Sequelize.STRING(32), allowNull: true, defaultValue: 'Draft' });
    await add('publishStatus', { type: Sequelize.STRING(32), allowNull: true, defaultValue: 'DRAFT' });
    await add('featured', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false });
    await add('showOnWebsite', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: true });
    await add('displayOrder', { type: Sequelize.INTEGER, allowNull: true, defaultValue: 0 });
    await add('slug', { type: Sequelize.STRING(255), allowNull: true });
    await add('metaTitle', { type: Sequelize.STRING(255), allowNull: true });
    await add('metaDescription', { type: Sequelize.TEXT, allowNull: true });
    await add('keywords', { type: Sequelize.TEXT, allowNull: true });
    await add('banner', { type: Sequelize.STRING(512), allowNull: true });
    await add('cover', { type: Sequelize.STRING(512), allowNull: true });
    await add('brochure', { type: Sequelize.STRING(512), allowNull: true });
    await add('introVideo', { type: Sequelize.STRING(512), allowNull: true });

    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS company_ventures_slug_idx ON company_ventures (slug);
      CREATE INDEX IF NOT EXISTS company_ventures_show_website_idx ON company_ventures ("showOnWebsite", "displayOrder");
      CREATE INDEX IF NOT EXISTS company_ventures_publish_idx ON company_ventures ("publishStatus", "isActive");
    `);
  },

  async down(queryInterface) {
    const table = 'company_ventures';
    const desc = await queryInterface.describeTable(table).catch(() => null);
    if (!desc) return;

    const columns = [
      'country', 'address', 'landmark', 'mapUrl', 'latitude', 'longitude',
      'launchDate', 'possessionDate', 'shortDescription', 'detailedDescription',
      'pricePerSqYard', 'registrationCharges', 'maintenanceCharges', 'priceVisibility',
      'lifecycleStatus', 'publishStatus', 'featured', 'showOnWebsite', 'displayOrder',
      'slug', 'metaTitle', 'metaDescription', 'keywords',
      'banner', 'cover', 'brochure', 'introVideo',
    ];

    for (const column of columns) {
      if (desc[column]) {
        // eslint-disable-next-line no-await-in-loop
        await queryInterface.removeColumn(table, column);
      }
    }
  },
};
