# SkinBox — plataforma de abertura de caixas (base funcional)

## O que já está pronto e testado
- **Contas**: cadastro/login em overlay, senha com scrypt, sessão em cookie HttpOnly, rate limit, bloqueio de menores de 18, aceite de termos.
- **Banco de dados** (SQLite): usuários, sessões, carteira com **ledger** (toda movimentação de saldo é registrada), caixas, itens, inventário, aberturas, depósitos, retiradas.
- **Caixas**: chances visíveis, RTP calculado (~90–93%, a margem da casa), abertura 1x–5x com roleta animada, vender skin por saldo.
- **Provably fair**: hash da seed publicado antes, seed revelada ao trocar, verificador que roda no navegador.
- **Carteira**: depósito via camada de provedor (`server/payments.js`), webhook assinado e idempotente.
- **Retirada de skins**: pedido entra numa fila (`/api/admin/withdrawals`) para um bot de Steam consumir.
- 7 testes automáticos (`npm test`): idade, gasto duplo em paralelo, fairness, webhook, etc.

## Rodar
```
cd skins
PAYMENT_PROVIDER=mock ADMIN_EMAIL=voce@email.com npm start   # http://localhost:3000
npm test
```
`mock` credita depósitos na hora, **só para teste** (o servidor se recusa a iniciar com `mock` em produção).

## O que NÃO está pronto (e eu não consigo entregar sozinho)
Dinheiro real + retirada de skins reais **não se resolve só com código**. Faltam, nesta ordem:

1. **Jurídico (bloqueante).** Caixas pagas com prêmio de valor econômico são apostas de quota fixa. No Brasil (Lei 14.790/2023 + portarias da SPA/Ministério da Fazenda) operar sem **autorização** é ilegal e pode dar crime/multa; a autorização exige empresa no Brasil, capital mínimo, auditoria de RNG, política de jogo responsável, PLD/AML e conta segregada. Contrate advogado de jogos/regulatório **antes** de aceitar um real. Outros países têm licenças próprias (Curaçao, Malta, etc.).
2. **Steam/Valve.** A Valve proíbe uso comercial de jogo de azar com seus itens e derruba contas de bot. Sem sistema de bots de troca (contas Steam com Mobile Authenticator, estoque real de skins, limite de 7 dias de trade hold) **não existe retirada**. Alternativas: parceiros de fulfillment/marketplace, ou pagar prêmios em saldo.
3. **Pagamentos.** Contrato com PSP que aceite o segmento (Pix). Implemente um provider real com a interface de `payments.js` (cobrança Pix + webhook). Conta bancária PJ, chargeback/MED, conciliação.
4. **KYC/AML.** Verificação de identidade (CPF + documento + selfie) antes de saque; limites; detecção de multi-conta e lavagem.
5. **Infra de produção.** HTTPS + `NODE_ENV=production`, Postgres no lugar de SQLite (a lógica transacional está isolada em `tx()`), Redis p/ rate limit, backups, logs de auditoria, WAF/anti-DDoS, 2FA e painel admin completo.
6. **Conteúdo.** Nomes/imagens de skins são marcas da Valve; use arte própria ou licenciada. Termos de Uso, Privacidade (LGPD), Jogo Responsável (limites, autoexclusão) — os links hoje são só texto.

## Estrutura
```
server/  server.js (rotas/auth/regras) · db.js (schema+seed) · fair.js · payments.js · catalog.js
public/  index.html · app.js · style.css
test/    smoke.test.js
```
