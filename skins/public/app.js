'use strict';
const $ = (s, r = document) => r.querySelector(s);
const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const RAR = { consumer: 'Consumidor', industrial: 'Industrial', milspec: 'Militar', restricted: 'Restrito', classified: 'Classificado', covert: 'Secreto', gold: 'Raro Especial' };
let user = null;

// DOM builder seguro: textos sempre via textContent (sem innerHTML -> sem XSS)
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Erro'); e.status = r.status; throw e; }
  return j;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3200); }

// ---------- skin card ----------
const icon = (n) => n.startsWith('★') ? (n.includes('Gloves') ? '\u{1F9E4}' : '\u{1F5E1}️') : /AWP|SSG/.test(n) ? '\u{1F3AF}' : '\u{1F52B}';
function skin(it, extra) {
  return h('div', { class: 'skin r-' + it.rarity }, h('div', { class: 'gun' }, icon(it.name)), h('div', { class: 'nm' }, it.name), h('div', { class: 'pr' }, brl(it.price ?? it.value)), extra);
}

// ---------- modais ----------
function modal(...content) { const b = $('#modalBody'); b.replaceChildren(...content); $('#modalOverlay').hidden = false; }
function closeAll() { $('#modalOverlay').hidden = true; $('#authOverlay').hidden = true; }
document.addEventListener('click', (e) => { if (e.target.matches('[data-close]') || e.target.classList.contains('overlay')) closeAll(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });

// ---------- auth overlay ----------
function openAuth(tab = 'login') {
  setTab(tab); $('#authOverlay').hidden = false;
  setTimeout(() => $(tab === 'login' ? '#loginForm input' : '#registerForm input').focus(), 30);
}
function setTab(tab) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  $('#loginForm').hidden = tab !== 'login'; $('#registerForm').hidden = tab !== 'register';
  $('#authTitle').textContent = tab === 'login' ? 'Entrar' : 'Criar conta';
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
async function submitAuth(form, url, build) {
  const err = $('[data-err]', form), btn = $('button[type=submit]', form);
  err.textContent = ''; btn.disabled = true;
  try { const r = await api('POST', url, build(new FormData(form))); user = r.user; form.reset(); closeAll(); drawAuth(); toast('Bem-vindo, ' + user.username + '!'); route(); }
  catch (e) { err.textContent = e.message; } finally { btn.disabled = false; }
}
$('#loginForm').addEventListener('submit', (e) => { e.preventDefault(); submitAuth(e.target, '/api/login', (f) => ({ login: f.get('login'), password: f.get('password') })); });
$('#registerForm').addEventListener('submit', (e) => { e.preventDefault(); submitAuth(e.target, '/api/register', (f) => ({ email: f.get('email'), username: f.get('username'), password: f.get('password'), birthdate: f.get('birthdate'), acceptTerms: f.get('acceptTerms') === 'on' })); });

function drawAuth() {
  const bar = $('#authbar');
  document.querySelectorAll('[data-nav=admin]').forEach((a) => (a.hidden = !(user && user.role === 'admin')));
  if (!user) { bar.replaceChildren(h('button', { class: 'btn ghost', onclick: () => openAuth('login') }, 'Entrar'), h('button', { class: 'btn acc', onclick: () => openAuth('register') }, 'Criar conta')); return; }
  startReminder();
  bar.replaceChildren(...[
    h('span', { class: 'bal', id: 'bal' }, brl(user.balance)),
    h('button', { class: 'btn acc', onclick: depositModal }, '+ Depositar'),
    user.excluded ? h('a', { class: 'chip', href: '#/rg' }, 'Autoexcluído') : null,
    h('span', { class: 'mut' }, user.username),
    h('button', { class: 'btn ghost sm', onclick: async () => { await api('POST', '/api/logout', {}); user = null; drawAuth(); location.hash = '#/'; route(); } }, 'Sair')].filter(Boolean));
}
function setBalance(b) { user.balance = b; const el = $('#bal'); if (el) el.textContent = brl(b); }

function depositModal() {
  const err = h('p', { class: 'err' }); const custom = h('input', { type: 'number', min: 10, max: 5000, step: 1, placeholder: 'Outro valor (R$)' });
  const pay = async (cents) => {
    err.textContent = '';
    if (!Number.isInteger(cents) || cents < 1000) { err.textContent = 'Valor m\u00ednimo: R$ 10,00.'; return; }
    try {
      const r = await api('POST', '/api/deposits', { amount: cents });
      if (r.status === 'paid') { setBalance(r.balance); closeAll(); toast('Dep\u00f3sito confirmado!'); }
      else pixModal(r, cents);
    } catch (e) { err.textContent = e.message; }
  };
  modal(h('h2', null, 'Depositar via Pix'), h('p', { class: 'mut' }, 'Escolha o valor (m\u00edn. R$ 10, m\u00e1x. R$ 5.000 por dep\u00f3sito).'),
    h('div', { class: 'amounts' }, [10, 25, 50, 100, 250].map((v) => h('button', { class: 'btn', onclick: () => pay(v * 100) }, brl(v * 100)))),
    h('div', { class: 'actions' }, custom, h('button', { class: 'btn acc', onclick: () => pay(Math.round(Number(custom.value) * 100)) }, 'Gerar Pix')), err);
}

// Tela do Pix: QR + copia-e-cola; consulta o servidor ate o pagamento ser confirmado.
function pixModal(r, cents) {
  const code = r.payData.qrCode;
  const status = h('p', { class: 'mut' }, 'Aguardando pagamento\u2026');
  const copy = h('input', { readonly: true, value: code });
  const body = h('div', { class: 'win' }, h('h2', null, 'Pague ' + brl(cents) + ' via Pix'),
    r.payData.qrCodeBase64 ? h('img', { class: 'qr', alt: 'QR Code Pix', src: 'data:image/png;base64,' + r.payData.qrCodeBase64 }) : null,
    h('p', { class: 'mut' }, 'Abra o app do seu banco, escolha Pix e leia o QR Code ou use o c\u00f3digo copia e cola:'),
    h('div', { class: 'actions' }, copy, h('button', { class: 'btn acc', onclick: async () => { copy.select(); try { await navigator.clipboard.writeText(code); } catch {} toast('C\u00f3digo copiado!'); } }, 'Copiar')),
    status);
  modal(body);
  let tries = 0;
  const poll = async () => {
    if (!document.contains(body)) return; // modal fechado: para
    try {
      const d = await api('GET', '/api/deposits/' + encodeURIComponent(r.ref));
      if (d.status === 'paid') { setBalance(d.balance); closeAll(); toast('Pix confirmado! ' + brl(d.amount) + ' adicionados.'); return; }
      if (d.status === 'failed') { status.textContent = 'Pagamento recusado ou expirado. Gere um novo Pix.'; return; }
    } catch {}
    if (++tries < 600) setTimeout(poll, 3000); else status.textContent = 'Tempo esgotado. Se voc\u00ea pagou, o saldo entra assim que o banco confirmar.';
  };
  setTimeout(poll, 3000);
}

// ---------- router ----------
const view = $('#view');
async function route() {
  const hash = location.hash.slice(1) || '/';
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + hash || (hash === '/' && a.dataset.nav === 'home')));
  try {
    if (hash === '/') await pageHome();
    else if (hash.startsWith('/case/')) await pageCase(hash.slice(6));
    else if (hash === '/inventory') await pageInventory();
    else if (hash === '/fair') await pageFair();
    else if (hash === '/admin') await pageAdmin();
    else if (hash === '/terms') pageLegal('terms');
    else if (hash === '/privacy') pageLegal('privacy');
    else if (hash === '/rg') await pageRg();
    else view.replaceChildren(h('h1', null, 'Página não encontrada'));
  } catch (e) { view.replaceChildren(h('p', { class: 'mut' }, e.message)); }
}
window.addEventListener('hashchange', route);

