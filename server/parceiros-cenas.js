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
  // (06/12) a arte ocupando a tela toda, só com o texto rolante
  cheia: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 100, h: 88 }, FAIXA],
  // a hora, o clima e o QR Code numa coluna à esquerda e a arte à direita
  lateral: [{ id: 'clock', kind: 'clock', x: 0, y: 0, w: 24, h: 29 }, { id: 'weather', kind: 'weather', x: 0, y: 29, w: 24, h: 29 },
    { id: 'qr', kind: 'qr', x: 0, y: 58, w: 24, h: 30 }, { id: 'main', kind: 'playlist', x: 24, y: 0, w: 76, h: 88 }, FAIXA],
  // a hora e o clima numa barra em cima e a arte embaixo
  topo: [{ id: 'clock', kind: 'clock', x: 0, y: 0, w: 50, h: 18 }, { id: 'weather', kind: 'weather', x: 50, y: 0, w: 50, h: 18 },
    { id: 'main', kind: 'playlist', x: 0, y: 18, w: 100, h: 70 }, FAIXA],
  // duas artes lado a lado
  dupla: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 50, h: 88 }, { id: 'top', kind: 'playlist', x: 50, y: 0, w: 50, h: 88 }, FAIXA],
  // quatro quadros: três artes, a hora e o clima
  mosaico: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 50, h: 44 }, { id: 'top', kind: 'playlist', x: 50, y: 0, w: 50, h: 44 },
    { id: 'bottom', kind: 'playlist', x: 0, y: 44, w: 50, h: 44 }, { id: 'clock', kind: 'clock', x: 50, y: 44, w: 25, h: 44 },
    { id: 'weather', kind: 'weather', x: 75, y: 44, w: 25, h: 44 }, FAIXA],
  // o vídeo do YouTube grande (o link do controle, ou o canal da conta) e, ao lado, a hora, o clima e o QR Code
  youtube: [{ id: 'video', kind: 'video', x: 0, y: 0, w: 74, h: 88 }, { id: 'clock', kind: 'clock', x: 74, y: 0, w: 26, h: 29 },
    { id: 'weather', kind: 'weather', x: 74, y: 29, w: 26, h: 29 }, { id: 'qr', kind: 'qr', x: 74, y: 58, w: 26, h: 30 }, FAIXA],
  // a arte e, ao lado, as manchetes do dia e a hora
  // a arte (ou a lista) na parte grande e o vídeo pequeno numa coluna, com a hora e o clima embaixo dele
  videoLado: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 68, h: 88 }, { id: 'video', kind: 'video', x: 68, y: 0, w: 32, h: 40 },
    { id: 'clock', kind: 'clock', x: 68, y: 40, w: 32, h: 24 }, { id: 'weather', kind: 'weather', x: 68, y: 64, w: 32, h: 24 }, FAIXA],
  // a arte na tela inteira, sem faixa e sem nada por cima
  inteira: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 100, h: 100 }],
  // a arte na tela inteira e, por cima (semitransparentes), a hora e o clima no canto e a faixa embaixo
  // (com a faixa ligada a arte vai até 90%, para a faixa não cobrir o rodapé dela; desligada, 100%)
  sobreposta: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 100, h: 90 },
    { id: 'clock', kind: 'clock', x: 77, y: 4, w: 20, h: 15, overlay: true, opacity: 60 },
    { id: 'weather', kind: 'weather', x: 77, y: 20, w: 20, h: 15, overlay: true, opacity: 60 },
    // a faixa como zona comum, desenhada depois da arte (fica por cima); a de sobreposição (overlay) tem o recuo de 3% e some numa faixa fina
    { id: 'faixa', kind: 'ticker', x: 0, y: 90, w: 100, h: 10 }],
  noticias: [{ id: 'main', kind: 'playlist', x: 0, y: 0, w: 58, h: 88 }, { id: 'side', kind: 'playlist', x: 58, y: 0, w: 42, h: 64 },
    { id: 'clock', kind: 'clock', x: 58, y: 64, w: 42, h: 24 }, FAIXA],
};
/** O nome de cada desenho (o controle do celular mostra e deixa escolher um para todas as cenas). */
export const DESENHO_NOMES = {
  vitrine: 'Vitrine com hora, clima e QR', senha: 'Senha chamando', tv: 'TV ao vivo', ofertas: 'Três quadros de ofertas',
  cotacoes: 'Cotações', contagem: 'Contagem regressiva', cheia: 'Tela cheia', lateral: 'Coluna lateral', topo: 'Barra de cima',
  dupla: 'Duas artes', mosaico: 'Mosaico', youtube: 'Vídeo do YouTube', noticias: 'Notícias', inteira: 'Tela inteira (sem faixa)', videoLado: 'Vídeo pequeno ao lado', sobreposta: 'Tela cheia com hora e clima por cima',
};
export const DESENHOS_IDS = Object.keys(DESENHO_NOMES);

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
  { id: 9008, name: 'Pet shop', desenho: 'lateral', main: ['L034', '134', 'L035', '135', '136', '192'], qr: 'Agende o banho e tosa',
    faixa: ['Banho e tosa com hora marcada', 'Vacinação com veterinário aos sábados', 'Ração em promoção nesta semana', 'Busca e entrega do seu pet'] },
  { id: 9009, name: 'Salão de beleza', desenho: 'mosaico', main: ['L037', '129', 'L038', '130', 'L036', '131', '132', '133'], qr: 'Agende seu horário',
    faixa: ['Agende seu horário pelo WhatsApp', 'Pacote dia da noiva com desconto', 'Manicure e pedicure sem espera', 'Cartão fidelidade: o 10º corte é grátis'] },
  { id: 9010, name: 'Consultório odontológico', desenho: 'senha', senha: 'D', main: ['L004', '246', '247', '248', '249', '250', '189'],
    faixa: ['Aguarde, você será chamado pelo número da sua senha', 'Limpeza a cada 6 meses evita problemas', 'Parcelamos seu tratamento', 'Atendemos convênios odontológicos'] },
  { id: 9011, name: 'Laboratório', desenho: 'senha', senha: 'L', main: ['L005', '251', '252', '253', '254', '255', '189'],
    faixa: ['Retire sua senha e aguarde ser chamado', 'Resultados pela internet em até 24 horas', 'Coleta domiciliar com hora marcada', 'Jejum: confira na recepção o tempo do seu exame'] },
  { id: 9012, name: 'Hospital', desenho: 'senha', senha: 'P', main: ['L003', '276', '277', '279', '280', '190'],
    faixa: ['Pronto-atendimento 24 horas', 'Horário de visitas: das 14h às 16h e das 19h às 20h', 'Higienize as mãos ao entrar e ao sair', 'A classificação de risco define a ordem do atendimento'] },
  { id: 9013, name: 'Ótica', desenho: 'dupla', main: ['L039', '241', '242', '243', '244', '245'], qr: 'Marque seu exame',
    faixa: ['Exame de vista grátis na compra dos óculos', 'Óculos de sol com proteção UV', 'Lentes prontas em até 7 dias', 'Parcelamos em até 10 vezes sem juros'] },
  { id: 9014, name: 'Imobiliária', desenho: 'cotacoes', main: ['L047', '226', '227', '228', '229', '230'],
    side: [cotacoes('Indicadores', [{ label: 'Dólar', value: 5.43, change: 0.21 }, { label: 'Euro', value: 5.87, change: -0.12 }, { label: 'IGP-M (% ano)', value: 3.95, change: 0.08, prefix: '' }, { label: 'Selic (% ano)', value: 10.75, change: 0, prefix: '' }])],
    faixa: ['Avaliação gratuita do seu imóvel', 'Aluguel sem fiador com seguro-fiança', 'Financiamos sua casa própria', 'Lançamento com entrada facilitada'] },
  { id: 9015, name: 'Provedor de internet', desenho: 'vitrine', main: ['L061', '171', 'L062', '172', 'L063', '173', 'L064', '174'], qr: 'Assine agora',
    faixa: ['Internet 100% fibra óptica', 'Instalação grátis para novos clientes', 'Suporte técnico 24 horas pelo WhatsApp', 'Indique um amigo e ganhe desconto na mensalidade'] },
  { id: 9016, name: 'Escola', desenho: 'contagem', main: ['L049', '159', 'L050', '160', 'L051', '161', '162'],
    side: [contagem('Próximo intervalo', 'meia', 'Lanche no pátio')],
    faixa: ['Matrículas abertas para o próximo ano', 'Reunião de pais na sexta-feira, às 19h', 'Reforço escolar no contraturno', 'Feira de ciências no dia 20'] },
  { id: 9017, name: 'Igreja', desenho: 'sobreposta', main: ['L054', '163', 'L055', '164', 'L056', '165'], qr: 'Faça sua oferta',
    faixa: ['Culto da família aos domingos, às 18h', 'Estudo bíblico às quartas, às 19h30', 'Campanha do agasalho: traga sua doação', 'Seja bem-vindo à nossa casa'] },
  { id: 9018, name: 'Bar e choperia', desenho: 'tv', semVideo: 'ofertas', main: ['231', '232', '233', '234', '235'], top: ['110', '111'], bottom: ['115', '234'],
    faixa: ['Futebol ao vivo no telão', 'Chope em dobro no happy hour, das 17h às 20h', 'Música ao vivo sexta e sábado', 'Porção caprichada para dividir'] },
  { id: 9019, name: 'Hotel e pousada', desenho: 'topo', main: ['L048', '201', '202', '203', '204', '205'], qr: 'Wi-Fi dos hóspedes',
    faixa: ['Café da manhã das 6h30 às 10h', 'Check-out até o meio-dia', 'Piscina aquecida aberta das 8h às 22h', 'Peça o serviço de quarto pelo ramal 9'] },
  { id: 9020, name: 'Condomínio', desenho: 'topo', main: ['206', '207', '208', '209', '210'], qr: 'Reserve o salão de festas',
    faixa: ['Assembleia geral no dia 15, às 19h, no salão de festas', 'Horário de silêncio das 22h às 8h', 'Separe o lixo reciclável', 'Manutenção dos elevadores na terça-feira'] },
  { id: 9021, name: 'Oficina e autopeças', desenho: 'vitrine', main: ['L044', '271', 'L045', '272', '273', '274', '275'], qr: 'Agende sua revisão',
    faixa: ['Revisão completa com hora marcada', 'Peças originais com garantia', 'Troca de óleo em 30 minutos', 'Orçamento sem compromisso'] },
  { id: 9022, name: 'Loja agropecuária', desenho: 'cotacoes', main: ['221', '222', '223', '224', '225'],
    side: [cotacoes('Cotações do campo', [{ label: 'Soja (sc)', value: 128.4, change: 0.6 }, { label: 'Milho (sc)', value: 61.2, change: -0.4 }, { label: 'Boi gordo (@)', value: 312.5, change: 0.3 }, { label: 'Dólar', value: 5.43, change: 0.21 }])],
    faixa: ['Sementes certificadas para a próxima safra', 'Financiamento direto com a loja', 'Assistência técnica no campo', 'Entregamos na sua propriedade'] },
  // mais 50 tipos de negócio (06/12), com as artes limpas do segmento (101 a 300)
  { id: 9023, name: 'Pastelaria', desenho: 'ofertas', main: ['101', '102', '114', '106'], top: ['186', '193'], bottom: ['114', '184'],
    faixa: ['Pastel de feira na hora, com caldo de cana', 'Mais de 20 sabores, doces e salgados', 'Peça pelo delivery', 'Terça é dia de pastel em dobro'] },
  { id: 9024, name: 'Sorveteria e açaí', desenho: 'mosaico', main: ['104', '114', '184', '186'], qr: 'Monte seu açaí',
    faixa: ['Sorvete artesanal feito aqui', 'Açaí no copo com acompanhamentos à vontade', 'Picolé a partir de R$ 3', 'Aberto todos os dias até as 22h'] },
  { id: 9025, name: 'Pizzaria e massas', desenho: 'vitrine', main: ['108', '193', '111', '186', '185'], qr: 'Peça sua pizza',
    faixa: ['Rodízio de pizzas e massas de quinta a domingo', 'Pizza grande com refrigerante no combo', 'Delivery em até 40 minutos', 'Borda recheada sem custo nas terças'] },
  { id: 9026, name: 'Cafeteria', desenho: 'lateral', main: ['113', '105', '112', '114', '197'], qr: 'Wi-Fi para clientes',
    faixa: ['Café especial moído na hora', 'Cappuccino cremoso com canela', 'Tapiocas e bolos caseiros', 'Wi-Fi grátis: peça a senha no caixa'] },
  { id: 9027, name: 'Doceria e confeitaria', desenho: 'contagem', main: ['112', '104', '113', '141', '185'], side: [contagem('Bolos do dia', 'fim', 'Encomendas até as 22h')],
    faixa: ['Bolos e doces para festas', 'Encomende com 48 horas de antecedência', 'Brigadeiro gourmet em 12 sabores', 'Entregamos no local da festa'] },
  { id: 9028, name: 'Churrascaria e espetinho', desenho: 'tv', semVideo: 'vitrine', main: ['110', '107', '109', '231', '232'], qr: 'Reserve sua mesa',
    faixa: ['Espetinho na brasa a partir das 18h', 'Rodízio completo com buffet de saladas', 'Domingo tem frango assado', 'Reserve sua mesa para aniversários'] },
  { id: 9029, name: 'Bar de drinks', desenho: 'tv', semVideo: 'ofertas', main: ['234', '111', '115', '233', '231'],
    faixa: ['Drinks autorais com frutas da estação', 'Noite mexicana às quintas', 'Música ao vivo no fim de semana', 'Beba com moderação'] },
  { id: 9030, name: 'Adega e vinhos', desenho: 'dupla', main: ['115', '234', '184', '186', '188'], qr: 'Clube do vinho',
    faixa: ['Vinhos nacionais e importados', 'Degustação todo sábado, às 17h', 'Compre 6 garrafas e ganhe 10% de desconto', 'Kits para presente'] },
  { id: 9031, name: 'Clínica de fisioterapia', desenho: 'senha', senha: 'F', main: ['116', '124', '123', '194', '189', '190'],
    faixa: ['Aguarde, você será chamado pelo número da sua senha', 'Fisioterapia ortopédica e esportiva', 'RPG e pilates terapêutico', 'Atendemos os principais convênios'] },
  { id: 9032, name: 'Nutricionista', desenho: 'vitrine', main: ['117', '123', '194', '125'], qr: 'Agende sua consulta',
    faixa: ['Plano alimentar feito para você', 'Bioimpedância na primeira consulta', 'Retorno em 30 dias incluso', 'Atendimento on-line e presencial'] },
  { id: 9033, name: 'Psicologia', desenho: 'cheia', main: ['118', '122', '194', '123'], qr: 'Agende sua sessão',
    faixa: ['Terapia para adultos, casais e adolescentes', 'Cuidar da mente é cuidar da vida', 'Sessões presenciais e on-line', 'Setembro Amarelo: falar é a melhor solução'] },
  { id: 9034, name: 'Clínica pediátrica', desenho: 'senha', senha: 'K', main: ['119', '249', '123', '189', '190'],
    faixa: ['Aguarde, seu filho será chamado pela senha', 'Vacinação em dia protege a família', 'Puericultura com hora marcada', 'Brinquedoteca aberta na sala de espera'] },
  { id: 9035, name: 'Maternidade', desenho: 'senha', senha: 'M', main: ['278', '119', '277', '190', '121'],
    faixa: ['Parto humanizado com acompanhante', 'Horário de visitas: das 15h às 17h', 'Curso de gestantes às quartas-feiras', 'Higienize as mãos antes de tocar o bebê'] },
  { id: 9036, name: 'Hemocentro', desenho: 'senha', senha: 'H', main: ['121', '123', '189', '190'],
    faixa: ['Doe sangue: uma doação salva até 4 vidas', 'Traga um documento com foto', 'Alimente-se antes de doar', 'Pode doar quem tem entre 16 e 69 anos'] },
  { id: 9037, name: 'Estúdio de pilates', desenho: 'contagem', main: ['124', '125', '128', '117'], side: [contagem('Próxima turma', 'meia', 'Pilates solo na sala 1')],
    faixa: ['Aula experimental grátis', 'Turmas reduzidas, de até 4 alunos', 'Pilates para gestantes e idosos', 'Planos mensais e trimestrais'] },
  { id: 9038, name: 'Escola de natação', desenho: 'contagem', main: ['126', '288', '124', '287'], side: [contagem('Próxima aula', 'hora', 'Turma infantil na piscina 2')],
    faixa: ['Natação para bebês a partir de 6 meses', 'Hidroginástica para a melhor idade', 'Piscina aquecida e coberta', 'Colônia de férias com vagas abertas'] },
  { id: 9039, name: 'Academia de lutas', desenho: 'contagem', main: ['127', '125', '128', '124'], side: [contagem('Próximo treino', 'hora', 'Jiu-jítsu no tatame 1')],
    faixa: ['Jiu-jítsu, muay thai e boxe', 'Aula experimental gratuita', 'Turma kids aos sábados', 'Disciplina, respeito e saúde'] },
  { id: 9040, name: 'Esmalteria', desenho: 'vitrine', main: ['129', '131', '285', '194'], qr: 'Agende seu horário',
    faixa: ['Manicure e pedicure sem espera', 'Alongamento em gel e fibra', 'Design de sobrancelhas', 'Vale-presente para quem você ama'] },
  { id: 9041, name: 'Clínica de estética', desenho: 'vitrine', main: ['133', '284', '130', '281', '285'], qr: 'Avaliação gratuita',
    faixa: ['Depilação a laser com sessões em promoção', 'Limpeza de pele profunda', 'Maquiagem para festas e eventos', 'Avaliação gratuita com especialista'] },
  { id: 9042, name: 'Clínica veterinária', desenho: 'senha', senha: 'V', main: ['L035', '135', '136', '134', '169'],
    faixa: ['Aguarde, seu pet será chamado pela senha', 'Vacinas e vermífugos em dia', 'Atendimento de emergência 24 horas', 'Castração com agendamento'] },
  { id: 9043, name: 'Loja de celulares', desenho: 'ofertas', main: ['142', '143', '188', '185'], top: ['186', '184'], bottom: ['143', '187'],
    faixa: ['Smartphones em até 12 vezes sem juros', 'Troca de tela em 1 hora', 'Películas e capinhas com desconto', 'Seu usado vale como entrada'] },
  { id: 9044, name: 'Assistência de informática', desenho: 'vitrine', main: ['144', '143', '174', '199'], qr: 'Peça um orçamento',
    faixa: ['Formatação e limpeza de computadores', 'Conserto de notebooks de todas as marcas', 'Instalação de câmeras de segurança', 'Orçamento sem compromisso'] },
  { id: 9045, name: 'Floricultura', desenho: 'sobreposta', main: ['145', '176', '185', '285'], qr: 'Encomende flores',
    faixa: ['Buquês e arranjos para todas as ocasiões', 'Entregamos flores no mesmo dia', 'Coroas de flores 24 horas', 'Plantas e vasos para decorar sua casa'] },
  { id: 9046, name: 'Papelaria', desenho: 'ofertas', main: ['146', '149', '160', '184'], top: ['161', '186'], bottom: ['187', '146'],
    faixa: ['Lista de material escolar com desconto', 'Impressões e cópias coloridas', 'Encadernação na hora', 'Presentes e artigos para escritório'] },
  { id: 9047, name: 'Lavanderia', desenho: 'topo', main: ['147', '194', '193'], qr: 'Agende a coleta',
    faixa: ['Lavagem e passadoria em 24 horas', 'Buscamos e entregamos na sua casa', 'Lavagem de edredons e tapetes', 'Planos mensais para famílias'] },
  { id: 9048, name: 'Chaveiro', desenho: 'lateral', main: ['148', '195', '174'], qr: 'Chame o chaveiro',
    faixa: ['Chaveiro 24 horas', 'Cópias de chaves na hora', 'Abertura de portas e carros', 'Instalação de fechaduras digitais'] },
  { id: 9049, name: 'Gráfica rápida', desenho: 'dupla', main: ['149', '146', '216'], qr: 'Envie seu arquivo',
    faixa: ['Cartões de visita em 24 horas', 'Banners, adesivos e panfletos', 'Convites de casamento e aniversário', 'Envie seu arquivo pelo WhatsApp'] },
  { id: 9050, name: 'Joalheria', desenho: 'dupla', main: ['150', '285', '188'], qr: 'Veja a coleção',
    faixa: ['Alianças de ouro 18k', 'Conserto de relógios e joias', 'Gravação de alianças grátis', 'Parcelamos em até 10 vezes'] },
  { id: 9051, name: 'Loja de brinquedos', desenho: 'ofertas', main: ['151', '184', '187'], top: ['185', '186'], bottom: ['187', '151'],
    faixa: ['Brinquedos para todas as idades', 'Embalamos para presente sem custo', 'Lançamentos toda semana', 'Dia das Crianças com ofertas especiais'] },
  { id: 9052, name: 'Loja de móveis', desenho: 'ofertas', main: ['152', '185', '187'], top: ['188', '184'], bottom: ['185', '152'],
    faixa: ['Móveis planejados sob medida', 'Projeto 3D gratuito', 'Entrega e montagem grátis', 'Parcelamos em até 18 vezes'] },
  { id: 9053, name: 'Escritório de contabilidade', desenho: 'cotacoes', main: ['153', '263', '262'],
    side: [cotacoes('Indicadores', [{ label: 'Dólar', value: 5.43, change: 0.21 }, { label: 'Selic (% ano)', value: 10.75, change: 0, prefix: '' }, { label: 'IPCA (% ano)', value: 4.12, change: 0.05, prefix: '' }, { label: 'Ibovespa', value: 131540, change: 0.4, prefix: '' }])],
    faixa: ['Abertura de empresas em até 7 dias', 'Imposto de renda sem dor de cabeça', 'MEI: emitimos suas guias', 'Folha de pagamento e eSocial'] },
  { id: 9054, name: 'Escritório de advocacia', desenho: 'topo', main: ['154', '153', '262'], qr: 'Agende uma conversa',
    faixa: ['Direito trabalhista, civil e de família', 'Primeira consulta sem compromisso', 'Aposentadoria e INSS', 'Atendimento com hora marcada'] },
  { id: 9055, name: 'Corretora de seguros', desenho: 'cotacoes', main: ['155', '226', '195'],
    side: [cotacoes('Indicadores', [{ label: 'Dólar', value: 5.43, change: 0.21 }, { label: 'Euro', value: 5.87, change: -0.12 }, { label: 'IPCA (% ano)', value: 4.12, change: 0.05, prefix: '' }, { label: 'Selic (% ano)', value: 10.75, change: 0, prefix: '' }])],
    faixa: ['Seguro auto com o melhor preço', 'Seguro residencial a partir de R$ 30 por mês', 'Seguro de vida para toda a família', 'Cotação em 5 minutos'] },
  { id: 9056, name: 'Autoescola', desenho: 'contagem', main: ['156', '155', '159'], side: [contagem('Próxima aula teórica', 'hora', 'Sala 1: legislação de trânsito')],
    faixa: ['Tire sua CNH: categorias A e B', 'Aulas práticas com hora marcada', 'Simulados da prova teórica', 'Parcelamos o seu curso'] },
  { id: 9057, name: 'Loja de bicicletas', desenho: 'topo', main: ['157', '184', '273'], qr: 'Agende a revisão',
    faixa: ['Bicicletas urbanas, de trilha e infantis', 'Revisão completa com hora marcada', 'Acessórios e capacetes', 'Grupo de pedal aos domingos'] },
  { id: 9058, name: 'Distribuidora de gás e água', desenho: 'ofertas', main: ['158', '193', '216'], top: ['185', '186'], bottom: ['193', '158'],
    faixa: ['Gás de cozinha entregue em 30 minutos', 'Água mineral de 20 litros', 'Aceitamos Pix e cartão na entrega', 'Peça pelo WhatsApp'] },
  { id: 9059, name: 'Escola técnica', desenho: 'contagem', main: ['159', '259', '162', '170'], side: [contagem('Inscrições encerram em', 'fim', 'Cursos técnicos: últimas vagas')],
    faixa: ['Cursos técnicos com certificado', 'Aulas presenciais e on-line', 'Estágio garantido nas empresas parceiras', 'Inscrições abertas'] },
  { id: 9060, name: 'Prefeitura', desenho: 'senha', senha: 'A', main: ['167', '168', '169', '170', '210', '189'],
    faixa: ['Aguarde, você será chamado pelo número da sua senha', 'IPTU com desconto à vista até o dia 10', 'Matrículas na rede municipal abertas', 'Combata a dengue: elimine água parada'] },
  { id: 9061, name: 'Agência de empregos', desenho: 'senha', senha: 'E', main: ['170', '198', '159', '189'],
    faixa: ['Retire sua senha e aguarde ser chamado', 'Traga sua carteira de trabalho e documento', 'Novas vagas toda semana', 'Cadastre seu currículo gratuitamente'] },
  { id: 9062, name: 'Indústria', desenho: 'contagem', main: ['211', '212', '213', '214', '215'], side: [contagem('Troca de turno', 'hora', 'Registre o ponto na saída')],
    faixa: ['Use os equipamentos de proteção', 'Segurança em primeiro lugar', 'Meta de produção do mês: estamos quase lá', 'Manutenção preventiva evita paradas'] },
  { id: 9063, name: 'Transportadora', desenho: 'lateral', main: ['216', '217', '218', '219'], qr: 'Rastreie seu pedido',
    faixa: ['Entregas para todo o estado', 'Rastreie sua encomenda pelo site', 'Motorista: descanse a cada 4 horas', 'Coleta agendada na sua empresa'] },
  { id: 9064, name: 'Buffet e eventos', desenho: 'contagem', main: ['236', '237', '238', '239', '240'], side: [contagem('A festa começa em', 'fim', 'Salão principal')],
    faixa: ['Casamentos, 15 anos e formaturas', 'Cardápio personalizado para o seu evento', 'Decoração completa inclusa', 'Visite nosso espaço com hora marcada'] },
  { id: 9065, name: 'Escola de idiomas', desenho: 'contagem', main: ['256', '257', '258', '259', '260'], side: [contagem('Próxima aula', 'hora', 'Inglês intermediário na sala 3')],
    faixa: ['Inglês e espanhol para todas as idades', 'Aula experimental grátis', 'Turmas on-line e presenciais', 'Intercâmbio com bolsa de estudos'] },
  { id: 9066, name: 'Coworking', desenho: 'cotacoes', main: ['261', '262', '263', '264', '265'],
    side: [cotacoes('Mercado hoje', [{ label: 'Dólar', value: 5.43, change: 0.21 }, { label: 'Euro', value: 5.87, change: -0.12 }, { label: 'Bitcoin (mil)', value: 512.3, change: 1.2 }, { label: 'Ibovespa', value: 131540, change: 0.4, prefix: '' }])],
    faixa: ['Estações de trabalho por dia ou por mês', 'Salas de reunião com hora marcada', 'Café à vontade para os membros', 'Networking toda quinta-feira'] },
  { id: 9067, name: 'Estúdio de tatuagem', desenho: 'mosaico', main: ['266', '267', '268', '269', '270'], qr: 'Veja o portfólio',
    faixa: ['Tattoo exclusiva com o seu desenho', 'Piercing com material esterilizado', 'Flash day no último sábado do mês', 'Agende sua sessão pelo WhatsApp'] },
  { id: 9068, name: 'Loja de motos', desenho: 'ofertas', main: ['271', '272', '273', '274'], top: ['275', '185'], bottom: ['273', '188'],
    faixa: ['Revisão de motos com hora marcada', 'Pneus com montagem grátis', 'Capacetes e acessórios', 'Peças originais com garantia'] },
  { id: 9069, name: 'Spa e massagem', desenho: 'inteira', main: ['281', '282', '283', '284', '285'], qr: 'Reserve seu horário',
    faixa: ['Massagem relaxante de 60 minutos', 'Day spa para casais', 'Terapia com pedras quentes', 'Vale-presente para quem você ama'] },
  { id: 9070, name: 'Clube recreativo', desenho: 'contagem', main: ['286', '287', '288', '289', '290'], side: [contagem('Piscina fecha em', 'fim', 'Aproveite o dia')],
    faixa: ['Associe-se e traga a família', 'Escolinha de futebol para crianças', 'Quadras de beach tennis com reserva', 'Churrasqueiras disponíveis no fim de semana'] },
  { id: 9071, name: 'Agência de viagens', desenho: 'cotacoes', main: ['291', '292', '293', '294', '295'],
    side: [cotacoes('Câmbio turismo', [{ label: 'Dólar', value: 5.61, change: 0.18 }, { label: 'Euro', value: 6.08, change: -0.1 }, { label: 'Libra', value: 7.12, change: 0.05 }, { label: 'Peso argentino', value: 0.0058, change: -0.3 }])],
    faixa: ['Pacotes para o Nordeste em até 10 vezes', 'Passagens aéreas com as melhores tarifas', 'Cruzeiros com cabine dupla', 'Lua de mel inesquecível'] },
  { id: 9072, name: 'Material elétrico e energia solar', desenho: 'ofertas', main: ['298', '296', '297', '299', '300'], top: ['185', '298'], bottom: ['300', '188'],
    faixa: ['Energia solar: economize até 95% na conta de luz', 'Iluminação LED com desconto', 'Fios, cabos e disjuntores', 'Indicamos eletricistas parceiros'] },
  // (06/12) a sala de espera com as notícias do dia e a TV com o vídeo do YouTube
  { id: 9073, name: 'Sala de espera com notícias', desenho: 'noticias', main: ['189', '190', '194', '197', '192'],
    faixa: ['Seja bem-vindo: em instantes você será atendido', 'Wi-Fi grátis: peça a senha na recepção', 'Mantenha o celular no silencioso', 'Avalie o nosso atendimento'] },
  { id: 9074, name: 'TV com vídeo do YouTube', desenho: 'youtube', semVideo: 'vitrine', main: ['181', '188', '194', '193'], qr: 'Siga nosso canal',
    faixa: ['Assista aos nossos vídeos enquanto espera', 'Inscreva-se no nosso canal', 'Novidades toda semana', 'Peça pelo WhatsApp'] },
];

