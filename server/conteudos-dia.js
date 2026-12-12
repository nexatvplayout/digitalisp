// DIGITAL ISP · os CONTEÚDOS DO DIA (12/12): fontes prontas na aba Dados, ao lado das agências públicas, para a sala de
// espera não ficar só com propaganda. Texto próprio, em português, revisado; nada de terceiros (sem memes, famosos nem
// portais, que pedem licença e trazem risco de direito de imagem). Cada tema tem fotos próprias feitas no OpenArt
// (public/tvcorp/arte/conteudos/<tema>-<n>.jpg, sem texto), que vão junto como na notícia com foto.
// A cada dia entram POR_DIA textos novos de cada tema, na ordem de um rodízio que só se repete depois de passar todos.

export const POR_DIA = 8;
export const FOTOS_POR_TEMA = 6;

const CURIOSIDADES = [
  'O Brasil é o quinto maior país do mundo em área, com cerca de 8,5 milhões de km².',
  'O Rio Amazonas é o maior rio do mundo em volume de água.',
  'O beija-flor é a única ave capaz de voar para trás.',
  'O polvo tem três corações e sangue azul.',
  'Mel bem guardado praticamente não estraga: já se achou mel comestível em tumbas do Egito antigo.',
  'A Lua se afasta da Terra cerca de 3,8 centímetros por ano.',
  'Em Vênus, um dia dura mais que um ano: o planeta gira devagar em torno de si.',
  'O coração humano bate cerca de 100 mil vezes por dia.',
  'O Pantanal é a maior planície alagável do mundo.',
  'As Cataratas do Iguaçu têm cerca de 275 quedas d’água.',
  'A girafa tem sete vértebras no pescoço, o mesmo número que o ser humano.',
  'A luz do Sol leva cerca de 8 minutos para chegar à Terra.',
  'O Brasil é o maior produtor de café do mundo há mais de 150 anos.',
  'O cérebro humano consome cerca de 20% da energia do corpo.',
  'O flamingo é cor-de-rosa por causa do que come: algas e pequenos crustáceos.',
  'Ao contrário do que muitos dizem, a Grande Muralha da China não é vista a olho nu do espaço.',
  'O olho do avestruz é maior que o cérebro dele.',
  'A capivara é o maior roedor do mundo.',
  'O Monte Everest cresce alguns milímetros por ano.',
  'As formigas existem na Terra há mais de 100 milhões de anos.',
  'Brasília foi inaugurada em 21 de abril de 1960.',
  'O golfinho dorme com metade do cérebro de cada vez.',
  'A água cobre cerca de 71% da superfície da Terra.',
  'O som viaja cerca de quatro vezes mais rápido na água do que no ar.',
  'O gato dorme de 12 a 16 horas por dia.',
  'O ENIAC, um dos primeiros computadores eletrônicos, pesava cerca de 27 toneladas.',
  'O Oceano Pacífico é maior que todos os continentes juntos.',
  'Cada pessoa tem impressões digitais únicas, até os gêmeos idênticos.',
  'Os tubarões existem há mais tempo que as árvores.',
  'O Brasil tem 26 estados e o Distrito Federal.',
  'A ponte Rio-Niterói tem mais de 13 quilômetros de extensão.',
  'O bicho-preguiça desce da árvore mais ou menos uma vez por semana.',
  'O pulmão esquerdo é um pouco menor que o direito: ele divide espaço com o coração.',
  'No cavalo-marinho, é o macho que carrega os filhotes até o nascimento.',
  'A Terra leva 23 horas e 56 minutos para dar uma volta completa em torno de si.',
  'O Cristo Redentor foi inaugurado em 1931 e tem 30 metros de altura, sem contar o pedestal.',
  'As abelhas se comunicam com uma “dança” que mostra às outras onde estão as flores.',
  'O cacau, de onde vem o chocolate, é nativo da região amazônica.',
  'A Lua mostra sempre a mesma face para a Terra.',
  'O Brasil é um dos países com mais espécies de animais e plantas do planeta.',
  'Um raio pode ser cerca de cinco vezes mais quente que a superfície do Sol.',
  'O corpo humano adulto tem 206 ossos.',
  'A Floresta Amazônica se espalha por nove países e territórios da América do Sul.',
  'O nome “Brasil” vem do pau-brasil, árvore de madeira avermelhada.',
  'O canguru não consegue andar para trás.',
];