async function pageHome() {
  const { cases } = await api('GET', '/api/cases');
  view.replaceChildren(h('h1', null, 'Abra caixas, ganhe skins'), h('p', { class: 'mut' }, 'Todas as aberturas são verificáveis (provably fair) e as chances ficam visíveis em cada caixa.'),
    h('div', { class: 'grid' }, cases.map((c) => h('a', { class: 'case', href: '#/case/' + c.slug }, h('div', { class: 'box' }, '\u{1F4E6}'), h('h3', null, c.name), h('p', { class: 'mut' }, 'Prêmio máximo ' + brl(c.top)), h('span', { class: 'price' }, brl(c.price))))));
}

async function pageCase(slug) {
  const c = await api('GET', '/api/cases/' + encodeURIComponent(slug));
  let qty = 1, busy = false;
  const strip = h('div', { class: 'strip' }), roul = h('div', { class: 'roulette' }, strip);
  const qbtns = [1, 2, 3, 5].map((n) => h('button', { class: 'btn' + (n === 1 ? ' on' : ''), onclick: () => { qty = n; qbtns.forEach((b, i) => b.classList.toggle('on', [1, 2, 3, 5][i] === n)); openBtn.textContent = label(); } }, n + 'x'));
  const label = () => `Abrir ${qty > 1 ? qty + ' caixas' : 'caixa'} • ${brl(c.price * qty)}`;
  const openBtn = h('button', { class: 'btn acc big', onclick: open }, label());
  function filler() { let r = Math.random() * c.items.reduce((s, i) => s + i.chance, 0); for (const i of c.items) { r -= i.chance; if (r <= 0) return i; } return c.items[0]; }
  function setStrip(cards) { strip.replaceChildren(...cards.map((i) => skin(i))); }
  setStrip(Array.from({ length: 12 }, filler));

  async function open() {
    if (busy) return; if (!user) return openAuth('login');
    busy = true; openBtn.disabled = true;
    try {
      const r = await api('POST', `/api/cases/${slug}/open`, { quantity: qty });
      const win = r.results[0].item; const W = 42;
      const cards = Array.from({ length: 52 }, (_, i) => (i === W && qty === 1 ? win : filler()));
      if (qty === 1) {
        setStrip(cards); strip.style.transition = 'none'; strip.style.transform = 'translateX(0)'; void strip.offsetWidth;
        const off = W * 132 + 62 - roul.clientWidth / 2 + (Math.random() * 80 - 40);
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        strip.style.transition = reduce ? 'none' : 'transform 5.6s cubic-bezier(.1,.75,.12,1)'; strip.style.transform = `translateX(${-off}px)`;
        await new Promise((ok) => setTimeout(ok, reduce ? 50 : 5800));
      }
      setBalance(r.balance); showResult(r);
    } catch (e) { toast(e.message); if (e.status === 402) depositModal(); }
    finally { busy = false; openBtn.disabled = false; }
  }
  function showResult(r) {
    const total = r.results.reduce((s, x) => s + x.item.price, 0);
    const ids = r.results.map((x) => x.inventoryId);
    modal(h('div', { class: 'win' }, h('h2', null, r.results.length > 1 ? 'Você ganhou!' : 'Você ganhou ' + r.results[0].item.name + '!'),
      h('div', { class: 'items' }, r.results.map((x) => skin(x.item))),
      h('p', { class: 'mut' }, `Total em skins: ${brl(total)} • Nonce ${r.results[0].nonce}–${r.results.at(-1).nonce}`),
      h('div', { class: 'actions', style: false }, h('button', { class: 'btn acc', onclick: async () => { try { const s = await api('POST', '/api/inventory/sell', { ids }); setBalance(s.balance); closeAll(); toast('Vendido por ' + brl(s.sold)); } catch (e) { toast(e.message); } } }, 'Vender tudo por ' + brl(total)),
        h('button', { class: 'btn', onclick: closeAll }, 'Guardar no inventário'))));
  }

  view.replaceChildren(h('a', { href: '#/', class: 'mut' }, '← Voltar'), h('h1', null, c.name), h('p', { class: 'mut' }, `Retorno teórico ao jogador (RTP): ${(c.rtp * 100).toFixed(1)}%`), roul,
    h('div', { class: 'actions qty' }, qbtns), h('div', { class: 'actions' }, openBtn),
    h('div', { class: 'panel' }, h('h3', null, 'Conteúdo da caixa'), h('div', { class: 'items' }, c.items.map((i) => skin(i, h('div', { class: 'chance' }, (i.chance * 100).toFixed(2) + '% • ' + RAR[i.rarity]))))));
}