// o quadro lateral de cotações ou de contagem quando o desenho é escolhido no controle e o negócio não tem um próprio
const COTACOES_PADRAO = cotacoes('Indicadores', [{ label: 'Dólar', value: 5.43, change: 0.21 }, { label: 'Euro', value: 5.87, change: -0.12 }, { label: 'Selic (% ano)', value: 10.75, change: 0, prefix: '' }, { label: 'IPCA (% ano)', value: 4.12, change: 0.05, prefix: '' }]);
const CONTAGEM_PADRAO = contagem('Ofertas de hoje terminam em', 'fim', 'Aproveite');
// sem a internet das notícias: manchetes de exemplo, para o quadro não ficar vazio
const NOTICIAS_RESERVA = [{ title: 'Previsão indica fim de semana de sol na maior parte do país', source: 'DIGITAL ISP' },
  { title: 'Comércio local prepara ofertas para o fim de ano', source: 'DIGITAL ISP' }, { title: 'Campanha de vacinação segue nos postos de saúde', source: 'DIGITAL ISP' }];
/** Os itens de um quadro de artes: os da cena, se ela tem para esse quadro; senão, as artes dela começando em outro ponto. */
function listaDaZona(c, id, desenho) {
  if (id === 'side') {
    const proprio = (c.side || []).filter((x) => typeof x !== 'string' && x.kind === (desenho === 'cotacoes' ? 'quotes' : 'countdown'));
    return proprio.length ? proprio : [desenho === 'cotacoes' ? COTACOES_PADRAO : CONTAGEM_PADRAO];
  }
  if (c[id]) return c[id];
  const desloca = { main: 0, top: 1, bottom: 2 }[id] || 0;
  return [...c.main.slice(desloca), ...c.main.slice(0, desloca)];
}

