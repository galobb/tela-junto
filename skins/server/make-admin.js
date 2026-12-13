'use strict';
// Uso: node server/make-admin.js email@exemplo.com   (promove um usuario existente a admin)
const path = require('node:path');
const { open } = require('./db');
const email = (process.argv[2] || '').toLowerCase();
if (!email) { console.error('Uso: node server/make-admin.js email@exemplo.com'); process.exit(1); }
const db = open(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'skinbox.db'));
const r = db.prepare("UPDATE users SET role='admin' WHERE lower(email)=?").run(email);
console.log(r.changes ? `${email} agora e admin.` : 'Usuario nao encontrado.');
