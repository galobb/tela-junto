'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { ITEMS, CASES } = require('./catalog');

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, username TEXT UNIQUE NOT NULL COLLATE NOCASE,
    pass_hash TEXT NOT NULL, birthdate TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user',
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    trade_url TEXT, server_seed TEXT NOT NULL, server_seed_hash TEXT NOT NULL,
    client_seed TEXT NOT NULL, nonce INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, terms_at INTEGER NOT NULL, banned INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ledger (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), delta INTEGER NOT NULL,
    reason TEXT NOT NULL, ref TEXT, balance_after INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT NOT NULL, rarity TEXT NOT NULL, price INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS cases (id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS case_items (case_id INTEGER NOT NULL REFERENCES cases(id), item_id INTEGER NOT NULL REFERENCES items(id), weight INTEGER NOT NULL, PRIMARY KEY (case_id, item_id));
  CREATE TABLE IF NOT EXISTS inventory (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), item_id INTEGER NOT NULL REFERENCES items(id),
    value INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'owned', created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS inv_user ON inventory(user_id, status);
  CREATE TABLE IF NOT EXISTS openings (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), case_id INTEGER NOT NULL REFERENCES cases(id),
    item_id INTEGER NOT NULL REFERENCES items(id), inventory_id INTEGER NOT NULL, price INTEGER NOT NULL,
    server_seed_hash TEXT NOT NULL, client_seed TEXT NOT NULL, nonce INTEGER NOT NULL, ticket INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS seed_history (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, server_seed TEXT NOT NULL, server_seed_hash TEXT NOT NULL, last_nonce INTEGER NOT NULL, revealed_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS deposits (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), amount INTEGER NOT NULL, provider TEXT NOT NULL,
    provider_ref TEXT UNIQUE NOT NULL, status TEXT NOT NULL, pay_data TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS withdrawals (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), inventory_id INTEGER UNIQUE NOT NULL REFERENCES inventory(id),
    trade_url TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY, admin_id INTEGER NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT, created_at INTEGER NOT NULL);
  `);
  migrate(db);
  seed(db);
  return db;
}

// Migracoes aditivas (bancos criados antes desta versao ganham as colunas novas).
function migrate(db) {
  const has = (t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some((r) => r.name === c);
  const add = (t, c, def) => { if (!has(t, c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
  add('users', 'excluded_until', 'INTEGER');
  add('users', 'excluded_forever', 'INTEGER NOT NULL DEFAULT 0');
  add('users', 'terms_version', 'TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS rg_limits (
    user_id INTEGER NOT NULL REFERENCES users(id), period TEXT NOT NULL, amount INTEGER,
    pending_amount INTEGER, pending_at INTEGER, PRIMARY KEY (user_id, period))`);
}

// Idempotente: so cria o que falta. NAO sobrescreve pesos de caixas existentes.
function seed(db) {
  const insItem = db.prepare('INSERT OR IGNORE INTO items (key,name,rarity,price) VALUES (?,?,?,?)');
  for (const [k, [name, rarity, price]] of Object.entries(ITEMS)) insItem.run(k, name, rarity, price);
  const insCase = db.prepare('INSERT OR IGNORE INTO cases (slug,name,price) VALUES (?,?,?)');
  const insCI = db.prepare('INSERT OR IGNORE INTO case_items (case_id,item_id,weight) VALUES (?,?,?)');
  for (const [slug, name, price, list] of CASES) {
    const total = list.reduce((s, [, w]) => s + w, 0);
    if (total !== 10000) throw new Error(`pesos da caixa ${slug} somam ${total}, esperado 10000`);
    insCase.run(slug, name, price);
    const cid = db.prepare('SELECT id FROM cases WHERE slug=?').get(slug).id;
    for (const [k, w] of list) insCI.run(cid, db.prepare('SELECT id FROM items WHERE key=?').get(k).id, w);
  }
}

// Transacao imediata (bloqueia escritores concorrentes). fn deve ser sincrona.
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
}

module.exports = { open, tx };