async function pageInventory() {
  if (!user) { view.replaceChildren(h('h1', null, 'Inventário'), h('p', { class: 'mut' }, 'Entre para ver suas skins.'), h('button', { class: 'btn acc', onclick: () => openAuth('login') }, 'Entrar')); return; }
  const { items } = await api('GET', '/api/inventory');
  const owned = items.filter((i) => i.status === 'owned');
  const tradeIn = h('input', { placeholder: 'https://steamcommunity.com/tradeoffer/new/?partner=...&token=...', value: user.tradeUrl || '' });
  const sell = async (ids) => { try { const s = await api('POST', '/api/inventory/sell', { ids }); setBalance(s.balance); toast('Vendido por ' + brl(s.sold)); pageInventory(); } catch (e) { toast(e.message); } };
  const withdraw = async (id) => { try { await api('POST', `/api/inventory/${id}/withdraw`, {}); toast('Retirada solicitada! Você receberá a oferta de troca na Steam.'); pageInventory(); } catch (e) { toast(e.message); } };
  view.replaceChildren(h('h1', null, 'Inventário'),
    h('div', { class: 'panel' }, h('h3', null, 'Link de troca da Steam'), h('p', { class: 'mut' }, 'Necessário para retirar skins. Seu inventário da Steam precisa estar público.'),
      h('div', { class: 'actions' }, tradeIn, h('button', { class: 'btn', onclick: async () => { try { await api('POST', '/api/profile/trade-url', { tradeUrl: tradeIn.value }); user.tradeUrl = tradeIn.value; toast('Link salvo.'); } catch (e) { toast(e.message); } } }, 'Salvar'))),
    h('div', { class: 'actions' }, h('span', { class: 'mut' }, `${owned.length} skins disponíveis • ${brl(owned.reduce((s, i) => s + i.value, 0))}`),
      owned.length ? h('button', { class: 'btn', onclick: () => sell(owned.map((i) => i.id)) }, 'Vender tudo') : null),
    h('div', { class: 'items' }, items.length ? items.map((i) => h('div', { class: i.status === 'owned' ? '' : 'pending' }, skin(i,
      i.status === 'owned' ? h('div', { class: 'acts' }, h('button', { class: 'btn sm', onclick: () => sell([i.id]) }, 'Vender'), h('button', { class: 'btn sm', onclick: () => withdraw(i.id) }, 'Retirar'))
        : h('div', { class: 'chance' }, 'Retirada em andamento')))) : h('p', { class: 'mut' }, 'Nenhuma skin ainda. Abra uma caixa!')));
}

