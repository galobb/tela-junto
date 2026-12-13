'use strict';
// MODELOS de texto. Preencha os campos [ENTRE COLCHETES] e submeta a revisao de advogado
// (jogos/regulatorio + LGPD) antes de operar. Nao constitui aconselhamento juridico.
const LEGAL = {
  version: '2026-12',
  terms: {
    title: 'Termos de Uso',
    sections: [
      ['1. Quem somos e aceitação', ['Estes Termos regem o uso do SkinBox, operado por [RAZÃO SOCIAL], CNPJ [CNPJ], com sede em [ENDEREÇO] ("Plataforma"). Ao criar uma conta você declara ter lido e aceito estes Termos, a Política de Privacidade e a página de Jogo Responsável.', 'Autorização para operar: [Nº DA AUTORIZAÇÃO / PORTARIA / LICENÇA]. A Plataforma não é afiliada, patrocinada ou endossada pela Valve Corporation; nomes de itens pertencem aos seus titulares.']],
      ['2. Elegibilidade', ['Apenas maiores de 18 anos, com capacidade civil, podem usar a Plataforma. É permitida uma conta por pessoa, e a Plataforma pode exigir documento oficial e selfie (verificação de identidade) antes de saques ou a qualquer momento.', 'O uso é proibido onde a atividade for ilegal para você. Você é responsável por conhecer a lei do seu local.']],
      ['3. Sua conta', ['Mantenha sua senha em sigilo. Atividades feitas com seu login são de sua responsabilidade. Avise-nos imediatamente se suspeitar de acesso indevido. Dados informados devem ser verdadeiros.']],
      ['4. Depósitos e saldo', ['Depósitos são feitos por Pix, de R$ 10,00 a R$ 5.000,00 por operação, sujeitos aos limites diários, semanais e mensais que você definir e aos nossos limites de segurança. Só aceitamos pagamentos de contas em seu próprio CPF.', 'O saldo é creditado após a confirmação do pagamento e não rende juros. O saldo é usado para abrir caixas. Condições de reembolso do saldo não utilizado: [DEFINIR].']],
      ['5. Caixas, probabilidades e resultado', ['Cada caixa mostra seu conteúdo e a chance de cada item, e o retorno teórico ao jogador (RTP). O resultado é definido por gerador aleatório verificável (provably fair): publicamos o hash da seed antes da abertura e revelamos a seed quando você a troca, permitindo conferir cada resultado.', 'Abrir caixas é um jogo de sorte: não há estratégia que garanta ganho, e você pode perder todo o valor gasto. Em média a Plataforma retém parte do valor apostado (margem da casa).']],
      ['6. Itens, venda e retirada', ['Itens ganhos ficam no seu inventário e podem ser vendidos por saldo (pelo valor de face do item no momento do ganho) ou retirados para sua conta Steam por oferta de troca.', 'Para retirar você deve informar um link de troca válido, ter inventário público e cumprir as regras da Steam (inclusive bloqueios de troca). A retirada pode ser recusada por suspeita de fraude, falha de verificação ou erro operacional, caso em que o item volta ao inventário. Prazo e taxas de retirada: [DEFINIR].', 'Itens e a Steam são de terceiros: não garantimos disponibilidade da Steam nem valor de mercado dos itens.']],
      ['7. Condutas proibidas', ['É proibido: múltiplas contas; usar bots, scripts ou explorar falhas; fraude em pagamentos ou uso de dinheiro de origem ilícita; lavagem de dinheiro; manipular resultados; revender acesso à conta; assediar outros usuários ou nossa equipe.', 'Em caso de violação podemos suspender ou encerrar a conta, reter valores sob investigação pelo prazo legal e comunicar autoridades (inclusive o COAF), nos termos da lei.']],
      ['8. Jogo responsável', ['Você pode, a qualquer momento, definir limites de depósito (reduções valem na hora; aumentos só após 24 horas) e ativar autoexclusão temporária ou permanente. Durante a autoexclusão, depósitos e aberturas ficam bloqueados e não há cancelamento antecipado pelo próprio usuário. Veja a página Jogo Responsável.']],
      ['9. Disponibilidade e responsabilidade', ['Buscamos manter a Plataforma disponível, mas não garantimos operação ininterrupta. Na extensão permitida em lei, não respondemos por perdas decorrentes do jogo, falhas de terceiros (bancos, Pix, Steam, internet) ou uso indevido da sua conta por você. Nada aqui limita direitos que a lei do consumidor não permita limitar.']],
      ['10. Alterações', ['Podemos atualizar estes Termos. Mudanças relevantes serão avisadas com antecedência e, quando exigido, pediremos novo aceite. Versão atual: 2026-12.']],
      ['11. Lei, foro e contato', ['Lei brasileira. Foro: [COMARCA], salvo foro do consumidor quando aplicável. Suporte e reclamações: [E-MAIL DE SUPORTE]. Ouvidoria: [CANAL DA OUVIDORIA].']],
    ],
  },
  privacy: {
    title: 'Política de Privacidade',
    sections: [
      ['1. Controlador', ['[RAZÃO SOCIAL], CNPJ [CNPJ]. Encarregado de dados (DPO): [NOME] — [E-MAIL]. Esta política segue a Lei Geral de Proteção de Dados (Lei 13.709/2018).']],
      ['2. Dados que coletamos', ['Cadastro: e-mail, nome de usuário, senha (guardada apenas como hash), data de nascimento. Uso: aberturas de caixa, inventário, saldo, histórico financeiro, seeds, limites e autoexclusão, endereço IP e dados do dispositivo para segurança. Pagamentos: identificadores das cobranças Pix. Retiradas: link de troca da Steam. Verificação (quando exigida): CPF, documento e selfie [DEFINIR PROVEDOR].']],
      ['3. Para que usamos e base legal', ['Executar o contrato (conta, jogo, saldo, retirada); cumprir obrigações legais e regulatórias (idade, prevenção à lavagem de dinheiro, guarda de registros); legítimo interesse (segurança, prevenção à fraude e a múltiplas contas); proteção ao jogador (limites, autoexclusão). Não vendemos seus dados.']],
      ['4. Compartilhamento', ['Com processadores de pagamento (Pix) [PROVEDOR], serviços de verificação de identidade, hospedagem [PROVEDOR], a Steam/Valve (apenas o necessário à troca) e autoridades quando houver obrigação legal.']],
      ['5. Cookies', ['Usamos apenas um cookie essencial de sessão (login), HttpOnly, sem rastreamento publicitário. [REVISAR se adicionar analytics.]']],
      ['6. Por quanto tempo', ['Mantemos os dados enquanto a conta existir e pelos prazos legais depois (registros financeiros e de prevenção à lavagem normalmente por pelo menos 5 anos) [CONFIRMAR COM ASSESSORIA JURÍDICA].']],
      ['7. Seus direitos', ['Você pode pedir confirmação de tratamento, acesso, correção, anonimização, portabilidade, informação sobre compartilhamento, e a eliminação de dados tratados com consentimento, ressalvadas as guardas obrigatórias. Escreva para [E-MAIL DO DPO]. Você também pode reclamar à ANPD.']],
      ['8. Segurança', ['Senhas com hash forte (scrypt), conexão criptografada (HTTPS), controle de acesso e registro de ações administrativas. Nenhum sistema é 100% seguro; em caso de incidente relevante avisaremos você e a ANPD nos termos da lei.']],
    ],
  },
  rg: {
    title: 'Jogo Responsável',
    sections: [
      ['Jogar é entretenimento, não fonte de renda', ['Abrir caixas é jogo de sorte e, em média, você recebe menos do que gasta (veja o RTP em cada caixa). Nunca jogue com dinheiro de contas, aluguel, dívidas ou emprestado, e nunca tente "recuperar" perdas.']],
      ['Sinais de alerta', ['Jogar mais do que planejou; esconder o quanto joga; sentir ansiedade ou irritação ao parar; gastar o dinheiro de outras necessidades; jogar para fugir de problemas ou emoções ruins; pensar no jogo o tempo todo.']],
      ['Ajuda', ['Se o jogo está lhe fazendo mal, procure apoio: Jogadores Anônimos do Brasil (grupos gratuitos de apoio), o CAPS da sua cidade pelo SUS, ou o CVV (188, 24 horas, apoio emocional gratuito). Se estiver em crise, procure um serviço de emergência.', 'Ferramentas de proteção de acesso a plataformas de jogo (filtros e bloqueios no celular/computador) também podem ajudar.']],
      ['Menores de idade', ['A plataforma é proibida para menores de 18 anos. Pais e responsáveis: mantenha dispositivos e dados de pagamento fora do alcance de menores e use controles parentais. Se souber de menor usando a plataforma, avise [E-MAIL DE SUPORTE].']],
    ],
  },
};