const SAUDE = [
  'Beba água ao longo do dia: a sede já é um sinal de que o corpo precisa de líquido.',
  'Passou uma hora sentado? Levante e caminhe um pouco: o corpo agradece.',
  'Lave as mãos com água e sabão por pelo menos 20 segundos.',
  'Dormir bem ajuda a memória, o humor e a imunidade. Adultos costumam precisar de 7 a 9 horas por noite.',
  'Ponha frutas, verduras e legumes em todas as refeições.',
  'Use protetor solar mesmo em dias nublados.',
  'Menos sal: tempere com ervas, alho, cebola e limão.',
  'Trinta minutos de atividade física por dia já fazem diferença para o coração.',
  'Vacinação em dia: confira a sua caderneta no posto de saúde.',
  'Descanse os olhos: a cada 20 minutos de tela, olhe para longe por 20 segundos.',
  'Coma devagar: a sensação de saciedade leva uns 20 minutos para chegar.',
  'Quando puder, prefira a escada ao elevador.',
  'Respire fundo: puxe o ar pelo nariz contando até quatro e solte devagar. Ajuda a acalmar.',
  'Alongue-se ao acordar e no meio do expediente.',
  'Troque o refrigerante por água, suco natural ou água com frutas.',
  'Escove os dentes depois das refeições e use fio dental todos os dias.',
  'Postura: costas apoiadas na cadeira e a tela na altura dos olhos.',
  'Faça consultas de rotina, mesmo sem sintomas: prevenir é melhor.',
  'Cuide da saúde mental: conversar com alguém de confiança faz bem.',
  'Deixe o celular de lado antes de dormir: a luz da tela atrapalha o sono.',
  'Frutas e castanhas são ótimos lanches entre as refeições.',
  'Ria mais: o riso ajuda a aliviar o estresse.',
  'Não se automedique: siga sempre a orientação de um profissional de saúde.',
  'Cinto de segurança em todos os bancos do carro, inclusive atrás.',
  'Lave bem frutas e verduras antes de comer.',
  'Um café da manhã equilibrado ajuda a começar o dia com energia.',
  'Ao tossir ou espirrar, cubra a boca com o braço.',
  'Meça a pressão arterial pelo menos uma vez por ano.',
  'Uma caminhada leve depois das refeições ajuda a digestão.',
  'Parar de fumar faz bem logo nas primeiras semanas, e o risco de doenças do coração cai com os anos.',
  'Menos açúcar: leia o rótulo dos alimentos antes de comprar.',
  'Doe sangue: uma única doação pode ajudar várias pessoas.',
  'Água parada é criadouro do mosquito da dengue: confira vasos, pneus e calhas.',
  'Pausas curtas no trabalho aumentam a concentração.',
  'Fone de ouvido em volume alto por muito tempo prejudica a audição.',
  'Prefira alimentos naturais aos ultraprocessados.',
  'Sapatos confortáveis ajudam a evitar dores nos pés e nas costas.',
  'Alguns minutos de sol pela manhã ajudam o corpo a produzir vitamina D.',
  'Tenha sempre uma garrafinha de água por perto: fica mais fácil lembrar de beber.',
  'Durma e acorde em horários parecidos, inclusive no fim de semana.',
];

