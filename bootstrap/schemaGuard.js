'use strict';

const { sequelize } = require('../models');

async function tableExists(tableName) {
  const [rows] = await sequelize.query(
    `
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = :tableName
      LIMIT 1
    `,
    { replacements: { tableName } }
  );
  return rows.length > 0;
}

async function columnExists(tableName, columnName) {
  const [rows] = await sequelize.query(
    `
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = :tableName
        AND column_name = :columnName
      LIMIT 1
    `,
    { replacements: { tableName, columnName } }
  );
  return rows.length > 0;
}

async function enumTypeExists(typeName) {
  const [rows] = await sequelize.query(
    `
      SELECT 1
      FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public'
        AND t.typname = :typeName
      LIMIT 1
    `,
    { replacements: { typeName } }
  );
  return rows.length > 0;
}

async function getColumnMeta(tableName, columnName) {
  const [rows] = await sequelize.query(
    `
      SELECT data_type, udt_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = :tableName
        AND column_name = :columnName
      LIMIT 1
    `,
    { replacements: { tableName, columnName } }
  );
  return rows[0] || null;
}

function isTextualColumn(meta) {
  if (!meta) return false;
  const dataType = String(meta.data_type || '').toLowerCase();
  const udt = String(meta.udt_name || '').toLowerCase();
  return (
    dataType === 'character varying'
    || dataType === 'character'
    || dataType === 'text'
    || udt === 'varchar'
    || udt === 'text'
    || udt === 'bpchar'
  );
}

async function addEnumValueIfExists(typeName, value) {
  if (!(await enumTypeExists(typeName))) {
    return false;
  }
  await sequelize.query(
    `ALTER TYPE "${typeName}" ADD VALUE IF NOT EXISTS '${value.replace(/'/g, "''")}'`
  );
  return true;
}

async function addColumnIfMissing(tableName, columnName, columnSql) {
  if (!(await tableExists(tableName))) {
    return false;
  }
  if (await columnExists(tableName, columnName)) {
    return false;
  }
  await sequelize.query(`ALTER TABLE "${tableName}" ADD COLUMN ${columnSql}`);
  return true;
}

/**
 * Run ALTER / DDL only when the target table exists.
 * Prefer quoted identifiers that match Sequelize table names.
 */
async function alterTableIfExists(tableName, sql) {
  if (!(await tableExists(tableName))) {
    console.warn(`[startup] Skipping patch for missing table: ${tableName}`);
    return false;
  }
  await sequelize.query(sql);
  return true;
}

async function runSafePatch(name, fn) {
  try {
    await fn();
    return { name, ok: true };
  } catch (error) {
    console.warn(`[startup] Schema patch "${name}" skipped/failed: ${error.message}`);
    return { name, ok: false, error: error.message };
  }
}

module.exports = {
  tableExists,
  columnExists,
  enumTypeExists,
  getColumnMeta,
  isTextualColumn,
  addEnumValueIfExists,
  addColumnIfMissing,
  alterTableIfExists,
  runSafePatch,
};
