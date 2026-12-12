'use strict';
// Catalogo inicial. Precos em centavos de BRL. Imagens: placeholders gerados no front.
// ATENCAO: nomes de skins/marcas pertencem a Valve (veja README, secao juridica).
const RARITY = { consumer: '#9aa3b2', industrial: '#5e98d9', milspec: '#4b69ff', restricted: '#8847ff', classified: '#d32ce6', covert: '#eb4b4b', gold: '#ffd34d' };

const ITEMS = {
  storm:     ['MP9 | Storm', 'consumer', 150],
  sand:      ['P250 | Sand Dune', 'consumer', 250],
  darkwater: ['SSG 08 | Dark Water', 'industrial', 400],
  tatter:    ['MAC-10 | Tatter', 'industrial', 600],
  predator:  ['Nova | Predator', 'industrial', 700],
  elemental: ['Glock-18 | Water Elemental', 'milspec', 1000],
  cortex:    ['USP-S | Cortex', 'milspec', 1500],
  slate:     ['AK-47 | Slate', 'milspec', 1800],
  module:    ['P90 | Module', 'milspec', 2500],
  atheris:   ['AWP | Atheris', 'restricted', 3500],
  desert:    ['M4A4 | Desert-Strike', 'restricted', 4000],
  skulls:    ['MP7 | Skulls', 'restricted', 4500],
  codered:   ['Desert Eagle | Code Red', 'restricted', 7000],
  fiveseven: ['Five-SeveN | Hyper Beast', 'restricted', 8000],
  redline:   ['AK-47 | Redline', 'classified', 14000],
  hyper:     ['M4A1-S | Hyper Beast', 'classified', 15000],
  asiimov:   ['AWP | Asiimov', 'covert', 26000],
  vulcan:    ['AK-47 | Vulcan', 'covert', 30000],
  serpent:   ['AK-47 | Fire Serpent', 'covert', 60000],
  doppler:   ['★ Karambit | Doppler', 'gold', 150000],
  fade:      ['★ Butterfly Knife | Fade', 'gold', 250000],
};

// [slug, nome, preco, [[item, peso]...]]  -- soma dos pesos SEMPRE 10000
const CASES = [
  ['iniciante', 'Caixa Iniciante', 500,  [['storm', 3000], ['sand', 2750], ['darkwater', 2250], ['predator', 1550], ['cortex', 350], ['desert', 70], ['hyper', 22], ['vulcan', 8]]],
  ['classica',  'Caixa Cl\u00e1ssica', 2000, [['tatter', 3100], ['elemental', 2800], ['slate', 2250], ['atheris', 1500], ['codered', 250], ['hyper', 80], ['serpent', 15], ['doppler', 5]]],
  ['elite',     'Caixa Elite', 8000, [['module', 3100], ['skulls', 2800], ['fiveseven', 2250], ['redline', 1500], ['asiimov', 250], ['serpent', 80], ['doppler', 15], ['fade', 5]]],
];

module.exports = { RARITY, ITEMS, CASES };
