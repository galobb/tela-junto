'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/server');

// Mercado Pago simulado
const calls = []; const payments = new Map(); let nextId = 9000;
async function fakeFetch(url, init) {
  calls.push({ url, ...init });
  const u = new URL(url); const j = (status, body) => ({ ok: status < 300, status, json: async () => body });
  if (init.headers.Authorization !== 'Bearer TOKEN_X') return j(401, { message: 'unauthorized' });
  if (init.method === 'POST' && u.pathname === '/v1/payments') {
    const b = JSON.parse(init.body); const id = ++nextId;
    const p = { id, status: 'pending', transaction_amount: b.transaction_amount, point_of_interaction: { transaction_data: { qr_code: '000201PIX' + id, qr_code_base64: 'QVFS', ticket_url: 'https://mp/t' } } };
    payments.set(String(id), p); return j(201, p);
  }
  const m = /^\/v1\/payments\/(\w+)$/.exec(u.pathname);
  if (init.method === 'GET' && m && payments.has(m[1])) return j(200, payments.get(m[1]));
  return j(404, { message: 'not found' });
}

let server, base, provider;
test.before(async () => {
  server = createApp({ DB_FILE: ':memory:', PAYMENT_PROVIDER: 'mercadopago', MP_ACCESS_TOKEN: 'TOKEN_X', MP_WEBHOOK_SECRET: 'whsec', PUBLIC_URL: 'https://meusite.com.br' }, { fetch: fakeFetch });
  provider = server.provider;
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
const hook = (id, { sig, reqId = 'req-1', ts = '1700000000000' } = {}) => fetch(`${base}/api/webhooks/payment?data.id=${id}&type=payment`, {
  method: 'POST', headers: { 'x-request-id': reqId, 'x-signature': `ts=${ts},v1=${sig ?? provider._sign(id, reqId, ts)}` }, body: JSON.stringify({ type: 'payment', data: { id: String(id) } }) }).then((r) => r.status);
const user = async (n) => { const c = client(); await c('POST', '/api/register', { email: `${n}@t.com`, username: n, password: 'senha-forte-1', birthdate: '1990-01-01', acceptTerms: true }); return c; };

test('cria cobranca Pix com os campos certos e devolve QR Code (sem creditar ainda)', async () => {
  const c = await user('mp1'); calls.length = 0;
  const d = await c('POST', '/api/deposits', { amount: 2550 });
  assert.equal(d.status, 'pending'); assert.equal(d.balance, 0); assert.match(d.payData.qrCode, /^000201PIX/);
  const req = calls[0]; const b = JSON.parse(req.body);
  assert.equal(req.url, 'https://api.mercadopago.com/v1/payments');
  assert.equal(b.transaction_amount, 25.5); assert.equal(b.payment_method_id, 'pix'); assert.equal(b.payer.email, 'mp1@t.com');
  assert.equal(b.notification_url, 'https://meusite.com.br/api/webhooks/payment');
  assert.ok(req.headers['X-Idempotency-Key']);
});

test('webhook assinado: consulta a API e credita UMA vez; assinatura invalida e rejeitada', async () => {
  const c = await user('mp2'); const d = await c('POST', '/api/deposits', { amount: 5000 });
  assert.equal(await hook(d.ref, { sig: 'ab'.repeat(32) }), 401);
  assert.equal((await c('GET', '/api/wallet')).balance, 0);
  payments.get(d.ref).status = 'approved';
  assert.equal(await hook(d.ref), 200); assert.equal(await hook(d.ref), 200);
  assert.equal((await c('GET', '/api/wallet')).balance, 5000);
});

test('webhook "approved" forjado nao credita: o que vale e o status na API', async () => {
  const c = await user('mp3'); const d = await c('POST', '/api/deposits', { amount: 5000 });
  // assinatura valida, mas pagamento ainda pending na API
  assert.equal(await hook(d.ref), 200);
  assert.equal((await c('GET', '/api/wallet')).balance, 0);
});

test('valor pago diferente do cobrado nao e creditado', async () => {
  const c = await user('mp4'); const d = await c('POST', '/api/deposits', { amount: 5000 });
  Object.assign(payments.get(d.ref), { status: 'approved', transaction_amount: 500 });
  await hook(d.ref); assert.equal((await c('GET', '/api/wallet')).balance, 0);
});

test('polling reconcilia quando o webhook nao chegou; nao le deposito de outro usuario', async () => {
  const c = await user('mp5'); const d = await c('POST', '/api/deposits', { amount: 1000 });
  assert.equal((await c('GET', '/api/deposits/' + d.ref)).status, 'pending');
  payments.get(d.ref).status = 'approved';
  const r = await c('GET', '/api/deposits/' + d.ref); assert.equal(r.status, 'paid'); assert.equal(r.balance, 1000);
  const outro = await user('mp6'); assert.equal((await outro('GET', '/api/deposits/' + d.ref)).status, 404);
});

test('falha do Mercado Pago vira 502 sem vazar detalhes; config incompleta nao sobe', async () => {
  const c = await user('mp7'); const orig = provider.createCharge;
  provider.createCharge = async () => { throw new Error('segredo interno'); };
  const r = await c('POST', '/api/deposits', { amount: 1000 }); provider.createCharge = orig;
  assert.equal(r.status, 502); assert.ok(!/segredo/.test(r.error));
  assert.throws(() => createApp({ DB_FILE: ':memory:', PAYMENT_PROVIDER: 'mercadopago' }), /Faltam variaveis/);
  assert.throws(() => createApp({ DB_FILE: ':memory:', PAYMENT_PROVIDER: 'mercadopago', MP_ACCESS_TOKEN: 'a', MP_WEBHOOK_SECRET: 'b', PUBLIC_URL: 'http://x' }), /https/);
});
