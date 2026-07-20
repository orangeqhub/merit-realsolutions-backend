'use strict';

const path = require('path');
const fs = require('fs');
const Sequelize = require('sequelize');

async function ensureMetaTable(sequelize) {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS "SequelizeMeta" (
      name VARCHAR(255) NOT NULL PRIMARY KEY
    );
  `);
}

async function getExecutedMigrations(sequelize) {
  const [rows] = await sequelize.query('SELECT name FROM "SequelizeMeta" ORDER BY name ASC;');
  return rows.map((row) => row.name);
}

async function runPendingMigrations(sequelize) {
  const migrationsDir = path.join(__dirname, '..', 'migrations');
  const files = fs.readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.js'))
    .sort();

  await ensureMetaTable(sequelize);
  const executed = new Set(await getExecutedMigrations(sequelize));
  const pending = files.filter((file) => !executed.has(file));

  if (!pending.length) {
    return { executed: 0, pending: [], total: files.length };
  }

  const queryInterface = sequelize.getQueryInterface();
  for (const file of pending) {
    // eslint-disable-next-line import/no-dynamic-require, global-require
    const migration = require(path.join(migrationsDir, file));
    await migration.up(queryInterface, Sequelize);
    await sequelize.query(
      'INSERT INTO "SequelizeMeta" (name) VALUES (:name)',
      { replacements: { name: file } }
    );
  }

  return { executed: pending.length, pending, total: files.length };
}

module.exports = {
  runPendingMigrations,
};
