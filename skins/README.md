# SkinBox — plataforma de abertura de caixas (base funcional)

## O que já está pronto e testado
- **Contas**: cadastro/login em overlay, senha com scrypt, sessão em cookie HttpOnly, rate limit, bloqueio de menores de 18, aceite de termos.
- **Banco de dados** (SQLite): usuários, sessões, carteira com **ledger** (toda movimentação de saldo é registrada), caixas, itens, inventário, aberturas, depósitos, retiradas.
- **Caixas**: chances visíveis, RTP calculado (~90–93%, a margem da casa), abertura 1x–5x com roleta animada, vender skin por saldo.
- **Provably fair**: hash da seed publicado antes, seed revelada ao trocar, verificador que roda no navegador.
- **Carteira + Pix Mercado Pago**: cobrança Pix com QR Code e copia-e-cola, webhook com assinatura validada, confirmação consultando a API (não confia no corpo do aviso), confere o valor pago, crédito idempotente, reconciliação por polling.
- **Retirada de skins**: pedido entra numa fila; o admin marca como enviada ou recusa (com motivo, a skin volta ao inventário). Um bot de Steam pode consumir a mesma API.
- **Jogo responsável**: limites de depósito diário/semanal/mensal (reduzir vale na hora, aumentar só após 24 h, contam Pix pendentes), autoexclusão de 24 h a permanente aplicada no servidor (bloqueia depósitos e aberturas; skins continuam acessíveis), lembrete de tempo de sessão a cada hora. Termos, Privacidade (LGPD) e Jogo Responsável em `public/legal.js`; a versão dos Termos aceita fica gravada no cadastro.
- **Painel admin** (`#/admin`): resumo (GGR, RTP realizado, passivos de saldo e de skins), retiradas, depósitos, usuários (bloquear/desbloquear, ajuste de saldo com motivo) e **log de auditoria** de toda ação.
- 24 testes automáticos (`npm test`): idade, gasto duplo em paralelo, fairness, webhook, etc.

## Rodar
```
cd skins
PAYMENT_PROVIDER=mock ADMIN_EMAIL=voce@email.com npm start   # http://localhost:3000
npm test
```
`mock` credita depósitos na hora, **só para teste** (o servidor se recusa a iniciar com `mock` em produção).

## Criar o administrador
Cadastre-se normalmente pelo site com o e-mail definido em `ADMIN_EMAIL` ou, para uma conta que já existe:
```
node server/make-admin.js email@exemplo.com
```
O link **Admin** só aparece para admins e todas as rotas `/api/admin/*` respondem 403 para os demais. Ainda faltam para produção: 2FA do admin e restrição por IP/VPN.

## Ativar o Pix do Mercado Pago
1. Crie uma aplicação em mercadopago.com.br/developers e copie o **Access Token**.
2. Em *Webhooks* da aplicação, cadastre `https://SEU-DOMINIO/api/webhooks/payment` com o evento **Pagamentos** e copie a **chave secreta** da assinatura.
3. Suba o servidor com HTTPS público (o Mercado Pago não notifica localhost; para testar local use um túnel):
```
PAYMENT_PROVIDER=mercadopago MP_ACCESS_TOKEN=... MP_WEBHOOK_SECRET=... PUBLIC_URL=https://SEU-DOMINIO NODE_ENV=production npm start
```
Nunca coloque essas chaves no código nem no chat. **Verificado só com simulador** (a API real não é acessível daqui): teste primeiro com um depósito de R$ 10 e confira nos logs. Pontos para validar na conta real: aprovação do ramo de atividade, formato de `x-signature` no seu painel e estorno/chargeback (hoje só é registrado no log, sem débito automático).

## O que NÃO está pronto (e eu não consigo entregar sozinho)
Dinheiro real + retirada de skins reais **não se resolve só com código**. Faltam, nesta ordem:

1. **Jurídico (bloqueante).** Caixas pagas com prêmio de valor econômico são apostas de quota fixa. No Brasil (Lei 14.790/2023 + portarias da SPA/Ministério da Fazenda) operar sem **autorização** é ilegal e pode dar crime/multa; a autorização exige empresa no Brasil, capital mínimo, auditoria de RNG, política de jogo responsável, PLD/AML e conta segregada. Contrate advogado de jogos/regulatório **antes** de aceitar um real. Outros países têm licenças próprias (Curaçao, Malta, etc.).
2. **Steam/Valve.** A Valve proíbe uso comercial de jogo de azar com seus itens e derruba contas de bot. Sem sistema de bots de troca (contas Steam com Mobile Authenticator, estoque real de skins, limite de 7 dias de trade hold) **não existe retirada**. Alternativas: parceiros de fulfillment/marketplace, ou pagar prêmios em saldo.
3. **Pagamentos.** O código do Pix está pronto, mas falta o contrato: o Mercado Pago pode recusar o segmento de apostas/caixas. Conta PJ, tratamento de estorno/MED e conciliação contábil.
4. **KYC/AML.** Verificação de identidade (CPF + documento + selfie) antes de saque; limites; detecção de multi-conta e lavagem.
5. **Infra de produção.** HTTPS + `NODE_ENV=production`, Postgres no lugar de SQLite (a lógica transacional está isolada em `tx()`), Redis p/ rate limit, backups, logs de auditoria, WAF/anti-DDoS, 2FA e painel admin completo.
6. **Textos legais.** Os Termos e a Privacidade são **modelos** com campos `[ENTRE COLCHETES]` (razão social, CNPJ, autorização, DPO, foro…). Preencha e faça revisão jurídica. Ainda faltam: perda máxima/limite de gasto, bloqueio de saque do saldo (hoje o saldo só pode ser usado em caixas, não há saque em dinheiro) e reabertura de conta autoexcluída pelo suporte, que hoje exige alterar o banco.
7. **Conteúdo.** Nomes/imagens de skins são marcas da Valve; use arte própria ou licenciada. Termos de Uso, Privacidade (LGPD), Jogo Responsável (limites, autoexclusão) — os links hoje são só texto.

## Estrutura
```
server/  server.js (rotas/auth/regras) · db.js (schema+seed) · fair.js · payments.js · catalog.js
public/  index.html · app.js · style.css
test/    smoke.test.js
```
