'use strict';
// Camada de pagamentos. Para producao implemente um provider real (Pix via PSP licenciado)
// com a mesma interface:  createCharge({userId, amount}) -> {ref, status, payData}
//                         verifyWebhook(rawBody, headers) -> {ref, status:'paid'} | null
const crypto = require('node:crypto');

function mockProvider(secret) {
  return {
    name: 'mock',
    // Ambiente de TESTE: confirma na hora. NUNCA habilitar em producao.
    createCharge({ userId, amount }) {
      return { ref: `mock_${userId}_${crypto.randomUUID()}`, status: 'paid', payData: { pix: 'MODO-TESTE' } };
    },
    verifyWebhook(raw, headers) {
      const sig = headers['x-signature'] || '';
      const mac = crypto.createHmac('sha256', secret).update(raw).digest('hex');
      if (sig.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(mac))) return null;
      const b = JSON.parse(raw);
      return { ref: String(b.ref), status: String(b.status) };
    },
    sign: (raw) => crypto.createHmac('sha256', secret).update(raw).digest('hex'),
  };
}

function fromEnv(env) {
  const name = env.PAYMENT_PROVIDER || '';
  if (name === 'mock') {
    if (env.NODE_ENV === 'production') throw new Error('PAYMENT_PROVIDER=mock e proibido em producao');
    return mockProvider(env.WEBHOOK_SECRET || 'dev-secret');
  }
  return null; // sem provider: depositos desativados (503)
}

module.exports = { fromEnv };
