'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { open, tx } = require('./db');
const fair = require('./fair');
const payments = require('./payments');

const scrypt = promisify(crypto.scrypt);
const PUBLIC = path.join(__dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const TERMS_VERSION = '2026-12';
const TRADE_URL = /^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d+&token=[\w-]+$/;

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new HttpError(400, m);

function createApp(env = process.env, opts = {}) {
  const prod = env.NODE_ENV === 'production';
  const db = open(env.DB_FILE || path.join(__dirname, '..', 'data', 'skinbox.db'));
  const provider = payments.fromEnv(env, opts.fetch);
  const DAILY_DEPOSIT_CAP = Number(env.DAILY_DEPOSIT_CAP || 1000000); // centavos
  const adminEmail = (env.ADMIN_EMAIL || '').toLowerCase();
  const now = () => Date.now();

  // ---------- rate limit (em memoria; em multi-instancia use Redis) ----------
  const hits = new Map();
  function limit(key, max, windowMs) {
    const t = now(); const h = hits.get(key);
    if (!h || h.reset < t) { hits.set(key, { n: 1, reset: t + windowMs }); return; }
    if (++h.n > max) throw new HttpError(429, 'Muitas tentativas. Aguarde um pouco.');
  }
  setInterval(() => { const t = now(); for (const [k, v] of hits) if (v.reset < t) hits.delete(k); }, 60000).unref();

  // ---------- helpers ----------
  const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
  async function hashPw(pw) {
    const salt = crypto.randomBytes(16);
    const key = await scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 });
    return `s1$${salt.toString('hex')}$${key.toString('hex')}`;
  }
  async function checkPw(pw, stored) {
    const [v, s, k] = stored.split('$'); if (v !== 's1') return false;
    const key = await scrypt(pw, Buffer.from(s, 'hex'), 64, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(key, Buffer.from(k, 'hex'));
  }
  function credit(userId, delta, reason, ref) {
    const u = db.prepare('UPDATE users SET balance = balance + ? WHERE id = ? RETURNING balance').get(delta, userId);
    db.prepare('INSERT INTO ledger (user_id,delta,reason,ref,balance_after,created_at) VALUES (?,?,?,?,?,?)').run(userId, delta, reason, ref || null, u.balance, now());
    return u.balance;
  }
  const isExcluded = (u) => !!u.excluded_forever || (u.excluded_until && u.excluded_until > now());
  const publicUser = (u) => ({ id: u.id, username: u.username, email: u.email, balance: u.balance, role: u.role, tradeUrl: u.trade_url, excluded: isExcluded(u), excludedUntil: u.excluded_until || null, excludedForever: !!u.excluded_forever });
  const assertNotExcluded = (u) => { if (isExcluded(u)) throw new HttpError(403, u.excluded_forever ? 'Sua conta est\u00e1 em autoexclus\u00e3o permanente.' : 'Sua conta est\u00e1 em autoexclus\u00e3o at\u00e9 ' + new Date(u.excluded_until).toLocaleDateString('pt-BR') + '.'); };

  function sessionUser(req) {
    const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
    if (!m) return null;
    const row = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').get(sha(m[1]), now());
    return row && !row.banned ? row : null;
  }
  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(sha(token), userId, now() + 30 * 864e5);
    res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}${prod ? '; Secure' : ''}`);
  }
  const need = (req) => { const u = sessionUser(req); if (!u) throw new HttpError(401, 'Faça login para continuar.'); return u; };
  const ageOf = (iso) => { const b = new Date(iso + 'T00:00:00Z'); const n = new Date(); let a = n.getUTCFullYear() - b.getUTCFullYear(); if (n < new Date(Date.UTC(n.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()))) a--; return a; };

  const routes = [];
  const route = (method, re, fn) => routes.push([method, re, fn]);

  // ---------- auth ----------
  route('POST', /^\/api\/register$/, async (req, res, ctx) => {
    limit('reg:' + ctx.ip, 10, 3600e3);
    const b = ctx.body;
    const email = String(b.email || '').trim().toLowerCase(), username = String(b.username || '').trim(), pw = String(b.password || '');
    if (!/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(email)) throw bad('E-mail inválido.');
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) throw bad('Usuário: 3-20 caracteres (letras, números, _).');
    if (pw.length < 8 || pw.length > 128) throw bad('A senha precisa ter de 8 a 128 caracteres.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.birthdate)) || isNaN(Date.parse(b.birthdate))) throw bad('Data de nascimento inválida.');
    if (ageOf(b.birthdate) < 18) throw bad('Apenas maiores de 18 anos podem se cadastrar.');
    if (b.acceptTerms !== true) throw bad('Você precisa aceitar os Termos de Uso e confirmar ter 18+ anos.');
    const ph = await hashPw(pw);
    const seed = fair.newServerSeed();
    let id;
    try {
      id = db.prepare('INSERT INTO users (email,username,pass_hash,birthdate,role,server_seed,server_seed_hash,client_seed,created_at,terms_at,terms_version) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id')
        .get(email, username, ph, b.birthdate, email === adminEmail ? 'admin' : 'user', seed, fair.sha256(seed), crypto.randomBytes(8).toString('hex'), now(), now(), TERMS_VERSION).id;
    } catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'E-mail ou usuário já cadastrado.'); throw e; }
    startSession(res, id);
    return { user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)) };
  });

  route('POST', /^\/api\/login$/, async (req, res, ctx) => {
    limit('login:' + ctx.ip, 20, 600e3);
    const id = String(ctx.body.login || '').trim().toLowerCase(), pw = String(ctx.body.password || '');
    limit('loginid:' + id, 8, 600e3);
    const u = db.prepare('SELECT * FROM users WHERE lower(email)=? OR lower(username)=?').get(id, id);
    // compara sempre (evita enumerar usuarios por tempo de resposta)
    const ok = await checkPw(pw, u ? u.pass_hash : 's1$' + '00'.repeat(16) + '$' + '00'.repeat(64));
    if (!u || !ok || u.banned) throw new HttpError(401, 'Usuário ou senha incorretos.');
    startSession(res, u.id);
    return { user: publicUser(u) };
  });

  route('POST', /^\/api\/logout$/, (req, res) => {
    const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
    if (m) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(m[1]));
    res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return { ok: true };
  });

  route('GET', /^\/api\/me$/, (req) => { const u = sessionUser(req); return { user: u ? publicUser(u) : null }; });

  // ---------- caixas ----------
  const caseEntries = (caseId) => db.prepare('SELECT i.id,i.key,i.name,i.rarity,i.price,ci.weight FROM case_items ci JOIN items i ON i.id=ci.item_id WHERE ci.case_id=? ORDER BY i.id').all(caseId);
  const rtp = (price, es) => es.reduce((s, e) => s + e.price * e.weight, 0) / es.reduce((s, e) => s + e.weight, 0) / price;

  route('GET', /^\/api\/cases$/, () => {
    return { cases: db.prepare('SELECT * FROM cases WHERE active=1 ORDER BY price').all().map((c) => {
      const es = caseEntries(c.id);
      return { slug: c.slug, name: c.name, price: c.price, top: Math.max(...es.map((e) => e.price)), items: es.length };
    }) };
  });

  route('GET', /^\/api\/cases\/([\w-]+)$/, (req, res, ctx, [slug]) => {
    const c = db.prepare('SELECT * FROM cases WHERE slug=? AND active=1').get(slug);
    if (!c) throw new HttpError(404, 'Caixa não encontrada.');
    const es = caseEntries(c.id); const total = es.reduce((s, e) => s + e.weight, 0);
    return { slug: c.slug, name: c.name, price: c.price, rtp: rtp(c.price, es),
      total, items: (() => { let acc = 0; return es.map((e) => { const from = acc; acc += e.weight; return { id: e.id, name: e.name, rarity: e.rarity, price: e.price, chance: e.weight / total, from, to: acc }; }); })().sort((a, b) => b.price - a.price) };
  });

  route('POST', /^\/api\/cases\/([\w-]+)\/open$/, (req, res, ctx, [slug]) => {
    const user = need(req);
    limit('open:' + user.id, 60, 60e3);
    const qty = Number(ctx.body.quantity ?? 1);
    if (!Number.isInteger(qty) || qty < 1 || qty > 5) throw bad('Quantidade deve ser de 1 a 5.');
    return tx(db, () => {
      const c = db.prepare('SELECT * FROM cases WHERE slug=? AND active=1').get(slug);
      if (!c) throw new HttpError(404, 'Caixa não encontrada.');
      const u = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
      assertNotExcluded(u);
      const cost = c.price * qty;
      if (u.balance < cost) throw new HttpError(402, 'Saldo insuficiente.');
      const es = caseEntries(c.id); const total = es.reduce((s, e) => s + e.weight, 0);
      const results = []; let nonce = u.nonce;
      for (let i = 0; i < qty; i++, nonce++) {
        const t = fair.ticket(u.server_seed, u.client_seed, nonce, total);
        const it = fair.pick(es, t);
        const inv = db.prepare('INSERT INTO inventory (user_id,item_id,value,created_at) VALUES (?,?,?,?) RETURNING id').get(u.id, it.id, it.price, now());
        db.prepare('INSERT INTO openings (user_id,case_id,item_id,inventory_id,price,server_seed_hash,client_seed,nonce,ticket,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
          .run(u.id, c.id, it.id, inv.id, c.price, u.server_seed_hash, u.client_seed, nonce, t, now());
        results.push({ inventoryId: inv.id, item: { id: it.id, name: it.name, rarity: it.rarity, price: it.price }, nonce, ticket: t });
      }
      db.prepare('UPDATE users SET nonce=? WHERE id=?').run(nonce, u.id);
      const balance = credit(u.id, -cost, 'open', `${slug}x${qty}`);
      return { results, balance, serverSeedHash: u.server_seed_hash, clientSeed: u.client_seed, total };
    });
  });

  route('GET', /^\/api\/feed$/, () => {
    const rows = db.prepare('SELECT o.id,u.username,i.name,i.rarity,i.price,c.name AS caseName FROM openings o JOIN users u ON u.id=o.user_id JOIN items i ON i.id=o.item_id JOIN cases c ON c.id=o.case_id ORDER BY o.id DESC LIMIT 20').all();
    return { feed: rows.map((r) => ({ id: r.id, user: r.username.slice(0, 2) + '***', item: r.name, rarity: r.rarity, price: r.price, case: r.caseName })) };
  });

  // ---------- inventario ----------
  route('GET', /^\/api\/inventory$/, (req) => {
    const u = need(req);
    return { items: db.prepare("SELECT inv.id,inv.status,inv.value,i.name,i.rarity FROM inventory inv JOIN items i ON i.id=inv.item_id WHERE inv.user_id=? AND inv.status IN ('owned','withdrawing') ORDER BY inv.id DESC").all(u.id) };
  });

  route('POST', /^\/api\/inventory\/sell$/, (req, res, ctx) => {
    const user = need(req);
    const ids = ctx.body.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(Number.isInteger)) throw bad('Itens inválidos.');
    return tx(db, () => {
      let sum = 0;
      const sell = db.prepare("UPDATE inventory SET status='sold' WHERE id=? AND user_id=? AND status='owned' RETURNING value");
      for (const id of new Set(ids)) { const r = sell.get(id, user.id); if (r) sum += r.value; }
      if (!sum) throw bad('Nenhum item disponível para vender.');
      return { sold: sum, balance: credit(user.id, sum, 'sell', ids.join(',').slice(0, 200)) };
    });
  });

  route('POST', /^\/api\/profile\/trade-url$/, (req, res, ctx) => {
    const u = need(req); const url = String(ctx.body.tradeUrl || '').trim();
    if (!TRADE_URL.test(url)) throw bad('Link de troca inválido. Copie-o em Steam > Inventário > Ofertas de troca > Quem pode me enviar ofertas.');
    db.prepare('UPDATE users SET trade_url=? WHERE id=?').run(url, u.id);
    return { ok: true };
  });

  route('POST', /^\/api\/inventory\/(\d+)\/withdraw$/, (req, res, ctx, [id]) => {
    const user = need(req);
    return tx(db, () => {
      const u = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
      if (!u.trade_url) throw bad('Cadastre seu link de troca da Steam antes de retirar.');
      const r = db.prepare("UPDATE inventory SET status='withdrawing' WHERE id=? AND user_id=? AND status='owned'").run(Number(id), u.id);
      if (!r.changes) throw bad('Item indisponível para retirada.');
      db.prepare('INSERT INTO withdrawals (user_id,inventory_id,trade_url,created_at,updated_at) VALUES (?,?,?,?,?)').run(u.id, Number(id), u.trade_url, now(), now());
      return { ok: true };
    });
  });

  // ---------- provably fair ----------
  route('GET', /^\/api\/fair$/, (req) => {
    const u = need(req);
    return { serverSeedHash: u.server_seed_hash, clientSeed: u.client_seed, nonce: u.nonce,
      history: db.prepare('SELECT server_seed,server_seed_hash,last_nonce,revealed_at FROM seed_history WHERE user_id=? ORDER BY id DESC LIMIT 20').all(u.id) };
  });
  route('POST', /^\/api\/fair\/rotate$/, (req, res, ctx) => {
    const user = need(req);
    const cs = ctx.body.clientSeed === undefined ? null : String(ctx.body.clientSeed);
    if (cs !== null && !/^[\w-]{1,64}$/.test(cs)) throw bad('Client seed: 1-64 caracteres (letras, números, _ -).');
    return tx(db, () => {
      const u = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
      db.prepare('INSERT INTO seed_history (user_id,server_seed,server_seed_hash,last_nonce,revealed_at) VALUES (?,?,?,?,?)').run(u.id, u.server_seed, u.server_seed_hash, u.nonce, now());
      const seed = fair.newServerSeed();
      db.prepare('UPDATE users SET server_seed=?, server_seed_hash=?, nonce=0, client_seed=? WHERE id=?').run(seed, fair.sha256(seed), cs ?? u.client_seed, u.id);
      return { revealed: { serverSeed: u.server_seed, serverSeedHash: u.server_seed_hash, lastNonce: u.nonce, clientSeed: u.client_seed }, serverSeedHash: fair.sha256(seed), clientSeed: cs ?? u.client_seed };
    });
  });

  // ---------- jogo responsavel ----------
  const PERIODS = { day: 864e5, week: 7 * 864e5, month: 30 * 864e5 };  // janelas moveis
  const PERIOD_PT = { day: 'diário', week: 'semanal', month: 'mensal' };
  function loadLimits(userId) {
    const out = {};
    for (const p of Object.keys(PERIODS)) {
      let r = db.prepare('SELECT * FROM rg_limits WHERE user_id=? AND period=?').get(userId, p);
      if (r && r.pending_at && r.pending_at <= now()) { // aumento/remocao agendado venceu
        db.prepare('UPDATE rg_limits SET amount=?, pending_amount=NULL, pending_at=NULL WHERE user_id=? AND period=?').run(r.pending_amount, userId, p);
        r = { ...r, amount: r.pending_amount, pending_at: null, pending_amount: null };
      }
      out[p] = { amount: r ? r.amount : null, pending: r && r.pending_at ? { amount: r.pending_amount, at: r.pending_at } : null };
    }
    return out;
  }
  // Conta pagos + pendentes recentes (30 min) para nao burlar o limite gerando varios QR Codes.
  const usedIn = (userId, ms) => db.prepare("SELECT COALESCE(SUM(amount),0) s FROM deposits WHERE user_id=? AND created_at>? AND (status='paid' OR (status='pending' AND created_at>?))").get(userId, now() - ms, now() - 30 * 60e3).s;
  function checkDepositLimits(userId, amount) {
    const lim = loadLimits(userId);
    for (const [p, ms] of Object.entries(PERIODS)) {
      const cap = lim[p].amount; if (cap == null) continue;
      const left = Math.max(0, cap - usedIn(userId, ms));
      if (amount > left) throw bad(`Limite de depósito ${PERIOD_PT[p]} de R$ ${(cap / 100).toFixed(2).replace('.', ',')} excedido. Disponível: R$ ${(left / 100).toFixed(2).replace('.', ',')}.`);
    }
  }

  route('GET', /^\/api\/rg$/, (req) => {
    const u = need(req); const lim = loadLimits(u.id);
    return { limits: lim, used: Object.fromEntries(Object.entries(PERIODS).map(([p, ms]) => [p, usedIn(u.id, ms)])),
      exclusion: { active: !!isExcluded(u), until: u.excluded_until || null, forever: !!u.excluded_forever } };
  });

  // Reduzir limite vale na hora; aumentar/remover so apos 24h (protege contra impulso).
  route('POST', /^\/api\/rg\/limits$/, (req, res, ctx) => {
    const u = need(req); const { period } = ctx.body;
    if (!PERIODS[period]) throw bad('Período inválido.');
    const amount = ctx.body.amount === null ? null : Number(ctx.body.amount);
    if (amount !== null && (!Number.isInteger(amount) || amount < 1000 || amount > 1e8)) throw bad('Limite mínimo de R$ 10,00.');
    return tx(db, () => {
      const cur = loadLimits(u.id)[period].amount;
      const decrease = amount !== null && (cur === null || amount < cur);
      if (decrease) db.prepare('INSERT INTO rg_limits (user_id,period,amount) VALUES (?,?,?) ON CONFLICT(user_id,period) DO UPDATE SET amount=excluded.amount, pending_amount=NULL, pending_at=NULL').run(u.id, period, amount);
      else if (amount !== cur) db.prepare('INSERT INTO rg_limits (user_id,period,amount,pending_amount,pending_at) VALUES (?,?,NULL,?,?) ON CONFLICT(user_id,period) DO UPDATE SET pending_amount=excluded.pending_amount, pending_at=excluded.pending_at').run(u.id, period, amount, now() + 864e5);
      return { limits: loadLimits(u.id), appliedNow: decrease };
    });
  });

  // Autoexclusao: sem volta antecipada (so o suporte, por escrito). Bloqueia depositos e aberturas.
  route('POST', /^\/api\/rg\/exclude$/, (req, res, ctx) => {
    const u = need(req); const d = ctx.body.days;
    if (ctx.body.confirm !== true) throw bad('Confirmação necessária.');
    if (isExcluded(u)) throw bad('Você já está em autoexclusão.');
    if (d === 'permanent') db.prepare('UPDATE users SET excluded_forever=1 WHERE id=?').run(u.id);
    else if ([1, 7, 30, 90, 180].includes(d)) db.prepare('UPDATE users SET excluded_until=? WHERE id=?').run(now() + d * 864e5, u.id);
    else throw bad('Período inválido.');
    return { user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) };
  });

  // ---------- carteira / depositos ----------
  route('GET', /^\/api\/wallet$/, (req) => {
    const u = need(req);
    return { balance: u.balance, paymentsEnabled: !!provider,
      ledger: db.prepare('SELECT delta,reason,ref,balance_after,created_at FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 30').all(u.id) };
  });

  // Idempotente e confere o VALOR pago contra o valor cobrado (nunca credita a mais).
  function settleDeposit(ref, paidAmount) {
    return tx(db, () => {
      const row = db.prepare('SELECT user_id,amount,status FROM deposits WHERE provider_ref=?').get(ref);
      if (!row || row.status === 'paid') return false;
      if (paidAmount != null && paidAmount !== row.amount) { console.error(`deposito ${ref}: valor pago ${paidAmount} != cobrado ${row.amount}; NAO creditado`); return false; }
      db.prepare("UPDATE deposits SET status='paid' WHERE provider_ref=?").run(ref);
      credit(row.user_id, row.amount, 'deposit', ref);
      return true;
    });
  }
  function applyPayment(ev) {
    if (!ev || ev.ignored) return;
    if (ev.status === 'paid') settleDeposit(ev.ref, ev.amount);
    else if (ev.status === 'failed') db.prepare("UPDATE deposits SET status='failed' WHERE provider_ref=? AND status='pending'").run(ev.ref);
    else if (ev.status === 'refunded') console.error(`ATENCAO: pagamento ${ev.ref} estornado/chargeback; revisar manualmente`);
  }

  route('POST', /^\/api\/deposits$/, async (req, res, ctx) => {
    const u = need(req);
    if (!provider) throw new HttpError(503, 'Dep\u00f3sitos indispon\u00edveis: provedor de pagamento n\u00e3o configurado.');
    limit('dep:' + u.id, 10, 3600e3);
    const amount = Number(ctx.body.amount);
    if (!Number.isInteger(amount) || amount < 1000 || amount > 500000) throw bad('Dep\u00f3sito de R$ 10,00 a R$ 5.000,00.');
    assertNotExcluded(u);
    const today = db.prepare("SELECT COALESCE(SUM(amount),0) s FROM deposits WHERE user_id=? AND created_at>? AND status='paid'").get(u.id, now() - 864e5).s;
    if (today + amount > DAILY_DEPOSIT_CAP) throw bad('Limite di\u00e1rio de dep\u00f3sito atingido.');
    checkDepositLimits(u.id, amount);
    let ch;
    try { ch = await provider.createCharge({ userId: u.id, email: u.email, amount }); }
    catch (e) { console.error('createCharge falhou:', e.message); throw new HttpError(502, 'N\u00e3o foi poss\u00edvel gerar o Pix agora. Tente novamente.'); }
    db.prepare('INSERT INTO deposits (user_id,amount,provider,provider_ref,status,pay_data,created_at) VALUES (?,?,?,?,?,?,?)').run(u.id, amount, provider.name, ch.ref, 'pending', JSON.stringify(ch.payData), now());
    if (ch.status === 'paid') settleDeposit(ch.ref, amount);
    return { ref: ch.ref, status: ch.status, payData: ch.payData, balance: db.prepare('SELECT balance FROM users WHERE id=?').get(u.id).balance };
  });

  // Polling da tela do Pix. Se o webhook nao chegou, reconcilia consultando o provedor.
  route('GET', /^\/api\/deposits\/([\w-]+)$/, async (req, res, ctx, [ref]) => {
    const u = need(req); limit('depq:' + u.id, 120, 60e3);
    let d = db.prepare('SELECT status,amount FROM deposits WHERE provider_ref=? AND user_id=?').get(ref, u.id);
    if (!d) throw new HttpError(404, 'Dep\u00f3sito n\u00e3o encontrado.');
    if (d.status === 'pending' && provider && provider.getPayment) {
      try { applyPayment(await provider.getPayment(ref)); } catch (e) { console.error('reconciliacao falhou:', e.message); }
      d = db.prepare('SELECT status,amount FROM deposits WHERE provider_ref=? AND user_id=?').get(ref, u.id);
    }
    return { status: d.status, amount: d.amount, balance: db.prepare('SELECT balance FROM users WHERE id=?').get(u.id).balance };
  });

  route('POST', /^\/api\/webhooks\/payment$/, async (req, res, ctx) => {
    if (!provider) throw new HttpError(503, 'sem provedor');
    let ev;
    try { ev = await provider.handleWebhook(req, ctx.raw); }
    catch (e) { console.error('webhook:', e.message); throw new HttpError(502, 'falha ao consultar pagamento (tente de novo)'); } // 5xx => o provedor reenvia
    if (!ev) throw new HttpError(401, 'assinatura inv\u00e1lida');
    applyPayment(ev);
    return { ok: true };
  });

  // ---------- admin ----------
  const needAdmin = (req) => { const u = need(req); if (u.role !== 'admin') throw new HttpError(403, 'Acesso negado.'); return u; };
  const audit = (adminId, action, target, detail) => db.prepare('INSERT INTO admin_log (admin_id,action,target,detail,created_at) VALUES (?,?,?,?,?)').run(adminId, action, String(target ?? ''), detail == null ? null : String(detail).slice(0, 300), now());
  const one = (sql, ...a) => db.prepare(sql).get(...a);

  route('GET', /^\/api\/admin\/stats$/, (req) => {
    needAdmin(req);
    const day = now() - 864e5;
    const wagered = one('SELECT COALESCE(SUM(price),0) v FROM openings').v;
    const prizes = one('SELECT COALESCE(SUM(inv.value),0) v FROM openings o JOIN inventory inv ON inv.id=o.inventory_id').v;
    const w24 = one('SELECT COALESCE(SUM(price),0) v FROM openings WHERE created_at>?', day).v;
    const p24 = one('SELECT COALESCE(SUM(inv.value),0) v FROM openings o JOIN inventory inv ON inv.id=o.inventory_id WHERE o.created_at>?', day).v;
    return {
      users: one('SELECT COUNT(*) v FROM users').v, newUsers24h: one('SELECT COUNT(*) v FROM users WHERE created_at>?', day).v,
      depositsPaid: one("SELECT COALESCE(SUM(amount),0) v FROM deposits WHERE status='paid'").v,
      deposits24h: one("SELECT COALESCE(SUM(amount),0) v FROM deposits WHERE status='paid' AND created_at>?", day).v,
      pendingDeposits: one("SELECT COUNT(*) v FROM deposits WHERE status='pending'").v,
      openings: one('SELECT COUNT(*) v FROM openings').v, wagered, prizes, ggr: wagered - prizes,
      wagered24h: w24, ggr24h: w24 - p24, realizedRtp: wagered ? prizes / wagered : null,
      balanceLiability: one('SELECT COALESCE(SUM(balance),0) v FROM users').v,
      skinLiability: one("SELECT COALESCE(SUM(value),0) v FROM inventory WHERE status IN ('owned','withdrawing')").v,
      pendingWithdrawals: one("SELECT COUNT(*) v FROM withdrawals WHERE status='pending'").v,
    };
  });

  route('GET', /^\/api\/admin\/withdrawals$/, (req) => {
    needAdmin(req);
    const st = new URL(req.url, 'http://x').searchParams.get('status') || 'pending';
    if (!['pending', 'sent', 'rejected'].includes(st)) throw bad('status inv\u00e1lido');
    return { withdrawals: db.prepare('SELECT w.id,w.status,w.trade_url,w.note,w.created_at,w.updated_at,u.username,i.name,inv.value FROM withdrawals w JOIN users u ON u.id=w.user_id JOIN inventory inv ON inv.id=w.inventory_id JOIN items i ON i.id=inv.item_id WHERE w.status=? ORDER BY w.id DESC LIMIT 200').all(st) };
  });
  route('POST', /^\/api\/admin\/withdrawals\/(\d+)$/, (req, res, ctx, [id]) => {
    const adm = needAdmin(req);
    const st = ctx.body.status; if (!['sent', 'rejected'].includes(st)) throw bad('status deve ser sent ou rejected');
    const note = String(ctx.body.note || '').slice(0, 300);
    if (st === 'rejected' && note.length < 3) throw bad('Informe o motivo da recusa.');
    return tx(db, () => {
      const w = db.prepare("SELECT * FROM withdrawals WHERE id=? AND status='pending'").get(Number(id));
      if (!w) throw new HttpError(404, 'Retirada n\u00e3o encontrada ou j\u00e1 processada.');
      db.prepare('UPDATE withdrawals SET status=?, note=?, updated_at=? WHERE id=?').run(st, note, now(), w.id);
      db.prepare('UPDATE inventory SET status=? WHERE id=?').run(st === 'sent' ? 'withdrawn' : 'owned', w.inventory_id);
      audit(adm.id, 'withdrawal_' + st, w.id, note);
      return { ok: true };
    });
  });

  route('GET', /^\/api\/admin\/deposits$/, (req) => {
    needAdmin(req);
    return { deposits: db.prepare('SELECT d.id,d.amount,d.status,d.provider,d.provider_ref,d.created_at,u.username FROM deposits d JOIN users u ON u.id=d.user_id ORDER BY d.id DESC LIMIT 200').all() };
  });

  route('GET', /^\/api\/admin\/users$/, (req) => {
    needAdmin(req);
    const q = (new URL(req.url, 'http://x').searchParams.get('q') || '').trim().slice(0, 60).replace(/[%_\\]/g, '');
    const like = `%${q}%`;
    return { users: db.prepare("SELECT u.id,u.username,u.email,u.role,u.balance,u.banned,u.created_at,(SELECT COALESCE(SUM(amount),0) FROM deposits WHERE user_id=u.id AND status='paid') AS deposited,(SELECT COALESCE(SUM(price),0) FROM openings WHERE user_id=u.id) AS wagered FROM users u WHERE u.username LIKE ? OR u.email LIKE ? ORDER BY u.id DESC LIMIT 100").all(like, like) };
  });
  route('POST', /^\/api\/admin\/users\/(\d+)\/ban$/, (req, res, ctx, [id]) => {
    const adm = needAdmin(req); const banned = ctx.body.banned === true;
    const t = one('SELECT * FROM users WHERE id=?', Number(id));
    if (!t) throw new HttpError(404, 'Usu\u00e1rio n\u00e3o encontrado.');
    if (t.role === 'admin') throw bad('N\u00e3o \u00e9 poss\u00edvel bloquear um administrador.');
    tx(db, () => { db.prepare('UPDATE users SET banned=? WHERE id=?').run(banned ? 1 : 0, t.id); if (banned) db.prepare('DELETE FROM sessions WHERE user_id=?').run(t.id); audit(adm.id, banned ? 'ban' : 'unban', t.id, String(ctx.body.reason || '').slice(0, 200)); });
    return { ok: true };
  });
  // Ajuste manual de saldo: sempre com motivo, sempre no ledger e no log de auditoria.
  route('POST', /^\/api\/admin\/users\/(\d+)\/adjust$/, (req, res, ctx, [id]) => {
    const adm = needAdmin(req);
    const amount = Number(ctx.body.amount), reason = String(ctx.body.reason || '').trim();
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 1e7) throw bad('Valor inv\u00e1lido (centavos, diferente de zero).');
    if (reason.length < 3 || reason.length > 200) throw bad('Informe o motivo (3-200 caracteres).');
    return tx(db, () => {
      const t = one('SELECT id FROM users WHERE id=?', Number(id)); if (!t) throw new HttpError(404, 'Usu\u00e1rio n\u00e3o encontrado.');
      let balance;
      try { balance = credit(t.id, amount, 'admin_adjust', `admin${adm.id}: ${reason}`); }
      catch (e) { if (/CHECK|constraint/i.test(e.message)) throw bad('O saldo ficaria negativo.'); throw e; }
      audit(adm.id, 'adjust', t.id, `${amount} | ${reason}`);
      return { balance };
    });
  });

  route('GET', /^\/api\/admin\/log$/, (req) => {
    needAdmin(req);
    return { log: db.prepare('SELECT l.id,l.action,l.target,l.detail,l.created_at,u.username AS admin FROM admin_log l JOIN users u ON u.id=l.admin_id ORDER BY l.id DESC LIMIT 200').all() };
  });

  // ---------- servidor ----------
  async function readBody(req) {
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > 100e3) throw new HttpError(413, 'Corpo grande demais.'); chunks.push(c); }
    return Buffer.concat(chunks).toString('utf8');
  }

  const server = http.createServer(async (req, res) => {
    const headers = {
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    };
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    const send = (status, obj) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
    try {
      const url = new URL(req.url, 'http://x'); const p = url.pathname;
      if (p.startsWith('/api/')) {
        const ip = env.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress : req.socket.remoteAddress;
        let raw = '', body = {};
        if (req.method === 'POST') {
          raw = await readBody(req);
          if (p !== '/api/webhooks/payment') {
            if (!/^application\/json/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Content-Type deve ser application/json');
            try { body = raw ? JSON.parse(raw) : {}; } catch { throw bad('JSON inválido.'); }
            if (body === null || typeof body !== 'object' || Array.isArray(body)) throw bad('Corpo inválido.');
          }
        }
        for (const [m, re, fn] of routes) {
          const mm = re.exec(p);
          if (m === req.method && mm) return send(200, await fn(req, res, { body, raw, ip }, mm.slice(1)));
        }
        throw new HttpError(404, 'Rota não encontrada.');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Método não permitido.');
      let file = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : p));
      if (!file.startsWith(PUBLIC + path.sep)) throw new HttpError(403, 'Proibido.');
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) throw new HttpError(404, 'Não encontrado.');
      res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
      res.end(fs.readFileSync(file));
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      if (res.headersSent) return res.end();
      res.statusCode = e.status || 500; res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: e instanceof HttpError ? e.message : 'Erro interno.' }));
    }
  });
  server.db = db; server.provider = provider;
  return server;
}

module.exports = { createApp };

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, () => console.log(`SkinBox em http://localhost:${port}`));
}
