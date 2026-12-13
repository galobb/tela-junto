'use strict';
// Camada de pagamentos. Interface de um provider:
//   async createCharge({userId, email, amount}) -> {ref, status:'pending'|'paid', payData, amount}
//   async handleWebhook(req, raw)               -> {ref, status, amount} | null   (assinatura invalida => null)
//   async getPayment(ref)                       -> {ref, status, amount}          (opcional; reconciliacao)
// status: 'paid' | 'pending' | 'failed' | 'refunded'.  amount em centavos.
const crypto = require('node:crypto');

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// ---------------------------------------------------------------- MOCK (so dev)
function mockProvider(secret) {
  return {
    name: 'mock',
    async createCharge({ userId, amount }) { return { ref: `mock_${userId}_${crypto.randomUUID()}`, status: 'paid', amount, payData: { note: 'MODO-TESTE' } }; },
    async handleWebhook(req, raw) {
      const mac = crypto.createHmac('sha256', secret).update(raw).digest('hex');
      if (!safeEq(req.headers['x-signature'] || '', mac)) return null;
      const b = JSON.parse(raw); return { ref: String(b.ref), status: String(b.status) };
    },
  };
}

// ---------------------------------------------------------------- MERCADO PAGO (Pix)
// Docs: POST /v1/payments (payment_method_id 'pix'), GET /v1/payments/{id}, webhook x-signature (HMAC-SHA256).
const MP_STATUS = { approved: 'paid', pending: 'pending', in_process: 'pending', authorized: 'pending', cancelled: 'failed', rejected: 'failed', refunded: 'refunded', charged_back: 'refunded' };

function mercadoPago({ token, webhookSecret, publicUrl, fetchImpl }) {
  async function call(method, path, body, headers = {}) {
    const r = await fetchImpl('https://api.mercadopago.com' + path, {
      method, signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(`Mercado Pago ${r.status}: ${j.message || j.error || 'erro'}`); e.status = r.status; throw e; }
    return j;
  }
  const norm = (p) => ({ ref: String(p.id), status: MP_STATUS[p.status] || 'pending', amount: Math.round(Number(p.transaction_amount) * 100) });

  return {
    name: 'mercadopago',
    async createCharge({ userId, email, amount }) {
      const p = await call('POST', '/v1/payments', {
        transaction_amount: amount / 100, description: 'Deposito SkinBox', payment_method_id: 'pix',
        payer: { email }, external_reference: `u${userId}`, notification_url: `${publicUrl}/api/webhooks/payment`,
      }, { 'X-Idempotency-Key': crypto.randomUUID() });
      const t = p.point_of_interaction && p.point_of_interaction.transaction_data;
      if (!t || !t.qr_code) throw new Error('Mercado Pago nao devolveu o QR Code do Pix');
      return { ...norm(p), amount, payData: { qrCode: t.qr_code, qrCodeBase64: t.qr_code_base64, ticketUrl: t.ticket_url } };
    },
    async getPayment(ref) { return norm(await call('GET', `/v1/payments/${encodeURIComponent(ref)}`)); },

    // Valida x-signature e, em vez de confiar no corpo do aviso, CONSULTA o pagamento na API.
    async handleWebhook(req, raw) {
      const url = new URL(req.url, 'http://x');
      let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch {}
      const type = url.searchParams.get('type') || url.searchParams.get('topic') || body.type;
      let dataId = url.searchParams.get('data.id') || (body.data && body.data.id);
      if (type !== 'payment' || !dataId) return { ignored: true };
      dataId = String(dataId);
      const sig = String(req.headers['x-signature'] || '');
      const parts = Object.fromEntries(sig.split(',').map((s) => s.trim().split('=').map((x) => x.trim())).filter((a) => a.length === 2));
      if (!parts.ts || !parts.v1) return null;
      const reqId = req.headers['x-request-id'];
      const idForSig = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
      const manifest = `id:${idForSig};` + (reqId ? `request-id:${reqId};` : '') + `ts:${parts.ts};`;
      const mac = crypto.createHmac('sha256', webhookSecret).update(manifest).digest('hex');
      if (!safeEq(parts.v1, mac)) return null;
      return norm(await call('GET', `/v1/payments/${encodeURIComponent(dataId)}`));
    },
    // so para testes
    _sign(dataId, reqId, ts) { return crypto.createHmac('sha256', webhookSecret).update(`id:${dataId};request-id:${reqId};ts:${ts};`).digest('hex'); },
  };
}

function fromEnv(env, fetchImpl = globalThis.fetch) {
  const name = env.PAYMENT_PROVIDER || '';
  if (name === 'mock') {
    if (env.NODE_ENV === 'production') throw new Error('PAYMENT_PROVIDER=mock e proibido em producao');
    return mockProvider(env.WEBHOOK_SECRET || 'dev-secret');
  }
  if (name === 'mercadopago') {
    const miss = ['MP_ACCESS_TOKEN', 'MP_WEBHOOK_SECRET', 'PUBLIC_URL'].filter((k) => !env[k]);
    if (miss.length) throw new Error('Faltam variaveis para Mercado Pago: ' + miss.join(', '));
    if (!/^https:\/\//.test(env.PUBLIC_URL)) throw new Error('PUBLIC_URL deve ser https:// (o Mercado Pago so notifica URLs publicas)');
    return mercadoPago({ token: env.MP_ACCESS_TOKEN, webhookSecret: env.MP_WEBHOOK_SECRET, publicUrl: env.PUBLIC_URL.replace(/\/$/, ''), fetchImpl });
  }
  return null; // sem provider: depositos desativados (503)
}

module.exports = { fromEnv, mercadoPago };
