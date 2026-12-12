'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createApp } = require('../server/server');

let server, base;
test.before(async () => {
  server = createApp({ DB_FILE: ':memory:', PAYMENT_PROVIDER: 'mock', WEBHOOK_SECRET: 'x', ADMIN_EMAIL: 'admin@t.com' });
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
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
const reg = (c, n, extra = {}) => c('POST', '/api/register', { email: `${n}@t.com`, username: n, password: 'senha-forte-1', birthdate: '1990-01-01', acceptTerms: true, ...extra });

test('cadastro: valida idade, termos, duplicidade e login/logout', async () => {
  const c = client();
  assert.equal((await reg(c, 'menor', { birthdate: new Date(Date.now() - 17 * 365 * 864e5).toISOString().slice(0, 10) })).status, 400);
  assert.equal((await reg(c, 'semtermo', { acceptTerms: false })).status, 400);
  assert.equal((await reg(c, 'ana')).status, 200);
  assert.equal((await c('GET', '/api/me')).user.username, 'ana');
  assert.equal((await reg(client(), 'ana')).status, 409);
  await c('POST', '/api/logout', {});
  assert.equal((await c('GET', '/api/me')).user, null);
  assert.equal((await c('POST', '/api/login', { login: 'ana', password: 'errada123' })).status, 401);
  assert.equal((await c('POST', '/api/login', { login: 'ANA@t.com', password: 'senha-forte-1' })).status, 200);
});

test('abrir caixa exige login e saldo; debita; resultado e verificavel (provably fair)', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/cases/iniciante/open', {})).status, 401);
  await reg(c, 'bia');
  assert.equal((await c('POST', '/api/cases/iniciante/open', {})).status, 402);
  const d = await c('POST', '/api/deposits', { amount: 5000 });
  assert.equal(d.balance, 5000);
  const o = await c('POST', '/api/cases/iniciante/open', { quantity: 5 });
  assert.equal(o.status, 200); assert.equal(o.balance, 5000 - 5 * 500); assert.equal(o.results.length, 5);
  const f = await c('GET', '/api/fair'); assert.equal(f.nonce, 5);
  const rot = await c('POST', '/api/fair/rotate', { clientSeed: 'meu-seed' });
  // 1) o hash publicado antes bate com a seed revelada
  assert.equal(crypto.createHash('sha256').update(rot.revealed.serverSeed).digest('hex'), o.serverSeedHash);
  // 2) recalcula cada ticket independentemente
  for (const r of o.results) {
    const h = crypto.createHmac('sha256', rot.revealed.serverSeed).update(`${o.clientSeed}:${r.nonce}`).digest('hex');
    assert.equal(Math.floor(parseInt(h.slice(0, 13), 16) / 2 ** 52 * o.total), r.ticket);
  }
  // 3) o item corresponde ao intervalo do ticket
  const det = await c('GET', '/api/cases/iniciante');
  for (const r of o.results) { const it = det.items.find((i) => i.id === r.item.id); assert.ok(r.ticket >= it.from && r.ticket < it.to); }
  assert.equal((await c('GET', '/api/fair')).nonce, 0);
});

test('RTP das caixas entre 80% e 97% (margem da casa)', async () => {
  const c = client();
  for (const s of ['iniciante', 'classica', 'elite']) {
    const d = await c('GET', '/api/cases/' + s);
    assert.ok(d.rtp > 0.8 && d.rtp < 0.97, `${s} rtp=${d.rtp}`);
    assert.equal(d.items.reduce((a, i) => a + (i.to - i.from), 0), 10000);
  }
});

test('vender, retirar (exige trade URL) e fluxo admin', async () => {
  const c = client(); await reg(c, 'caio'); await c('POST', '/api/deposits', { amount: 5000 });
  const o = await c('POST', '/api/cases/iniciante/open', { quantity: 2 });
  const [a, b] = o.results;
  assert.equal((await c('POST', `/api/inventory/${a.inventoryId}/withdraw`, {})).status, 400); // sem trade url
  assert.equal((await c('POST', '/api/profile/trade-url', { tradeUrl: 'http://evil.com' })).status, 400);
  assert.equal((await c('POST', '/api/profile/trade-url', { tradeUrl: 'https://steamcommunity.com/tradeoffer/new/?partner=123&token=abc_D-1' })).status, 200);
  assert.equal((await c('POST', `/api/inventory/${a.inventoryId}/withdraw`, {})).status, 200);
  assert.equal((await c('POST', `/api/inventory/${a.inventoryId}/withdraw`, {})).status, 400); // nao duplica
  const s = await c('POST', '/api/inventory/sell', { ids: [a.inventoryId, b.inventoryId, b.inventoryId] });
  assert.equal(s.sold, b.item.price); // so o 'b' (a esta em retirada); sem venda dupla
  assert.equal((await c('GET', '/api/admin/withdrawals')).status, 403);
  const adm = client(); await reg(adm, 'admin');
  const q = await adm('GET', '/api/admin/withdrawals'); assert.equal(q.withdrawals.length, 1);
  assert.equal((await adm('POST', `/api/admin/withdrawals/${q.withdrawals[0].id}`, { status: 'sent' })).status, 200);
  assert.equal((await adm('POST', `/api/admin/withdrawals/${q.withdrawals[0].id}`, { status: 'sent' })).status, 404);
  assert.ok(!(await c('GET', '/api/inventory')).items.some((i) => i.id === a.inventoryId));
});

test('sem gasto duplo: aberturas paralelas com saldo para uma so', async () => {
  const c = client(); await reg(c, 'duda'); await c('POST', '/api/deposits', { amount: 1000 }); // R$10
  await c('POST', '/api/inventory/sell', { ids: [-1] }).catch(() => {});
  const rs = await Promise.all(Array.from({ length: 6 }, () => c('POST', '/api/cases/classica/open', {}))); // R$20 cada
  assert.equal(rs.filter((r) => r.status === 200).length, 0);
  const rs2 = await Promise.all(Array.from({ length: 6 }, () => c('POST', '/api/cases/iniciante/open', {}))); // R$5 cada, saldo R$10
  assert.equal(rs2.filter((r) => r.status === 200).length, 2);
  assert.equal((await c('GET', '/api/wallet')).balance, 0);
});

test('webhook: assinatura obrigatoria e credito idempotente', async () => {
  const c = client(); await reg(c, 'edu');
  const ref = 'pix_123';
  server.db.prepare("INSERT INTO deposits (user_id,amount,provider,provider_ref,status,created_at) VALUES ((SELECT id FROM users WHERE username='edu'),2500,'mock',?, 'pending',1)").run(ref);
  const raw = JSON.stringify({ ref, status: 'paid' });
  const post = (sig) => fetch(base + '/api/webhooks/payment', { method: 'POST', headers: { 'x-signature': sig }, body: raw }).then((r) => r.status);
  assert.equal(await post('00'.repeat(32)), 401);
  const sig = crypto.createHmac('sha256', 'x').update(raw).digest('hex');
  assert.equal(await post(sig), 200); assert.equal(await post(sig), 200);
  assert.equal((await c('GET', '/api/wallet')).balance, 2500);
});

test('CSRF/validacao: POST sem JSON e rejeitado; path traversal bloqueado', async () => {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(r.status, 415);
  const t = await fetch(base + '/..%2fserver%2fdb.js'); assert.notEqual(t.status, 200);
});