async function verifyTicket(serverSeed, clientSeed, nonce, total) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(serverSeed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${clientSeed}:${nonce}`)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  return Math.floor((parseInt(hex.slice(0, 13), 16) / 2 ** 52) * total);
}
async function sha256hex(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join(''); }

async function pageFair() {
  const intro = h('div', { class: 'panel' }, h('h3', null, 'Como garantimos que não trapaceamos'),
    h('p', { class: 'mut' }, 'Antes de abrir, você recebe o hash (SHA-256) da nossa server seed. O resultado é ticket = HMAC-SHA256(serverSeed, clientSeed:nonce), convertido em número de 0 a 9.999 e mapeado aos intervalos de cada skin. Ao trocar a seed, revelamos a antiga e você confere que o hash bate e que cada ticket foi calculado corretamente.'));
  if (!user) { view.replaceChildren(h('h1', null, 'Provably Fair'), intro, h('button', { class: 'btn acc', onclick: () => openAuth('login') }, 'Entrar para ver suas seeds')); return; }
  const f = await api('GET', '/api/fair');
  const cs = h('input', { value: f.clientSeed, maxlength: 64 });
  const out = h('p', { class: 'mut' });
  const vs = h('input', { placeholder: 'server seed revelada' }), vc = h('input', { placeholder: 'client seed' }), vn = h('input', { type: 'number', placeholder: 'nonce', min: 0 });
  view.replaceChildren(h('h1', null, 'Provably Fair'), intro,
    h('div', { class: 'panel' }, h('h3', null, 'Suas seeds atuais'),
      h('p', null, 'Hash da server seed: ', h('code', null, f.serverSeedHash)), h('p', null, 'Nonce (aberturas feitas): ', h('b', null, String(f.nonce))),
      h('div', { class: 'actions' }, cs, h('button', { class: 'btn acc', onclick: async () => { try { const r = await api('POST', '/api/fair/rotate', { clientSeed: cs.value }); toast('Seed trocada. Antiga revelada abaixo.'); pageFair(); } catch (e) { toast(e.message); } } }, 'Trocar seeds e revelar anterior'))),
    h('div', { class: 'panel' }, h('h3', null, 'Seeds reveladas'),
      f.history.length ? h('table', null, h('tr', null, h('th', null, 'Server seed'), h('th', null, 'Hash'), h('th', null, 'Aberturas')), f.history.map((x) => h('tr', null, h('td', null, h('code', null, x.server_seed), h('div', { class: 'mut' }, 'confere? ', h('span', { 'data-h': x.server_seed_hash }, '…'))), h('td', null, h('code', null, x.server_seed_hash.slice(0, 16) + '…')), h('td', null, String(x.last_nonce))))) : h('p', { class: 'mut' }, 'Nenhuma ainda.')),
    h('div', { class: 'panel' }, h('h3', null, 'Verificador de ticket'), h('p', { class: 'mut' }, 'Calcula o ticket no seu navegador, sem falar com nosso servidor.'),
      h('div', { class: 'actions' }, vs, vc, vn, h('button', { class: 'btn', onclick: async () => { out.textContent = 'Ticket: ' + await verifyTicket(vs.value, vc.value, Number(vn.value), 10000); } }, 'Calcular')), out));
  for (const row of view.querySelectorAll('tr')) { const code = row.querySelector('code'); const mark = row.querySelector('[data-h]'); if (code && mark) mark.textContent = (await sha256hex(code.textContent)) === mark.dataset.h ? '✅ sim' : '❌ não'; }
}


// ---------- painel admin ----------
const dt = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
let adminTab = 'resumo';
async function pageAdmin() {
  if (!user || user.role !== 'admin') { view.replaceChildren(h('h1', null, 'Acesso negado'), h('p', { class: 'mut' }, 'Esta área é só para administradores.')); return; }
  const tabs = [['resumo', 'Resumo'], ['retiradas', 'Retiradas'], ['depositos', 'Depósitos'], ['usuarios', 'Usuários'], ['auditoria', 'Auditoria']];
  const body = h('div');
  const bar = h('div', { class: 'tabs' }, tabs.map(([k, t]) => h('button', { type: 'button', class: k === adminTab ? 'on' : '', onclick: () => { adminTab = k; pageAdmin(); } }, t)));
  view.replaceChildren(h('h1', null, 'Painel de administração'), bar, body);
  const tbl = (head, rows) => h('table', null, h('thead', null, h('tr', null, head.map((x) => h('th', null, x)))), h('tbody', null, rows));
  const empty = (m) => h('p', { class: 'mut' }, m);
  const ask = (msg) => { const v = prompt(msg); return v === null ? null : v.trim(); };
  try {
    if (adminTab === 'resumo') {
      const s = await api('GET', '/api/admin/stats');
      const card = (t, v, sub) => h('div', { class: 'stat' }, h('div', { class: 'mut' }, t), h('b', null, v), sub ? h('small', { class: 'mut' }, sub) : null);
      body.append(h('div', { class: 'stats' },
        card('Resultado da casa (GGR)', brl(s.ggr), '24h: ' + brl(s.ggr24h)), card('Apostado em caixas', brl(s.wagered), '24h: ' + brl(s.wagered24h)),
        card('RTP realizado', s.realizedRtp == null ? '—' : (s.realizedRtp * 100).toFixed(1) + '%', 'meta teórica ~90–93%'), card('Depósitos pagos', brl(s.depositsPaid), '24h: ' + brl(s.deposits24h)),
        card('Passivo: saldos', brl(s.balanceLiability), 'dinheiro devido aos usuários'), card('Passivo: skins não vendidas', brl(s.skinLiability), 'valor de face no inventário'),
        card('Usuários', String(s.users), '+' + s.newUsers24h + ' em 24h'), card('Aberturas', String(s.openings)),
        card('Retiradas pendentes', String(s.pendingWithdrawals), s.pendingWithdrawals ? 'ver aba Retiradas' : null), card('Pix pendentes', String(s.pendingDeposits))));
    } else if (adminTab === 'retiradas') {
      const st = h('select', null, ['pending', 'sent', 'rejected'].map((v) => h('option', { value: v }, { pending: 'Pendentes', sent: 'Enviadas', rejected: 'Recusadas' }[v])));
      const list = h('div'); body.append(h('div', { class: 'actions' }, st), list);
      const load = async () => {
        const { withdrawals } = await api('GET', '/api/admin/withdrawals?status=' + st.value);
        const act = async (w, status) => {
          const note = status === 'rejected' ? ask('Motivo da recusa (será registrado):') : (ask('Observação (opcional, ex.: ID da troca):') ?? '');
          if (note === null || (status === 'rejected' && note.length < 3)) return;
          try { await api('POST', '/api/admin/withdrawals/' + w.id, { status, note }); toast('Atualizado.'); load(); } catch (e) { toast(e.message); }
        };
        list.replaceChildren(withdrawals.length ? tbl(['#', 'Data', 'Usuário', 'Skin', 'Valor', 'Link de troca', st.value === 'pending' ? 'Ações' : 'Nota'],
          withdrawals.map((w) => h('tr', null, h('td', null, String(w.id)), h('td', null, dt(w.created_at)), h('td', null, w.username), h('td', null, w.name), h('td', null, brl(w.value)),
            h('td', null, h('code', null, w.trade_url)),
            h('td', null, st.value === 'pending' ? h('div', { class: 'acts' }, h('button', { class: 'btn sm acc', onclick: () => act(w, 'sent') }, 'Marcar enviada'), h('button', { class: 'btn sm', onclick: () => act(w, 'rejected') }, 'Recusar')) : (w.note || '')))))
          : empty('Nada por aqui.'));
      };
      st.addEventListener('change', load); await load();
    } else if (adminTab === 'depositos') {
      const { deposits } = await api('GET', '/api/admin/deposits');
      body.append(deposits.length ? tbl(['#', 'Data', 'Usuário', 'Valor', 'Status', 'Provedor', 'Referência'], deposits.map((d) => h('tr', null, h('td', null, String(d.id)), h('td', null, dt(d.created_at)), h('td', null, d.username), h('td', null, brl(d.amount)), h('td', null, d.status), h('td', null, d.provider), h('td', null, h('code', null, d.provider_ref))))) : empty('Nenhum depósito.'));
    } else if (adminTab === 'usuarios') {
      const q = h('input', { placeholder: 'Buscar por usuário ou e-mail' }); const list = h('div'); body.append(h('div', { class: 'actions' }, q), list);
      const load = async () => {
        const { users } = await api('GET', '/api/admin/users?q=' + encodeURIComponent(q.value));
        const ban = async (u) => { const reason = u.banned ? '' : ask('Motivo do bloqueio:'); if (reason === null) return; try { await api('POST', `/api/admin/users/${u.id}/ban`, { banned: !u.banned, reason }); toast(u.banned ? 'Desbloqueado.' : 'Bloqueado.'); load(); } catch (e) { toast(e.message); } };
        const adj = async (u) => {
          const v = ask(`Ajuste de saldo de ${u.username} em R$ (use - para debitar):`); if (!v) return;
          const cents = Math.round(Number(v.replace(',', '.')) * 100); if (!Number.isInteger(cents) || !cents) return toast('Valor inválido.');
          const reason = ask('Motivo (obrigatório, fica na auditoria):'); if (!reason) return;
          try { await api('POST', `/api/admin/users/${u.id}/adjust`, { amount: cents, reason }); toast('Saldo ajustado.'); load(); } catch (e) { toast(e.message); }
        };
        list.replaceChildren(users.length ? tbl(['#', 'Usuário', 'E-mail', 'Saldo', 'Depositou', 'Apostou', 'Status', 'Ações'], users.map((u) => h('tr', null,
          h('td', null, String(u.id)), h('td', null, u.username + (u.role === 'admin' ? ' (admin)' : '')), h('td', null, u.email), h('td', null, brl(u.balance)), h('td', null, brl(u.deposited)), h('td', null, brl(u.wagered)), h('td', null, u.banned ? 'Bloqueado' : 'Ativo'),
          h('td', null, h('div', { class: 'acts' }, h('button', { class: 'btn sm', onclick: () => adj(u) }, 'Ajustar saldo'), u.role === 'admin' ? null : h('button', { class: 'btn sm', onclick: () => ban(u) }, u.banned ? 'Desbloquear' : 'Bloquear')))))) : empty('Nenhum usuário.'));
      };
      let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); }); await load();
    } else {
      const { log } = await api('GET', '/api/admin/log');
      body.append(log.length ? tbl(['Data', 'Admin', 'Ação', 'Alvo', 'Detalhe'], log.map((l) => h('tr', null, h('td', null, dt(l.created_at)), h('td', null, l.admin), h('td', null, l.action), h('td', null, l.target), h('td', null, l.detail || '')))) : empty('Nenhuma ação registrada ainda.'));
    }
  } catch (e) { body.append(empty(e.message)); }
}


// ---------- paginas legais e jogo responsavel ----------
function legalBody(doc) { return doc.sections.flatMap(([t, ps]) => [h('h2', null, t), ...ps.map((x) => h('p', null, x))]); }
function pageLegal(key) {
  const d = LEGAL[key];
  view.replaceChildren(h('div', { class: 'legal' }, h('h1', null, d.title), h('p', { class: 'mut' }, 'Versão ' + LEGAL.version),
    h('div', { class: 'warn' }, 'Texto-modelo: preencha os campos [ENTRE COLCHETES] e faça revisão jurídica antes de operar.'), legalBody(d)));
}
const toCents = (v) => Math.round(Number(String(v).replace(',', '.')) * 100);
const PER = { day: 'Diário (24 h)', week: 'Semanal (7 dias)', month: 'Mensal (30 dias)' };

async function pageRg() {
  const info = LEGAL.rg; const head = [h('h1', null, 'Jogo Responsável')];
  if (!user) { view.replaceChildren(h('div', { class: 'legal' }, ...head, ...legalBody(info), h('div', { class: 'panel' }, h('p', { class: 'mut' }, 'Entre para definir limites e autoexclusão.'), h('button', { class: 'btn acc', onclick: () => openAuth('login') }, 'Entrar')))); return; }
  const rg = await api('GET', '/api/rg');
  const limits = h('div', { class: 'panel' }, h('h3', null, 'Limites de depósito'),
    h('p', { class: 'mut' }, 'Reduzir um limite vale na hora. Aumentar ou remover só passa a valer após 24 horas.'));
  for (const p of ['day', 'week', 'month']) {
    const L = rg.limits[p]; const inp = h('input', { type: 'number', min: 10, step: 1, placeholder: 'R$' });
    const send = async (amount) => { try { const r = await api('POST', '/api/rg/limits', { period: p, amount }); toast(r.appliedNow ? 'Limite atualizado.' : 'Mudança agendada para daqui a 24 horas.'); pageRg(); } catch (e) { toast(e.message); } };
    limits.append(h('div', { class: 'lim' }, h('b', null, PER[p]),
      h('div', null, h('div', null, L.amount == null ? 'Sem limite' : 'Limite: ' + brl(L.amount), ' • usado: ' + brl(rg.used[p])),
        L.pending ? h('div', { class: 'mut' }, `Agendado: ${L.pending.amount == null ? 'remover limite' : brl(L.pending.amount)} em ${new Date(L.pending.at).toLocaleString('pt-BR')}`) : null,
        h('div', { class: 'actions' }, inp, h('button', { class: 'btn sm acc', onclick: () => { const c = toCents(inp.value); if (!c || c < 1000) return toast('Mínimo R$ 10,00.'); send(c); } }, 'Definir'),
          L.amount != null ? h('button', { class: 'btn sm', onclick: () => send(null) }, 'Remover') : null))));
  }
  const sel = h('select', null, [[1, '24 horas'], [7, '7 dias'], [30, '30 dias'], [90, '90 dias'], [180, '180 dias'], ['permanent', 'Permanente']].map(([v, t]) => h('option', { value: String(v) }, t)));
  const ok = h('input', { type: 'checkbox' });
  const ex = rg.exclusion;
  const excl = h('div', { class: 'panel' }, h('h3', null, 'Autoexclusão'),
    ex.active ? h('p', null, ex.forever ? 'Sua conta está em autoexclusão permanente.' : 'Sua conta está em autoexclusão até ' + new Date(ex.until).toLocaleString('pt-BR') + '.')
      : [h('p', { class: 'mut' }, 'Bloqueia depósitos e aberturas de caixas pelo período escolhido. Você não poderá cancelar antes do fim. Skins no inventário continuam disponíveis.'),
        h('div', { class: 'actions' }, sel), h('label', { class: 'chk' }, ok, 'Entendo que não poderei desfazer esta ação.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: async () => {
          if (!ok.checked) return toast('Marque a confirmação.');
          if (!confirm('Confirmar autoexclusão? Esta ação não pode ser desfeita antes do prazo.')) return;
          try { const v = sel.value === 'permanent' ? 'permanent' : Number(sel.value); const r = await api('POST', '/api/rg/exclude', { days: v, confirm: true }); user = r.user; drawAuth(); toast('Autoexclusão ativada.'); pageRg(); } catch (e) { toast(e.message); } } }, 'Ativar autoexclusão'))]);
  view.replaceChildren(h('div', { class: 'legal' }, ...head, limits, excl, ...legalBody(info)));
}

// Lembrete de tempo de sessao: a cada hora conectado.
let reminderTimer = null;
function startReminder() {
  if (reminderTimer || !user) return;
  if (!sessionStorage.getItem('t0')) sessionStorage.setItem('t0', String(Date.now()));
  let shown = Number(sessionStorage.getItem('hours') || 0);
  reminderTimer = setInterval(() => {
    if (!user) return;
    const hrs = Math.floor((Date.now() - Number(sessionStorage.getItem('t0'))) / 36e5);
    if (hrs > shown) { shown = hrs; sessionStorage.setItem('hours', String(hrs));
      modal(h('div', { class: 'win' }, h('h2', null, `Você está conectado há ${hrs} hora${hrs > 1 ? 's' : ''}`), h('p', { class: 'mut' }, 'Que tal uma pausa? Lembre-se: jogue só o que pode perder.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn acc', onclick: closeAll }, 'Continuar'), h('a', { class: 'btn', href: '#/rg', onclick: closeAll }, 'Definir limites')))); }
  }, 60000);
}

// ---------- ticker ----------
let lastFeed = '';
async function tick() {
  try {
    const { feed } = await api('GET', '/api/feed'); const sig = feed.map((f) => f.id).join();
    if (sig === lastFeed) return; lastFeed = sig;
    $('#ticker').replaceChildren(...feed.map((f) => h('div', { class: 'tk r-' + f.rarity }, h('b', null, f.item), h('span', null, `${f.user} • ${brl(f.price)}`))));
  } catch {}
}

(async () => {
  try { user = (await api('GET', '/api/me')).user; } catch {}
  drawAuth(); route(); tick(); setInterval(tick, 6000);
})();
