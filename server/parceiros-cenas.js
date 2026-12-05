// DIGITAL ISP · as CENAS da demonstração do parceiro comercial (/revenda/demo/<token>): uma tela pronta para cada tipo de
// negócio (padaria, clínica, farmácia, mercadinho…), com as artes dos modelos prontos (modelos-slides/) daquele segmento e
// os dados que mudam simulados como numa tela de verdade (as artes antigas entram com uma logomarca inventada por negócio): a senha sendo chamada, as cotações oscilando, a contagem
// regressiva, a hora e o clima (o de verdade, da conta da demonstração), o QR Code e o texto rolante próprio de cada lugar.
// Não grava nada: monta tudo na hora a partir da lista dos modelos. O vídeo ao vivo é o canal da conta da demonstração (sem
// canal, a cena usa o desenho sem vídeo). A página (public/demo/demo.js) liga a simulação com { simular: true }.
const SITE = 'https://www.digitalisp.com.br';
const art = (id) => ({ modelo: id });

// os desenhos (zonas em % da tela, 16:9 deitado); a faixa de baixo é sempre o texto rolante
const FAIXA = { id: 'faixa', kind: 'ticker', x: 0, y: 88, w: 100, h: 12 };
const DESENHOS = {
  // a arte grande e, ao lado, a hora, o clima e o QR Code
  vitrine: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 74, h: 88 }, { id: 'clock', kind: 'clock', x: 74, y: 0, w: 26, h: 29 },
    { id: 'weather', kind: 'weather', x: 74, y: 29, w: 26, h: 29 }, { id: 'qr', kind: 'qr', x: 74, y: 58, w: 26, h: 30 }, FAIXA],
  // a senha chamada à esquerda, a hora embaixo dela e as artes ao lado
  senha: [{ id: 'queue', kind: 'queue', x: 0, y: 0, w: 30, h: 52 }, { id: 'clock', kind: 'clock', x: 0, y: 52, w: 30, h: 36 },
    { id: 'main', kind: 'playlist', x: 30, y: 0, w: 70, h: 88 }, FAIXA],
  // a TV ao vivo para quem espera, a hora e as artes ao lado
  tv: [{ id: 'video', kind: 'video', x: 0, y: 0, w: 64, h: 88 }, { id: 'clock', kind: 'clock', x: 64, y: 0, w: 36, h: 28 },
    { id: 'main', kind: 'playlist', x: 64, y: 28, w: 36, h: 60 }, FAIXA],
  // três quadros de ofertas
  ofertas: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 60, h: 88 }, { id: 'top', kind: 'playlist', x: 60, y: 0, w: 40, h: 44 },
    { id: 'bottom', kind: 'playlist', x: 60, y: 44, w: 40, h: 44 }, FAIXA],
  // a arte grande, as cotações e a hora
  cotacoes: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 68, h: 88 }, { id: 'side', kind: 'playlist', x: 68, y: 0, w: 32, h: 60 },
    { id: 'clock', kind: 'clock', x: 68, y: 60, w: 32, h: 28 }, FAIXA],
  // a arte grande, a contagem regressiva e a hora
  contagem: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 68, h: 88 }, { id: 'side', kind: 'playlist', x: 68, y: 0, w: 32, h: 58 },
    { id: 'clock', kind: 'clock', x: 68, y: 58, w: 32, h: 30 }, FAIXA],
};

/** A próxima hora cheia (ou meia hora) a partir de agora, para a contagem regressiva sempre ter o que contar. */
const proxima = (agora, minutos) => { const d = new Date(agora); d.setSeconds(0, 0); const m = d.getMinutes(); d.setMinutes(m - (m % minutos) + minutos); return d.getTime(); };
const fimDoDia = (agora) => { const d = new Date(agora); d.setHours(22, 0, 0, 0); return d.getTime() > agora ? d.getTime() : d.getTime() + 86_400_000; };

const cotacoes = (titulo, itens) => ({ kind: 'quotes', seconds: 30, title: titulo, source: 'simulação', items: itens });
const contagem = (titulo, alvo, texto) => ({ kind: 'countdown', seconds: 30, title: titulo, target: alvo, text: texto });

