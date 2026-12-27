const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const file = process.env.DB_PATH || path.resolve(__dirname, '../data/suivi-allergies.sqlite');
if (file !== ':memory:') {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(file), 0o700);
}
const database = new DatabaseSync(file);
if (file !== ':memory:') fs.chmodSync(file, 0o600);
database.exec('PRAGMA foreign_keys = ON');
database.exec('PRAGMA busy_timeout = 5000');
if (file !== ':memory:') database.exec('PRAGMA journal_mode = WAL');

const execute = async (sql, params = []) => {
  const statement = database.prepare(sql);
  if (/^\s*SELECT\b/i.test(sql)) return [statement.all(...params)];
  const result = statement.run(...params);
  return [{ affectedRows: Number(result.changes), insertId: Number(result.lastInsertRowid) }];
};

const query = async sql => {
  if (/^\s*SELECT\b/i.test(sql)) return [database.prepare(sql).all()];
  database.exec(sql);
  return [{ affectedRows: 0 }];
};

module.exports = { database, execute, query };