// as charadas: a pergunta e a resposta no mesmo texto (a tela mostra uma por vez)
const CHARADAS = [
  ['Tem dentes, mas não morde.', 'o pente'],
  ['Quanto mais se tira, maior fica.', 'o buraco'],
  ['Cai em pé e corre deitado.', 'a chuva'],
  ['Tem coroa, mas não é rei; tem escamas, mas não é peixe.', 'o abacaxi'],
  ['Tem pescoço, mas não tem cabeça.', 'a garrafa'],
  ['Quanto mais seca, mais molhada fica.', 'a toalha'],
  ['Tem cabeça e tem dente, não é bicho e nem é gente.', 'o alho'],
  ['Passa na frente do sol e não faz sombra.', 'o vento'],
  ['Tem asa, mas não voa; tem bico, mas não bica.', 'o bule'],
  ['Tem chapéu, mas não tem cabeça; tem pé, mas não tem sapato.', 'o cogumelo'],
  ['É seu, mas os outros usam mais do que você.', 'o seu nome'],
  ['Nasce grande e morre pequeno.', 'o lápis'],
  ['Tem cidades sem casas, rios sem água e florestas sem árvores.', 'o mapa'],
  ['Fica cheio de dia e vazio de noite.', 'o sapato'],
  ['Sempre vem, mas nunca chega.', 'o amanhã'],
  ['Tem pernas, mas não anda.', 'a mesa'],
  ['Tem teclas, mas não abre portas.', 'o piano'],
  ['Tem um olho só e não enxerga.', 'a agulha'],
  ['Pode ser quebrado sem ser tocado.', 'uma promessa'],
  ['Está no meio do ovo.', 'a letra V'],
  ['Sobe e desce, mas não sai do lugar.', 'a escada'],
  ['Está no começo da rua, no fim do mar e no meio da cara.', 'a letra R'],
  ['Tem mãos, mas não bate palmas.', 'o relógio'],
  ['Dá um pulo e se veste de noiva.', 'a pipoca'],
  ['Verde por fora, vermelha por dentro e cheia de pintinhas pretas.', 'a melancia'],
  ['Vai e vem sem sair do lugar.', 'a porta'],
  ['Quanto mais cresce, menos se vê.', 'a escuridão'],
  ['Corre a casa inteira e depois fica num canto.', 'a vassoura'],
  ['Sobe quando a chuva desce.', 'o guarda-chuva'],
  ['Tem cauda, mas não é bicho; não tem asas, mas voa.', 'a pipa'],
  ['Tem folhas, mas não é árvore; tem capa, mas não é super-herói.', 'o livro'],
  ['Quanto mais quente, mais fresquinho.', 'o pão'],
  ['Tem casa, mas não mora nela, e vive pendurado na camisa.', 'o botão'],
  ['Anda sem pernas e chora sem olhos.', 'a nuvem'],
  ['Tem barriga, mas não come; tem boca, mas não fala.', 'o pote'],
  ['Feito para andar, mas não sai do lugar.', 'a rua'],
  ['Enche-se de ar e voa, mas estoura se apertar.', 'o balão'],
  ['Tem pés, mas não anda; tem braços, mas não abraça.', 'a poltrona'],
].map(([p, r]) => `O que é, o que é? ${p} Resposta: ${r}.`);

/** Os temas: a chave da fonte (no catálogo das notícias), o nome que vai no alto da tela e os textos. */
export const TEMAS = Object.freeze({
  'conteudo-curiosidades': { tema: 'curiosidades', nome: 'Você sabia?', textos: CURIOSIDADES },
  'conteudo-saude': { tema: 'saude', nome: 'Dica de saúde', textos: SAUDE },
  'conteudo-charadas': { tema: 'charadas', nome: 'Charada do dia', textos: CHARADAS },
});

/** O número do dia (fuso de Brasília) desde 1970: muda à meia-noite. */
export const diaDe = (ms) => Math.floor((ms - 3 * 3600_000) / 86_400_000);

/**
 * Os textos do dia de um tema: POR_DIA seguidos, a partir de (dia × POR_DIA) no rodízio; cada um com a foto do tema.
 * -> [{ title, at: null, link: null, image: 'local:<tema>-<n>.jpg' }] (a foto local entra pelo server/noticias-img.js).
 */
export function conteudosDoDia(chave, ms = Date.now()) {
  const t = TEMAS[chave];
  if (!t) return [];
  const d = diaDe(ms);
  const n = t.textos.length;
  const ini = ((d * POR_DIA) % n + n) % n;
  return Array.from({ length: Math.min(POR_DIA, n) }, (_, k) => ({
    title: t.textos[(ini + k) % n], at: null, link: null,
    image: `local:${t.tema}-${(((d + k) % FOTOS_POR_TEMA) + FOTOS_POR_TEMA) % FOTOS_POR_TEMA + 1}.jpg`,
  }));
}
