'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/server');

let server, base;
test.before(async () => {
  server = createApp({ DB_FILE: ':memory:', PAYMENT_PROVIDER: 'mock', ADMIN_EMAIL: 'boss@t.com' });
  await new Promise((r) => server.listen(0, r)); base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, ...(await r.json()) };
  };
}
const mk = async (n, email) => { const c = client(); const r = await c('POST', '/api/register', { email: email || `${n}@t.com`, username: n, password: 'senha-forte-1', birthdate: '1990-01-01', acceptTerms: true }); return { c, id: r.user.id }; };

test('todas as rotas admin: 401 sem login e 403 para usuario comum', async () => {
  const anon = client(), { c } = await mk('comum');
  const rotas = [['GET', '/api/admin/stats'], ['GET', '/api/admin/withdrawals'], ['GET', '/api/admin/deposits'], ['GET', '/api/admin/users'], ['GET', '/api/admin/log'],
    ['POST', '/api/admin/withdrawals/1', { status: 'sent' }], ['POST', '/api/admin/users/1/ban', { banned: true }], ['POST', '/api/admin/users/1/adjust', { amount: 100, reason: 'xxx' }]];
  for (const [m, u, b] of rotas) { assert.equal((await anon(m, u, b)).status, 401, u); assert.equal((await c(m, u, b)).status, 403, u); }
});

test('stats refletem depositos, aberturas e passivos', async () => {
  const { c } = await mk('jog1'); await c('POST', '/api/deposits', { amount: 5000 }); await c('POST', '/api/cases/iniciante/open', { quantity: 2 });
  const { c: adm } = await mk('boss', 'boss@t.com');
  const s = await adm('GET', '/api/admin/stats');
  assert.equal(s.status, 200); assert.ok(s.depositsPaid >= 5000); assert.equal(s.openings, 2); assert.equal(s.wagered, 1000);
  assert.equal(s.ggr, s.wagered - s.prizes); assert.equal(s.balanceLiability, 4000);
  assert.ok(s.skinLiability > 0);
});

test('bloquear derruba a sessao e impede login; desbloquear restaura; admin nao e bloqueavel', async () => {
  const { c, id } = await mk('mau');
  const a = client(); await a('POST', '/api/login', { login: 'boss', password: 'senha-forte-1' });
  assert.equal((await a('POST', `/api/admin/users/${id}/ban`, { banned: true, reason: 'fraude' })).status, 200);
  assert.equal((await c('GET', '/api/me')).user, null);
  assert.equal((await client()('POST', '/api/login', { login: 'mau', password: 'senha-forte-1' })).status, 401);
  assert.equal((await a('POST', `/api/admin/users/${id}/ban`, { banned: false })).status, 200);
  assert.equal((await client()('POST', '/api/login', { login: 'mau', password: 'senha-forte-1' })).status, 200);
  const me = (await a('GET', '/api/me')).user;
  assert.equal((await a('POST', `/api/admin/users/${me.id}/ban`, { banned: true })).status, 400);
});

test('ajuste de saldo: exige motivo, vai ao ledger e ao log, nao deixa ficar negativo', async () => {
  const { c, id } = await mk('cliente'); const a = client(); await a('POST', '/api/login', { login: 'boss', password: 'senha-forte-1' });
  assert.equal((await a('POST', `/api/admin/users/${id}/adjust`, { amount: 500, reason: '' })).status, 400);
  assert.equal((await a('POST', `/api/admin/users/${id}/adjust`, { amount: 0.5, reason: 'abc' })).status, 400);
  assert.equal((await a('POST', `/api/admin/users/${id}/adjust`, { amount: 500, reason: 'bonus de boas-vindas' })).balance, 500);
  assert.equal((await a('POST', `/api/admin/users/${id}/adjust`, { amount: -900, reason: 'correcao' })).status, 400);
  assert.equal((await c('GET', '/api/wallet')).balance, 500);
  assert.ok((await c('GET', '/api/wallet')).ledger.some((l) => l.reason === 'admin_adjust'));
  const log = (await a('GET', '/api/admin/log')).log; assert.ok(log.some((l) => l.action === 'adjust' && l.admin === 'boss'));
});

test('retirada recusada exige motivo e devolve a skin ao inventario', async () => {
  const { c } = await mk('sacador'); await c('POST', '/api/deposits', { amount: 1000 });
  const o = await c('POST', '/api/cases/iniciante/open', {}); const inv = o.results[0].inventoryId;
  await c('POST', '/api/profile/trade-url', { tradeUrl: 'https://steamcommunity.com/tradeoffer/new/?partner=1&token=ab' });
  await c('POST', `/api/inventory/${inv}/withdraw`, {});
  const a = client(); await a('POST', '/api/login', { login: 'boss', password: 'senha-forte-1' });
  const q = (await a('GET', '/api/admin/withdrawals')).withdrawals.find((w) => w.username === 'sacador');
  assert.equal((await a('POST', `/api/admin/withdrawals/${q.id}`, { status: 'rejected' })).status, 400);
  assert.equal((await a('POST', `/api/admin/withdrawals/${q.id}`, { status: 'rejected', note: 'trade URL privada' })).status, 200);
  assert.ok((await c('GET', '/api/inventory')).items.some((i) => i.id === inv && i.status === 'owned'));
  assert.ok((await a('GET', '/api/admin/withdrawals?status=rejected')).withdrawals.some((w) => w.id === q.id));
});

test('busca de usuarios nao quebra com curingas SQL', async () => {
  const a = client(); await a('POST', '/api/login', { login: 'boss', password: 'senha-forte-1' });
  assert.equal((await a('GET', '/api/admin/users?q=jog1')).users.length, 1);
  assert.equal((await a('GET', "/api/admin/users?q=%25'%3B--")).status, 200);
});