// as cenas: o nome (aparece no controle do celular), o desenho, as artes (ids dos modelos) por zona, o texto rolante e o QR
const CENAS = [
  { id: 9001, name: 'Padaria', desenho: 'vitrine', main: ['L015', '106', 'L016', '113', 'L017', '112', '105', '101'], qr: 'Faça sua encomenda',
    faixa: ['Pão francês quentinho saindo a cada hora', 'Café da manhã completo até as 10h', 'Encomende o bolo do seu aniversário', 'Aceitamos Pix, cartão e vale-alimentação'] },
  { id: 9002, name: 'Clínica', desenho: 'senha', senha: 'C', main: ['L001', '116', 'L002', '119', '123', '118', '189', '190'],
    faixa: ['Aguarde, você será chamado pelo número da sua senha', 'Mantenha seu cadastro atualizado na recepção', 'Agende sua próxima consulta pelo WhatsApp', 'Atendimento preferencial para idosos, gestantes e pessoas com deficiência'] },
  { id: 9003, name: 'Farmácia', desenho: 'tv', semVideo: 'vitrine', main: ['L026', '120', 'L027', '122', 'L028', '121', '123', '188'], qr: 'Peça pelo WhatsApp',
    faixa: ['Medição de pressão gratuita no balcão', 'Genéricos com até 60% de desconto', 'Entrega grátis no bairro', 'Aberto todos os dias, inclusive domingos e feriados'] },
  { id: 9004, name: 'Mercadinho', desenho: 'ofertas', main: ['L031', '137', 'L029', '138', 'L030', '139', '140'], top: ['141', '184'],
    bottom: [contagem('Ofertas de hoje', null, 'Aproveite enquanto durar o estoque'), '187', '188'],
    faixa: ['Ofertas válidas enquanto durar o estoque', 'Hortifrúti fresquinho todos os dias', 'Entregamos suas compras em casa', 'Pague com Pix e ganhe desconto'] },
  { id: 9005, name: 'Restaurante', desenho: 'vitrine', main: ['L018', '103', 'L019', '107', 'L020', '108', '109', '110'], qr: 'Veja o cardápio',
    faixa: ['Prato do dia com suco e sobremesa', 'Self-service de segunda a sábado, das 11h às 15h', 'Sábado é dia de feijoada', 'Fazemos marmitas para empresas'] },
  { id: 9006, name: 'Lanchonete', desenho: 'ofertas', main: ['L009', '101', 'L010', '102', '106'], top: ['104', '114'], bottom: ['105', '186'],
    faixa: ['Combo do dia com refrigerante', 'Peça pelo delivery e receba em 30 minutos', 'Açaí no copo com 3 acompanhamentos', 'Aberto até a meia-noite'] },
  { id: 9007, name: 'Academia', desenho: 'contagem', main: ['L023', '124', 'L024', '125', 'L025', '126', '127', '128'],
    side: [contagem('Próxima aula', 'hora', 'Spinning na sala 2')],
    faixa: ['Matrículas abertas: primeira semana grátis', 'Hidrate-se durante o treino', 'Avaliação física toda segunda-feira', 'Devolva os pesos ao lugar depois de usar'] },
  { id: 9008, name: 'Pet shop', desenho: 'vitrine', main: ['L034', '134', 'L035', '135', '136', '192'], qr: 'Agende o banho e tosa',
    faixa: ['Banho e tosa com hora marcada', 'Vacinação com veterinário aos sábados', 'Ração em promoção nesta semana', 'Busca e entrega do seu pet'] },
  { id: 9009, name: 'Salão de beleza', desenho: 'vitrine', main: ['L037', '129', 'L038', '130', 'L036', '131', '132', '133'], qr: 'Agende seu horário',
    faixa: ['Agende seu horário pelo WhatsApp', 'Pacote dia da noiva com desconto', 'Manicure e pedicure sem espera', 'Cartão fidelidade: o 10º corte é grátis'] },
  { id: 9010, name: 'Consultório odontológico', desenho: 'senha', senha: 'D', main: ['L004', '246', '247', '248', '249', '250', '189'],
    faixa: ['Aguarde, você será chamado pelo número da sua senha', 'Limpeza a cada 6 meses evita problemas', 'Parcelamos seu tratamento', 'Atendemos convênios odontológicos'] },
  { id: 9011, name: 'Laboratório', desenho: 'senha', senha: 'L', main: ['L005', '251', '252', '253', '254', '255', '189'],
    faixa: ['Retire sua senha e aguarde ser chamado', 'Resultados pela internet em até 24 horas', 'Coleta domiciliar com hora marcada', 'Jejum: confira na recepção o tempo do seu exame'] },
  { id: 9012, name: 'Hospital', desenho: 'senha', senha: 'P', main: ['L003', '276', '277', '279', '280', '190'],
    faixa: ['Pronto-atendimento 24 horas', 'Horário de visitas: das 14h às 16h e das 19h às 20h', 'Higienize as mãos ao entrar e ao sair', 'A classificação de risco define a ordem do atendimento'] },
  { id: 9013, name: 'Ótica', desenho: 'vitrine', main: ['L039', '241', '242', '243', '244', '245'], qr: 'Marque seu exame',
    faixa: ['Exame de vista grátis na compra dos óculos', 'Óculos de sol com proteção UV', 'Lentes prontas em até 7 dias', 'Parcelamos em até 10 vezes sem juros'] },
  { id: 9014, name: 'Imobiliária', desenho: 'cotacoes', main: ['L047', '226', '227', '228', '229', '230'],
    side: [cotacoes('Indicadores', [{ label: 'Dólar', value: 5.43, change: 0.21 }, { label: 'Euro', value: 5.87, change: -0.12 }, { label: 'IGP-M (% ano)', value: 3.95, change: 0.08, prefix: '' }, { label: 'Selic (% ano)', value: 10.75, change: 0, prefix: '' }])],
    faixa: ['Avaliação gratuita do seu imóvel', 'Aluguel sem fiador com seguro-fiança', 'Financiamos sua casa própria', 'Lançamento com entrada facilitada'] },
  { id: 9015, name: 'Provedor de internet', desenho: 'vitrine', main: ['L061', '171', 'L062', '172', 'L063', '173', 'L064', '174'], qr: 'Assine agora',
    faixa: ['Internet 100% fibra óptica', 'Instalação grátis para novos clientes', 'Suporte técnico 24 horas pelo WhatsApp', 'Indique um amigo e ganhe desconto na mensalidade'] },
  { id: 9016, name: 'Escola', desenho: 'contagem', main: ['L049', '159', 'L050', '160', 'L051', '161', '162'],
    side: [contagem('Próximo intervalo', 'meia', 'Lanche no pátio')],
    faixa: ['Matrículas abertas para o próximo ano', 'Reunião de pais na sexta-feira, às 19h', 'Reforço escolar no contraturno', 'Feira de ciências no dia 20'] },
  { id: 9017, name: 'Igreja', desenho: 'vitrine', main: ['L054', '163', 'L055', '164', 'L056', '165'], qr: 'Faça sua oferta',
    faixa: ['Culto da família aos domingos, às 18h', 'Estudo bíblico às quartas, às 19h30', 'Campanha do agasalho: traga sua doação', 'Seja bem-vindo à nossa casa'] },
  { id: 9018, name: 'Bar e choperia', desenho: 'tv', semVideo: 'ofertas', main: ['231', '232', '233', '234', '235'], top: ['110', '111'], bottom: ['115', '234'],
    faixa: ['Futebol ao vivo no telão', 'Chope em dobro no happy hour, das 17h às 20h', 'Música ao vivo sexta e sábado', 'Porção caprichada para dividir'] },
  { id: 9019, name: 'Hotel e pousada', desenho: 'vitrine', main: ['L048', '201', '202', '203', '204', '205'], qr: 'Wi-Fi dos hóspedes',
    faixa: ['Café da manhã das 6h30 às 10h', 'Check-out até o meio-dia', 'Piscina aquecida aberta das 8h às 22h', 'Peça o serviço de quarto pelo ramal 9'] },
  { id: 9020, name: 'Condomínio', desenho: 'vitrine', main: ['206', '207', '208', '209', '210'], qr: 'Reserve o salão de festas',
    faixa: ['Assembleia geral no dia 15, às 19h, no salão de festas', 'Horário de silêncio das 22h às 8h', 'Separe o lixo reciclável', 'Manutenção dos elevadores na terça-feira'] },
  { id: 9021, name: 'Oficina e autopeças', desenho: 'vitrine', main: ['L044', '271', 'L045', '272', '273', '274', '275'], qr: 'Agende sua revisão',
    faixa: ['Revisão completa com hora marcada', 'Peças originais com garantia', 'Troca de óleo em 30 minutos', 'Orçamento sem compromisso'] },
  { id: 9022, name: 'Loja agropecuária', desenho: 'cotacoes', main: ['221', '222', '223', '224', '225'],
    side: [cotacoes('Cotações do campo', [{ label: 'Soja (sc)', value: 128.4, change: 0.6 }, { label: 'Milho (sc)', value: 61.2, change: -0.4 }, { label: 'Boi gordo (@)', value: 312.5, change: 0.3 }, { label: 'Dólar', value: 5.43, change: 0.21 }])],
    faixa: ['Sementes certificadas para a próxima safra', 'Financiamento direto com a loja', 'Assistência técnica no campo', 'Entregamos na sua propriedade'] },
];

