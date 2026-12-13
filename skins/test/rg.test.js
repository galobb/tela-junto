'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/server');

let server, base;
test.before(async () => {
  server = createApp({ DB_FILE: ':memory:', PAYMENT_PROVIDER: 'mock' });
  await new Promise((r) => server.listen(0, r)); base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());
function client() {
  let cookie = '';
  return async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { ...(await r.json()), status: r.status };
  };
}
const mk = async (n) => { const c = client(); const r = await c('POST', '/api/register', { email: `${n}@t.com`, username: n, password: 'senha-forte-1', birthdate: '1990-01-01', acceptTerms: true }); return { c, id: r.user.id }; };

test('exige login; cadastro grava a versao dos termos aceitos', async () => {
  assert.equal((await client()('GET', '/api/rg')).status, 401);
  const { id } = await mk('rg0');
  assert.equal(server.db.prepare('SELECT terms_version v FROM users WHERE id=?').get(id).v, '2026-12');
});

test('limite diario bloqueia deposito acima do restante (conta pagos e pendentes)', async () => {
  const { c } = await mk('rg1');
  assert.equal((await c('POST', '/api/rg/limits', { period: 'day', amount: 3000 })).status, 200);
  assert.equal((await c('POST', '/api/deposits', { amount: 2000 })).status, 200);
  const r = await c('POST', '/api/deposits', { amount: 1500 });
  assert.equal(r.status, 400); assert.match(r.error, /Disponível: R\$ 10,00/);
  assert.equal((await c('POST', '/api/deposits', { amount: 1000 })).status, 200);
  assert.equal((await c('POST', '/api/deposits', { amount: 1000 })).status, 400);
});

test('reduzir limite vale na hora; aumentar/remover so apos 24h', async () => {
  const { c, id } = await mk('rg2');
  await c('POST', '/api/rg/limits', { period: 'week', amount: 5000 });
  let r = await c('POST', '/api/rg/limits', { period: 'week', amount: 2000 }); assert.equal(r.appliedNow, true); assert.equal(r.limits.week.amount, 2000);
  r = await c('POST', '/api/rg/limits', { period: 'week', amount: 9000 }); assert.equal(r.appliedNow, false);
  assert.equal(r.limits.week.amount, 2000); assert.equal(r.limits.week.pending.amount, 9000);
  assert.equal((await c('POST', '/api/deposits', { amount: 3000 })).status, 400);   // ainda vale 2000
  r = await c('POST', '/api/rg/limits', { period: 'week', amount: null }); assert.equal(r.limits.week.pending.amount, null); // remocao agendada
  server.db.prepare('UPDATE rg_limits SET pending_at=1 WHERE user_id=?').run(id);     // "passaram 24h"
  assert.equal((await c('GET', '/api/rg')).limits.week.amount, null);
  assert.equal((await c('POST', '/api/deposits', { amount: 3000 })).status, 200);
  assert.equal((await c('POST', '/api/rg/limits', { period: 'week', amount: 500 })).status, 400); // minimo R$ 10
  assert.equal((await c('POST', '/api/rg/limits', { period: 'ano', amount: 5000 })).status, 400);
});

test('autoexclusao bloqueia deposito e abertura, nao prende skins nem encurta', async () => {
  const { c } = await mk('rg3'); await c('POST', '/api/deposits', { amount: 5000 });
  const o = await c('POST', '/api/cases/iniciante/open', {});
  assert.equal((await c('POST', '/api/rg/exclude', { days: 7 })).status, 400);            // sem confirm
  assert.equal((await c('POST', '/api/rg/exclude', { days: 3, confirm: true })).status, 400);
  const e = await c('POST', '/api/rg/exclude', { days: 7, confirm: true }); assert.equal(e.user.excluded, true);
  assert.equal((await c('POST', '/api/deposits', { amount: 1000 })).status, 403);
  assert.equal((await c('POST', '/api/cases/iniciante/open', {})).status, 403);
  assert.equal((await c('POST', '/api/rg/exclude', { days: 1, confirm: true })).status, 400); // nao encurta/refaz
  assert.equal((await c('POST', '/api/inventory/sell', { ids: [o.results[0].inventoryId] })).status, 200); // ainda vende
  assert.equal((await c('GET', '/api/me')).user.excluded, true);
});

test('autoexclusao expira sozinha; permanente nao', async () => {
  const { c, id } = await mk('rg4');
  await c('POST', '/api/rg/exclude', { days: 1, confirm: true });
  server.db.prepare('UPDATE users SET excluded_until=? WHERE id=?').run(Date.now() - 1000, id);
  assert.equal((await c('POST', '/api/deposits', { amount: 1000 })).status, 200);
  const p = await mk('rg5'); await p.c('POST', '/api/rg/exclude', { days: 'permanent', confirm: true });
  assert.equal((await p.c('POST', '/api/deposits', { amount: 1000 })).status, 403);
  assert.equal((await p.c('GET', '/api/me')).user.excludedForever, true);
});