/** O desenho do YouTube de uma cena: o vídeo (70%) e a coluna (30%) com os quadros do tipo de negócio; lados alternados. */
function colunaYoutube(c, idx) {
  const esq = idx % 2 === 1; // nas cenas ímpares o vídeo vai para a direita
  const cx = esq ? 0 : 70; const vx = esq ? 30 : 0;
  const col = (zs) => zs.map(([id, kind, y, h]) => ({ id, kind, x: cx, y, w: 30, h }));
  const tipo = c.desenho;
  let lado;
  if (tipo === 'senha') lado = col([['queue', 'queue', 0, 52], ['clock', 'clock', 52, 36]]);
  else if (tipo === 'cotacoes' || tipo === 'contagem') lado = col([['side', 'playlist', 0, 58], ['clock', 'clock', 58, 30]]);
  else if (tipo === 'noticias') lado = col([['side', 'playlist', 0, 62], ['clock', 'clock', 62, 26]]);
  else if (['vitrine', 'lateral', 'topo', 'youtube'].includes(tipo)) lado = col([['clock', 'clock', 0, 29], ['weather', 'weather', 29, 29], ['qr', 'qr', 58, 30]]);
  else lado = col([['main', 'playlist', 0, 50], ['clock', 'clock', 50, 19], ['weather', 'weather', 69, 19]]); // as artes do negócio
  return [{ id: 'video', kind: 'video', x: vx, y: 0, w: 70, h: 88 }, ...lado, FAIXA];
}