/**
 * As cenas prontas para a página (o mesmo formato dos layouts da demonstração: zones e itens por zona).
 * modelos: a lista de modelos-slides/modelos.json; canal: o vídeo ao vivo da conta (ou null); agora: o relógio do servidor.
 */
export function cenasDemo(modelos, { canal = null, agora = Date.now(), base = '' } = {}) {
  const porId = new Map((modelos || []).map((m) => [String(m.id), m]));
  const item = (x) => {
    if (typeof x !== 'string') {
      if (x.kind !== 'countdown') return x;
      const alvo = x.target === 'hora' ? proxima(agora, 60) : x.target === 'meia' ? proxima(agora, 30) : fimDoDia(agora);
      return { ...x, target: alvo };
    }
    // 'L015': a arte antiga com a logomarca inventada do negócio e a faixa preenchida (modelos-slides/demo/montar.py)
    if (/^L\d{3}$/.test(x)) { const m0 = porId.get(x.slice(1)); return m0 ? { kind: 'image', seconds: 12, url: `${base}/modelos-slides/demo/${x.slice(1)}.jpg`, fit: 'contain', title: m0.titulo || m0.nome } : null; }
    const m = porId.get(x);
    // só as artes limpas: as primeiras (001 a 100) têm os quadros vazios da logomarca e da faixa
    return m && m.limpo ? { kind: 'image', seconds: 12, url: `${base}/modelos-slides/${m.arquivo}`, fit: 'contain', title: m.titulo || m.nome } : null;
  };
  const out = [];
  for (const c of CENAS) {
    const desenho = c.desenho === 'tv' && !canal ? c.semVideo : c.desenho;
    const zones = DESENHOS[desenho].map((z) => ({ ...z }));
    for (const z of zones) if (z.kind === 'qr') { z.qr = SITE; z.title = c.qr || 'Aponte a câmera'; }
    const itens = {};
    for (const z of zones.filter((x) => x.kind === 'playlist')) {
      // sem vídeo, a cena de TV passa as artes também nos quadros de cima e de baixo
      const lista = (c[z.id] || (z.id === 'main' ? [] : c.main.slice(z.id === 'top' ? 1 : 2))).map(item).filter(Boolean);
      if (lista.length) itens[z.id] = lista;
    }
    out.push({ id: c.id, name: c.name, orientation: 'land', background: '#0b1220', zones, itens, audio: null, ...(desenho === 'tv' ? { canal } : {}),
      faixa: c.faixa, simular: true, senha: c.senha || null });
  }
  return out;
}

export const CENAS_IDS = CENAS.map((c) => c.id);
