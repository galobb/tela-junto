'use strict';
// Provably fair: ticket = HMAC_SHA256(serverSeed, `${clientSeed}:${nonce}`) -> 52 bits -> [0, total)
const crypto = require('node:crypto');

const newServerSeed = () => crypto.randomBytes(32).toString('hex');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function ticket(serverSeed, clientSeed, nonce, total) {
  const h = crypto.createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}`).digest('hex');
  const n = parseInt(h.slice(0, 13), 16);          // 52 bits, exato em double
  return Math.floor((n / 2 ** 52) * total);
}

// entries: [{id, weight}] em ordem fixa (por item_id asc)
function pick(entries, t) {
  let acc = 0;
  for (const e of entries) { acc += e.weight; if (t < acc) return e; }
  throw new Error('ticket fora do intervalo');
}

module.exports = { newServerSeed, sha256, ticket, pick };