/**
 * As cenas prontas para a página (o mesmo formato dos layouts da demonstração: zones e itens por zona).
 * modelos: a lista de modelos-slides/modelos.json; canal: o vídeo ao vivo da conta (ou null); agora: o relógio do servidor.
 */
export function cenasDemo(modelos, { canal = null, agora = Date.now(), base = '', desenho = 'auto', faixa = true, noticias = [], faixaNoticias = false, porCena = {}, radio = null } = {}) {
  // radio: { kind: 'radio', name, url, volume } tocando nas cenas sem vídeo (escolhida no controle)
  // porCena: { id da cena: desenho } escolhido no controle para um negócio só (vale mais que o desenho de todas)
  // noticias: as manchetes de agora [{ title, source, at }] (o quadro de notícias e, com faixaNoticias, o texto rolante)
  const manchetes = (noticias || []).filter((n) => n && n.title).slice(0, 24);
  // o quadro de notícias: 3 manchetes por vez (cabem com letra grande), trocando a cada 15 s
  const todas = manchetes.length ? manchetes : NOTICIAS_RESERVA;
  const quadrosNoticias = [];
  // com foto: uma notícia por vez, a foto dela de fundo e a manchete embaixo, trocando a cada 10 s; sem foto nenhuma, 3 por quadro
  const comFoto = todas.filter((n) => /^https:\/\//.test(n.image || ''));
  if (comFoto.length) for (const n of comFoto.slice(0, 12)) quadrosNoticias.push({ kind: 'news', single: true, seconds: 10, title: 'Notícias', source: n.source, image: n.image, items: [{ title: n.title, source: n.source, at: n.at || null }] });
  else for (let i = 0; i < todas.length; i += 3) quadrosNoticias.push({ kind: 'news', seconds: 15, title: 'Notícias', source: todas[0].source || 'Agência Brasil', items: todas.slice(i, i + 3) });
  // desenho: 'auto' (cada negócio no dele, variando) ou um de DESENHOS para todas as cenas (escolhido no controle)
  const forcado = DESENHOS[desenho] ? desenho : null;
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
  CENAS.forEach((c, idx) => {
    const proprio = DESENHOS[porCena?.[c.id]] ? porCena[c.id] : null;
    const pedido = proprio || forcado || c.desenho;
    const desenho = ['tv', 'youtube', 'videoLado'].includes(pedido) && !canal ? (pedido === c.desenho ? c.semVideo || 'vitrine' : 'vitrine') : pedido;
    // faixa desligada no controle: sem o texto rolante, os quadros esticam até embaixo (88% da altura vira 100%)
    // (só nos desenhos com a faixa de baixo de 12%; os sem faixa ou com a faixa por cima não esticam)
    // o YouTube: o vídeo grande e a coluna do lado conforme o negócio (senha, cotações, contagem, notícias, as artes ou hora,
    // clima e QR), com o vídeo alternando de lado de uma cena para a outra
    const base = desenho === 'youtube' ? colunaYoutube(c, idx) : DESENHOS[desenho];
    const estica = !faixa && base.includes(FAIXA);
    const zones = base.filter((z) => faixa || z.kind !== 'ticker')
      .map((z) => (!faixa && desenho === 'sobreposta' && z.id === 'main' ? { ...z, h: 100 } : z))
      .map((z) => (estica ? { ...z, y: Math.round((z.y * 100 / 88) * 100) / 100, h: Math.round((z.h * 100 / 88) * 100) / 100 } : { ...z }));
    for (const z of zones) if (z.kind === 'qr') { z.qr = SITE; z.title = c.qr || 'Aponte a câmera'; }
    const itens = {};
    for (const z of zones.filter((x) => x.kind === 'playlist')) {
      // sem vídeo, a cena de TV passa as artes também nos quadros de cima e de baixo
      const doLado = desenho === 'youtube' ? c.desenho : desenho; // no YouTube, o quadro do lado é o do layout do próprio negócio
      const lista = (doLado === 'noticias' && z.id === 'side' ? quadrosNoticias : listaDaZona(c, z.id, doLado)).map(item).filter(Boolean);
      if (lista.length) itens[z.id] = lista;
    }
    const semVideo = !zones.some((z) => z.kind === 'video');
    out.push({ id: c.id, name: c.name, desenho, orientation: 'land', background: '#0b1220', zones, itens, audio: semVideo && radio ? radio : null, ...(['tv', 'youtube', 'videoLado'].includes(desenho) ? { canal } : {}),
      // na faixa de notícias, cada manchete leva a fonte e o ícone do site dela ({ text, fonte, icone })
      faixa: faixaNoticias && manchetes.length ? manchetes.map((n) => ({ text: n.title, fonte: n.source || null, icone: n.icone || null })) : c.faixa, simular: true, senha: c.senha || null });
  });
  return out;
}

export const CENAS_IDS = CENAS.map((c) => c.id);
