/*
 * O app de tela: abertura → cadastro → baixa o pacote → toca, com ou sem internet.
 *
 * Ciclo (a cada 30 s com rede; sem rede, tenta de novo com espera crescente):
 *   sinal de vida → `rev` diferente do que a tela tem? → busca a configuração → guarda como "a que está chegando"
 *   → baixa e confere o que falta → só então troca a programação → apaga o que saiu.
 * A grade é reavaliada a cada 15 s pelo relógio corrigido (hora do servidor guardada), então muda de bloco no
 * horário mesmo sem rede.
 */
(function (raiz) {
  'use strict';
  var N = raiz.TelasNucleo, A = raiz.TelasArmazem, P = raiz.TelasPlataforma, F = raiz.TelasFila, Lg = raiz.TelasLegenda;

  var params = {};
  location.search.replace(/^\?/, '').split('&').forEach(function (p) {
    if (!p) return;
    var kv = p.split('=');
    params[decodeURIComponent(kv[0])] = decodeURIComponent((kv[1] || '').replace(/\+/g, ' '));
  });

  var ligadoEm = Date.now();
  var servidor = params.servidor || A.ler('servidor', null) || raiz.TELAS_SERVIDOR || '';
  var teste = params.teste === '1' || /^http:\/\//i.test(servidor);
  // regra da casa: teste no navegador é sem som (para ouvir, ?som=1)
  var mudoForcado = params.mudo === '1' || (P.nome === 'browser' && params.som !== '1');
  if (params.servidor) A.gravar('servidor', params.servidor);

  var est = {
    token: A.ler('token', null),
    marca: A.ler('marca', null),
    difRelogio: A.ler('difRelogio', 0) || 0,
    log: A.ler('exibicao', null),
    online: navigator.onLine,
    erro: null,
    atual: null,   // programação na tela
    nova: null,    // programação chegando
    cfgAtual: A.ler('cfgAtual', null),
    cfgNova: A.ler('cfgNova', null),
    bloco: undefined,
    ligada: true,
    alerta: null,
    baixando: null,
    falhasSinal: 0,
    semEspaco: false,
    aparelho: null,
    hwid: null
  };

  var $ = function (id) { return document.getElementById(id); };
  var conteudo, telaObj;
  var ctxTela = {
    url: function (sha) { return A.url(sha); }, agora: function () { return agora(); },
    aoErro: function (m) { erro(m); },
    online: function () { return est.online; }, mudo: mudoForcado, volume: 100,
    // o painel de pedidos (queue-pedidos): o cartão "pronto" apareceu na tela → o bipe e "Pedido 36 pronto"
    aoPedidoPronto: function (p) { avisarChamada(N.falaPedido(p.code)); },
    aoExibir: function (ref, seg) {
      est.log = N.contarExibicao(est.log, ref, seg, N.horaLocal(agora(), est.atual ? est.atual.tz : 'America/Sao_Paulo').data);
      A.gravar('exibicao', est.log);
    }
  };

  /** Volume e mudo do servidor (stream.volume/muted); no navegador de teste, sempre mudo. */
  function somDa(prog) {
    ctxTela.mudo = mudoForcado || prog.stream.mudo;
    ctxTela.volume = prog.stream.volume;
  }

  function agora() { return Date.now() + est.difRelogio; }

  function hora(h) {
    var d = N.diferencaRelogio(h, Date.now());
    if (d !== null) { est.difRelogio = d; A.gravar('difRelogio', d); }
  }

  // ------------------------------------------------------------------ camadas (abertura, cadastro, sem internet)

  function camada(id) {
    ['abertura', 'cadastro', 'espera', 'semrede'].forEach(function (c) { $(c).hidden = c !== id; });
    if (id) aplicarMarca();
    if (id === 'cadastro') diag();
  }

  /** Guarda o último erro e atualiza a linha de diagnóstico do cadastro. */
  function erro(msg) {
    est.erro = msg ? String(msg).slice(0, 300) : null;
    diag();
  }

  /** Linha fixa embaixo da tela de cadastro: versão, servidor, plataforma, modo e o último erro. */
  function diag() {
    var el = $('cad-diag');
    if (el) el.textContent = N.linhaDiagnostico({ servidor: servidor, plataforma: P.nome, modo: est.modoCadastro, erro: est.erro });
  }

  function aplicarMarca() {
    var m = est.marca || {};
    document.body.style.background = m.fundo || '#000';
    // abertura e carregamento ficam com o fundo da marca do app (estilo.css); as outras camadas, com o da revenda
    Array.prototype.forEach.call(document.querySelectorAll('.camada:not(.camada-app)'), function (c) { c.style.background = m.fundo || '#000'; });
    if (m.cor) document.documentElement.style.setProperty('--cor', m.cor);
    var imgs = document.querySelectorAll('.logo-revenda');
    var pronto = function (u) {
      Array.prototype.forEach.call(imgs, function (i) { if (u) { i.src = u; i.hidden = false; } else i.hidden = true; });
    };
    if (m.logo) A.url(m.logo.sha256).then(function (u) { pronto(u || (est.online ? m.logo.url : null)); });
    else pronto(m.logoUrl && est.online ? m.logoUrl : null);
  }

  // ------------------------------------------------------------------ cadastro

  function aparelho() {
    if (est.aparelho) return Promise.resolve(est.aparelho);
    return Promise.all([P.modelo(), P.hwid()]).then(function (r) {
      est.hwid = r[1];
      est.aparelho = { model: r[0], android: P.sistema().slice(0, 40), appVersion: N.VERSAO, platform: P.nome };
      if (est.hwid) est.aparelho.hwid = est.hwid;
      return est.aparelho;
    });
  }

  function api() { return raiz.TelasRede.criar(servidor, est.token, teste); }

  function ativado(r) {
    est.token = r.token;
    A.gravar('token', r.token);
    A.gravar('tela', { id: r.deviceId, nome: r.name || '' });
    if (r.brand) { A.gravar('marcaAtivacao', r.brand); est.marca = N.lerMarca([r.brand], teste); A.gravar('marca', est.marca); }
    camada('espera');
    $('espera-texto').textContent = 'Preparando a tela…';
    ciclo();
  }

  function cadastrar() {
    if (!servidor) { camada('cadastro'); $('cad-codigo').textContent = '—'; $('cad-texto').textContent = 'Endereço do servidor não configurado.'; return; }
    camada('cadastro');
    $('cad-codigo').textContent = '····-····';
    $('cad-texto').textContent = 'Buscando um código…';
    aparelho().then(function (dev) {
      var a = api();
      // 1º: a TV já foi desta tela? (reinstalação)
      var rec = est.hwid ? a.recuperar(est.hwid, dev).then(function (r) { return r.status === 200 && r.json && r.json.token ? r.json : null; }, function () { return null; }) : Promise.resolve(null);
      return rec.then(function (r) {
        if (r) return ativado(r);
        return a.parear(dev).then(function (r2) {
          if (r2.status === 200 && r2.json && r2.json.code && r2.json.pairId) { est.modoCadastro = 'código'; return aguardarPar(a, r2.json); }
          if ([404, 405, 501].indexOf(r2.status) >= 0) { est.modoCadastro = 'chave (pair ' + r2.status + ')'; return chaveDigitada(a, dev); } // servidor sem o código na TV
          throw new Error((r2.json && r2.json.error) || 'Erro ' + r2.status);
        });
      });
    }).catch(function (e) {
      erro((e.semRede ? 'sem conexão: ' : '') + e.message);
      $('cad-texto').textContent = e.semRede ? 'Sem internet. Tentando de novo…' : 'Não foi possível cadastrar agora (' + e.message + '). Tentando de novo…';
      setTimeout(cadastrar, 15000);
    });
  }

  function aguardarPar(a, p) {
    $('cad-codigo').textContent = N.normalizarChave(p.code) || p.code;
    $('cad-texto').textContent = 'No painel, abra Telas › Cadastrar tela e digite este código.';
    $('cad-chave').hidden = true;
    diag();
    var vence = typeof p.expiresAt === 'number' ? p.expiresAt : Date.now() + 10 * 60000;
    var passo = Math.max(2, Math.min(30, p.pollSec || 5)) * 1000;
    function consultar() {
      if (Date.now() > vence) return cadastrar(); // código vencido: pede outro
      a.consultarPar(p.pairId).then(function (r) {
        if (r.status === 200 && r.json && r.json.token) return ativado(r.json);
        if (r.status === 404 || r.status === 410) return cadastrar();
        setTimeout(consultar, passo);
      }, function () { setTimeout(consultar, passo * 2); });
    }
    setTimeout(consultar, passo);
  }

  /** Servidor que ainda não tem o código na TV: a chave do painel, digitada (o teclado da TV abre no campo). */
  function chaveDigitada(a, dev) {
    $('cad-codigo').textContent = '';
    $('cad-texto').textContent = 'Digite a chave de ativação que aparece no painel (XXXX-XXXX).';
    diag();
    var campo = $('cad-chave');
    var chars = '', enviando = false, ultimaEnviada = null;
    campo.hidden = false;
    campo.value = '';
    campo.focus();

    // traço automático, maiúsculas, só o alfabeto da chave, até 8 (o teclado da TV pode mandar espaço, minúscula…)
    campo.oninput = function () {
      var r = N.editarChave(chars, campo.value);
      chars = r.chars;
      if (campo.value !== r.texto) {
        campo.value = r.texto;
        try { campo.setSelectionRange(r.texto.length, r.texto.length); } catch (e) { /* TV sem seleção */ }
      }
      $('cad-texto').textContent = r.confuso ? 'A chave não usa 0, 1, I nem O: confira o que está no painel.'
        : (chars.length === 8 ? 'Conferindo…' : 'Digite a chave de ativação que aparece no painel (XXXX-XXXX).');
      // com os 8 caracteres a chave vai sozinha: não depende do Enter/Concluído de cada teclado
      if (chars.length === 8 && chars !== ultimaEnviada) enviar();
    };
    campo.onkeydown = function (ev) {
      // Enter, o "Concluído" do teclado da Samsung (65376) e o OK do controle
      if (ev.keyCode === 13 || ev.keyCode === 65376) enviar(true);
    };
    campo.onchange = function () { if (chars.length === 8 && chars !== ultimaEnviada) enviar(); };

    function enviar(pedido) {
      if (enviando) return;
      var k = N.normalizarChave(chars);
      if (!k) {
        if (pedido) $('cad-texto').textContent = 'A chave tem 8 caracteres (faltam ' + (8 - chars.length) + ').';
        return;
      }
      enviando = true;
      ultimaEnviada = chars;
      $('cad-texto').textContent = 'Conferindo ' + k + '…';
      a.ativar(k, dev).then(function (r) {
        if (!r.json || !r.json.token) throw new Error('resposta 200 sem token: ' + (r.texto || '').slice(0, 120));
        campo.hidden = true;
        erro(null);
        ativado(r.json);
      }).catch(function (e) {
        enviando = false;
        erro('ativar ' + k + ': ' + (e.status ? 'HTTP ' + e.status + (e.codigo ? ' [' + e.codigo + ']' : '') + ' ' : (e.semRede ? 'sem conexão ' : '')) + e.message);
        $('cad-texto').textContent = e.status === 404 ? 'Chave ' + k + ' inexistente, usada ou vencida.'
          : e.status === 429 ? 'Muitas tentativas. Espere alguns minutos.' : (e.semRede ? 'Sem internet.' : e.message);
        campo.focus();
      });
    }
  }

  // ------------------------------------------------------------------ ciclo com o servidor

  var timerCiclo = null;

  function ciclo() {
    clearTimeout(timerCiclo);
    if (!est.token) return cadastrar();
    var a = api();
    Promise.all([A.espaco(), aparelho()]).then(function (r) {
      var lote = N.loteExibicao(est.log);
      var corpo = N.corpoSinal({
        rev: est.atual ? est.atual.rev : '',
        estado: estadoTela(), fonte: est.fonte || 'offline', ligadoSeg: (Date.now() - ligadoEm) / 1000,
        rede: P.rede(), erro: est.erro, plataforma: P.nome, modelo: r[1].model, hwid: est.hwid,
        pendente: est.baixando, armazenamento: r[0], lote: lote
      });
      return a.sinal(corpo).then(function (res) {
        online(true);
        // o servidor respondeu: o erro de rede/servidor de antes (502 de uma publicação, por exemplo) já passou
        if (est.erroDeRede) { est.erroDeRede = false; erro(null); }
        est.falhasSinal = 0;
        hora(res.horaServidor);
        if (lote) { est.log = N.baixarLote(est.log, lote); A.gravar('exibicao', est.log); }
        var j = res.json || {};
        alertas(j.alerts);
    codigos(j.codes); // só a tela interna recebe (a pública não tem a chave)
        comandos(a, j.commands);
        var revServidor = typeof j.rev === 'string' ? j.rev : null;
        var revTem = est.nova ? est.nova.rev : (est.atual ? est.atual.rev : '');
        if (revServidor === null || revServidor !== revTem || (!est.atual && !est.nova)) return buscarConfig(a);
        // programação chegando com arquivo que falhou: tenta de novo a cada ciclo (a fila não roda duas vezes)
        if (est.nova && !fila) reconciliar();
      });
    }).then(function () {
      timerCiclo = setTimeout(ciclo, 10000); // a cada 10 s: a mudança do painel chega em segundos (antes 30 s)
    }, function (e) {
      if (e && e.status === 401) { // tela revogada no painel: para o conteúdo e volta ao cadastro
        est.token = null; A.gravar('token', null);
        est.atual = est.nova = est.cfgAtual = est.cfgNova = null;
        A.gravar('cfgAtual', null); A.gravar('cfgNova', null);
        if (fila) fila.cancelar();
        telaObj.limpar(); est.bloco = undefined;
        return cadastrar();
      }
      if (e && e.semRede) online(false);
      else { erro(e && e.message); est.erroDeRede = true; }
      est.falhasSinal++;
      timerCiclo = setTimeout(ciclo, N.espera(est.falhasSinal - 1) * 1000);
    });
  }

  function online(sim) {
    if (est.online === sim) return;
    est.online = sim;
    document.body.classList.toggle('sem-rede', !sim);
    // com programação, nada é redesenhado: uma falha do sinal de vida não pode derrubar o ao vivo (o vigia do
    // player decide se ele travou de verdade e vai para os vídeos guardados)
    if (!est.atual) mostrarSemConteudo();
  }

  /**
   * A configuração lida, com o último clima bom: uma configuração que chega sem clima (o servidor que acabou de
   * reiniciar, a fonte fora do ar) não apaga a zona de clima; o último que veio vale por até 6 h.
   */
  function lerCfg(json, op) {
    var p = N.lerConfig(json, op);
    if (p.clima && N.climaParaItem(p.clima)) A.gravar('climaBom', { w: p.clima, arte: p.climaArte || null, em: Date.now() });
    else {
      var g = A.ler('climaBom', null);
      if (g && g.w && Date.now() - g.em < 6 * 3600000) { p.clima = g.w; p.climaArte = Array.isArray(g.arte) ? g.arte : []; }
    }
    return p;
  }

  function buscarConfig(a) {
    return a.config(est.nova ? est.nova.rev : (est.atual ? est.atual.rev : '')).then(function (r) {
      hora(r.horaServidor);
      if (r.naoMudou) return;
      est.cfgNova = r.json;
      A.gravar('cfgNova', r.json);
      est.nova = lerCfg(r.json, { teste: teste, marcaAtivacao: A.ler('marcaAtivacao', null) });
      return reconciliar();
    }, function (e) {
      if (e && e.status === 403 && e.codigo === 'unavailable') return; // plano sem o módulo: segue com o que tem
      throw e;
    });
  }

  // ------------------------------------------------------------------ pacote e troca

  var fila = null;

  // arquivos que falharam em duas rodadas inteiras de download (404, hash que não confere): não seguram mais a troca;
  // o item que precisa deles é pulado na tela (sem isso, um arquivo quebrado prendia a TV na programação antiga)
  var falhasArquivo = {}, desistidos = {};

  function reconciliar() {
    if (!est.nova) return Promise.resolve();
    return A.presentes().then(function (pres) {
      var p2 = {}, k;
      for (k in pres) p2[k] = pres[k];
      for (k in desistidos) p2[k] = true;
      var d = N.decidirTroca(est.atual, est.nova, p2);
      if (d.acao === 'manter') { est.nova = null; A.gravar('cfgNova', null); est.baixando = null; return; }
      if (d.acao === 'trocar') {
        // fotos que ainda faltam (opcionais) seguem baixando depois da troca; até chegarem, as iniciais
        return trocar().then(function () { if (d.opcionais.length) baixar(d.opcionais); });
      }
      return A.espaco().then(function (esp) {
        est.baixando = { rev: est.nova.rev, files: d.faltam.length, bytes: d.bytesFaltando };
        if (!N.cabe(d.bytesFaltando, esp && esp.free)) {
          est.semEspaco = true;
          est.erro = 'Sem espaço no aparelho para a programação nova (faltam ' + Math.ceil(d.bytesFaltando / 1048576) + ' MB).';
          return;
        }
        est.semEspaco = false;
        return baixar(d.faltam);
      });
    });
  }

  function baixar(lista) {
    if (fila) return Promise.resolve(); // já está baixando: o próximo ciclo confere de novo
    if (!est.atual) { camada('espera'); progresso({ total: lista.length, prontos: 0, bytesTotal: N.bytesDe(lista), bytesFeitos: 0 }); }
    fila = F.criarFila({
      baixar: A.baixar, aceitar: A.aceitar, descartar: A.descartar, concorrencia: 2, tentativas: 3,
      aoMudar: function (s) { if (!est.atual) progresso(s); }
    });
    fila.adicionar(lista);
    return fila.executar().then(function (r) {
      fila = null;
      if (r.semRede) online(false);
      if (r.falharam.length) est.erro = r.falharam.length + ' arquivo(s) não conferiram ou não baixaram: ' + r.falharam[0].motivo;
      r.falharam.forEach(function (f) {
        falhasArquivo[f.sha256] = (falhasArquivo[f.sha256] || 0) + 1;
        if (falhasArquivo[f.sha256] >= 2) desistidos[f.sha256] = true;
      });
      // sem rede, não desiste de nada: espera a rede voltar
      if (r.semRede) return;
      // tenta de novo no próximo ciclo (não em seguida, para não rodar sem parar)
      return r.falharam.length ? undefined : reconciliar();
    });
  }

  function progresso(s) {
    var pct = s.bytesTotal ? Math.floor(100 * s.bytesFeitos / s.bytesTotal) : 0;
    $('espera-texto').textContent = 'Preparando a tela… ' + pct + '%';
    $('espera-barra').style.width = pct + '%';
  }

  function trocar() {
    est.atual = est.nova;
    est.cfgAtual = est.cfgNova;
    A.gravar('cfgAtual', est.cfgAtual);
    est.nova = null; est.cfgNova = null; A.gravar('cfgNova', null);
    est.baixando = null;
    est.erro = null;
    est.marca = est.atual.marca;
    A.gravar('marca', est.marca);
    somDa(est.atual);
    desenhar(true);
    // limpa o que nenhuma programação cita mais
    return A.guardados().then(function (g) {
      var sai = N.paraApagar(g, [est.atual]);
      var manter = {};
      N.arquivosDoPacote(est.atual).forEach(function (f) { manter[f.sha256] = true; });
      return Promise.all(sai.map(A.apagar)).then(function () { return A.limparPartes(manter); });
    });
  }

  // ------------------------------------------------------------------ tela

  function estadoTela() {
    if (!est.atual) return est.online ? 'buffering' : 'idle';
    if (!est.ligada) return 'idle';
    return est.online ? 'playing' : 'offline-content';
  }

  function mostrarSemConteudo() {
    var c = N.camadaSemConteudo({ atual: est.atual, token: est.token, online: est.online, baixando: !!fila });
    if (!c) return;
    // o cadastro tem os próprios textos e o campo da chave: só garante que está visível, sem refazer nada
    if (c === 'cadastro') { if ($('cadastro').hidden) camada('cadastro'); return; }
    camada(c);
  }

  function desenhar(forcar) {
    if (!est.atual) return mostrarSemConteudo();
    camada(null);
    var l = N.horaLocal(agora(), est.atual.tz);
    var ligada = N.telaLigada(est.atual.horario, l);
    if (ligada !== est.ligada) { est.ligada = ligada; forcar = true; }
    $('desligada').hidden = ligada;
    if (!ligada) { telaObj.limpar(); est.bloco = undefined; return; }
    var b = N.escolherBloco(est.atual, agora());
    var id = b ? b.id : null;
    if (!forcar && id === est.bloco) return;
    est.bloco = id;
    est.fonte = est.atual.stream.hls && est.online ? 'hls' : 'offline';
    aplicarGiro(b);
    telaObj.mostrar(est.atual, b);
  }

  /**
   * Girar a tela (menu → Girar a tela; o mesmo do app Android): o palco (conteúdo, ao vivo, legenda e alerta) gira 0, 90,
   * 180 ou 270 graus; com 90/270 ele troca a largura pela altura para ocupar a tela inteira. Automático: o layout em pé
   * numa TV deitada gira 90.
   */
  function aplicarGiro(bloco) {
    var W = window.innerWidth || 1920, H = window.innerHeight || 1080;
    var ang = N.anguloGiro(A.ler('giro', N.GIRO_AUTO), 90, !!(bloco && bloco.layout && bloco.layout.retrato), H > W);
    est.giro = ang;
    var e = N.estiloGiro(ang, W, H), p = $('palco');
    if (!p) return;
    if (!ang) { p.style.left = p.style.top = p.style.width = p.style.height = ''; p.style.webkitTransform = p.style.transform = ''; }
    else { p.style.left = e.left; p.style.top = e.top; p.style.width = e.width; p.style.height = e.height; p.style.webkitTransform = e.transform; p.style.transform = e.transform; }
    p.classList.toggle('giro-lado', N.giroTroca(ang));
  }

  function alertas(lista) {
    var agoraMs = agora();
    var validos = (Array.isArray(lista) ? lista : []).filter(function (a) { return a && (a.title || a.text) && (!a.until || a.until > agoraMs); });
    validos.sort(function (x, y) { return N.nivelAlerta(y.level) - N.nivelAlerta(x.level) || (y.id || 0) - (x.id || 0); });
    var a = validos[0] || null;
    est.alerta = a;
    A.gravar('alerta', a);
    mostrarAlerta();
  }

  // ---- o som do alerta: um bipe de dois tons (Web Audio, sem arquivo), quando o alerta pede som (sound: true). Toca mesmo
  // com a tela no mudo: é emergência (o volume do aparelho vale). Extremo repete a cada 30 s enquanto estiver na tela; os
  // outros níveis, uma vez
  var somAlerta = { id: null, timer: null, ctx: null };
  function bipe() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      var c = somAlerta.ctx || (somAlerta.ctx = new AC());
      if (c.state === 'suspended' && c.resume) c.resume();
      var t0 = c.currentTime + 0.05;
      for (var i = 0; i < 8; i++) {
        var o = c.createOscillator(), g = c.createGain(), t = t0 + i * 0.42;
        o.type = 'square';
        o.frequency.value = i % 2 ? 740 : 988;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.3, t + 0.02);
        g.gain.setValueAtTime(0.3, t + 0.34);
        g.gain.linearRampToValueAtTime(0.0001, t + 0.38);
        o.connect(g); g.connect(c.destination);
        o.start(t); o.stop(t + 0.4);
      }
    } catch (e) { erro('som do alerta: ' + e.message); }
  }
  function somDoAlerta(a) {
    var id = a && a.sound ? String(a.id) + ':' + (a.title || '') : null;
    if (id === somAlerta.id) return;
    if (somAlerta.timer) { clearInterval(somAlerta.timer); somAlerta.timer = null; }
    somAlerta.id = id;
    if (!id) return;
    bipe();
    if (N.nivelAlerta(a.level) === 2) somAlerta.timer = setInterval(bipe, 30000);
  }

  // ---- o código de emergência (só a tela interna, §17): o mais novo em vigor, em tela cheia na cor dele, com o bipe
  // repetindo por até 90 s; sai quando some da lista ou passa do prazo. Chega no sinal de vida (a cada 10 s)
  var somCodigo = { id: null, timer: null, ate: 0 };
  function codigos(lista) {
    var t = agora();
    var v = (Array.isArray(lista) ? lista : []).filter(function (c) { return c && c.label && (!c.until || c.until > t); });
    v.sort(function (x, y) { return (y.firedAt || 0) - (x.firedAt || 0); });
    est.codigo = v[0] || null;
    mostrarCodigo();
  }
  function mostrarCodigo() {
    var c = est.codigo, box = $('codigo');
    if (c && c.until && c.until <= agora()) c = est.codigo = null;
    box.hidden = !c;
    calarPrograma(!!c || !!est.alerta);
    var id = c ? String(c.id) : null;
    if (id !== somCodigo.id) {
      if (somCodigo.timer) { clearInterval(somCodigo.timer); somCodigo.timer = null; }
      somCodigo.id = id;
      if (id) { bipe(); somCodigo.ate = Date.now() + 90000; somCodigo.timer = setInterval(function () { if (Date.now() > somCodigo.ate) { clearInterval(somCodigo.timer); somCodigo.timer = null; return; } bipe(); }, 4000); }
    }
    if (!c) return;
    box.style.background = /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#b3261e';
    box.style.color = /^#[0-9a-f]{6}$/i.test(c.textColor || '') ? c.textColor : '#ffffff';
    var h = new Date(c.firedAt || agora());
    $('codigo-cabeca').textContent = 'CÓDIGO DE EMERGÊNCIA · ' + ('0' + h.getHours()).slice(-2) + ':' + ('0' + h.getMinutes()).slice(-2);
    $('codigo-titulo').textContent = String(c.label || '').slice(0, 40);
    $('codigo-texto').textContent = String(c.meaning || '').slice(0, 160);
    $('codigo-local').textContent = String(c.place || '').slice(0, 80);
  }

  // ---- a chamada de senha (§10): com uma zona de senha na tela, busca a fila a cada 2,5 s; senha nova (ou repetida):
  // mostra, toca o bipe (e fala, se a TV tiver voz e a unidade pedir) e abaixa o som do programa em 90% enquanto chama
  var senhaFila = { chave: null, primeira: true, timer: null, abaixarAte: 0 };
  function abaixarPrograma(sim) {
    if (ctxTela.radio && ctxTela.radio.abaixar) ctxTela.radio.abaixar(sim);
    if (telaObj && telaObj.abaixar) telaObj.abaixar(sim);
  }
  function temVoz() { return !!(window.speechSynthesis && window.SpeechSynthesisUtterance); }
  /** Fala o texto em português (a voz da própria TV, se ela tiver). */
  function falar(texto) {
    try {
      if (!temVoz()) return false;
      var u = new SpeechSynthesisUtterance(texto);
      u.lang = 'pt-BR';
      window.speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }
  /**
   * O aviso da chamada (senha nova ou pedido pronto): o som escolhido no painel (callSound: bipe, voz ou os dois, como o
   * Android; sem voz na TV, fica o bipe) e o programa 90% mais baixo enquanto chama.
   */
  function avisarChamada(texto) {
    var som = N.somChamada(est.atual);
    var voz = som.voz && temVoz();
    abaixarPrograma(true);
    if (som.bipe || !voz) bipe();
    if (voz) setTimeout(function () { falar(texto); }, som.bipe ? 1200 : 0); // a voz depois do bipe
    senhaFila.abaixarAte = Date.now() + 8000;
    setTimeout(function () { if (Date.now() >= senhaFila.abaixarAte) abaixarPrograma(false); }, 8100);
  }
  /** "Senha pê zero um dois, guichê três" (com o nome no lugar da senha, se o painel pedir). */
  function chamarSenha(c) {
    var f = est.atual && est.atual.fila;
    avisarChamada(N.falaSenha(c, !!(f && f.mostrarNome)));
  }
  function vigiarFila() {
    if (senhaFila.timer) return;
    senhaFila.timer = setInterval(function () {
      if (!telaObj || !telaObj.temSenha || !telaObj.temSenha() || !est.token || document.hidden) { senhaFila.primeira = true; return; }
      api().fila().then(function (r) {
        var j = (r && r.json) || {};
        // a 1ª leitura (a tela acabou de ligar a fila): o que já estava pronto não vira cartão
        telaObj.senha(j, senhaFila.primeira);
        var c = j.current;
        var chave = c ? c.id + ':' + c.at : null;
        if (chave && chave !== senhaFila.chave && !senhaFila.primeira) chamarSenha(c);
        senhaFila.chave = chave; senhaFila.primeira = false;
      }).catch(function () { /* sem rede: tenta na próxima */ });
    }, 2500);
  }

  /** Alerta na tela: o som do programa (ao vivo, rádio de fundo, vídeos da playlist) fica calado até ele sair. */
  function calarPrograma(sim) {
    sim = !!sim || !!(spot && spot.tocando); // o spot no ar também cala (e o fim do alerta não devolve o som no meio do spot)
    if (ctxTela.aoVivo && ctxTela.aoVivo.calar) ctxTela.aoVivo.calar(sim);
    if (ctxTela.radio && ctxTela.radio.calar) ctxTela.radio.calar(sim);
    if (telaObj && telaObj.calar) telaObj.calar(sim);
  }

  // ---- os SPOTS (11/12, signage.spots): na hora marcada, cala o programa (ao vivo, rádio ou música de fundo, vídeos da
  // playlist e YouTube), toca as faixas do spot uma depois da outra e devolve o som. Um por minuto; durante um alerta, não.
  var spot = { el: null, tocando: false, tocados: {}, n: 0, faixas: [], i: 0, teto: null };
  function verSpots() {
    var p = est.atual;
    if (spot.tocando || !p || !p.spots || !p.spots.length || est.ligada === false || est.alerta || est.codigo) return;
    if (ctxTela.mudo || ctxTela.volume === 0) return;
    var t = agora();
    var e = N.escolherSpot(p.spots, N.horaLocal(t, p.tz), ((t % 60000) + 60000) % 60000, est.bloco || null, spot.tocados);
    if (!e) return;
    spot.tocados[e.chave] = true;
    if (++spot.n > 300) { spot.tocados = {}; spot.tocados[e.chave] = true; spot.n = 1; }
    tocarSpot(e.spot);
  }
  function tocarSpot(s) {
    if (!spot.el) {
      spot.el = document.createElement('audio');
      spot.el.preload = 'auto';
      spot.el.onended = function () { proximaDoSpot(); };
      spot.el.onerror = function () { erro('spot: a faixa ' + spot.i + ' não tocou'); proximaDoSpot(); };
    }
    spot.tocando = true; spot.faixas = s.faixas; spot.i = 0;
    calarPrograma(true);
    spot.el.volume = Math.max(0, Math.min(1, ((Number(ctxTela.volume) || 0) / 100) * (s.volume / 100)));
    spot.el.muted = false;
    spot.teto = setTimeout(fimDoSpot, 10 * 60 * 1000); // faixa que trava não deixa a tela muda
    abrirFaixaDoSpot();
  }
  function abrirFaixaDoSpot() {
    var f = spot.faixas[spot.i];
    if (!f) return fimDoSpot();
    spot.el.src = f.url;
    var pr = spot.el.play();
    if (pr && pr.catch) pr.catch(function () { proximaDoSpot(); });
  }
  function proximaDoSpot() { if (!spot.tocando) return; spot.i++; abrirFaixaDoSpot(); }
  function fimDoSpot() {
    if (spot.teto) { clearTimeout(spot.teto); spot.teto = null; }
    if (spot.el) { try { spot.el.pause(); spot.el.removeAttribute('src'); spot.el.load(); } catch (e) { /* nada */ } }
    if (!spot.tocando) return;
    spot.tocando = false;
    calarPrograma(!!est.alerta || !!est.codigo);
  }

  function mostrarAlerta() {
    var a = est.alerta, c = $('alerta');
    if (a && a.until && a.until <= agora()) a = est.alerta = null;
    c.hidden = !a;
    calarPrograma(!!a || !!est.codigo);
    somDoAlerta(a);
    if (!a) return;
    // o nível chega como 'info' | 'warn' | 'critical': sem a conversão a classe virava nivel-NaN (sem fundo, o texto
    // branco solto por cima do conteúdo, 1.0.9)
    c.className = 'nivel-' + N.nivelAlerta(a.level);
    $('alerta-cabeca').textContent = N.cabecaAlerta(a);
    $('alerta-titulo').textContent = String(a.title || '').slice(0, 80);
    $('alerta-texto').textContent = String(a.text || '').slice(0, 400);
  }

  /** Comando identify: por 10 s, por cima de tudo, o nome da TV e, num conjunto, o número grande da posição e o nome dele. */
  var identTimer = null;
  function identificar() {
    var prog = est.atual || est.nova || {};
    var cj = prog.conjunto || null;
    var c = $('identifica');
    if (!c) { c = document.createElement('div'); c.id = 'identifica'; document.body.appendChild(c); }
    c.innerHTML = '';
    var linha = function (cls, txt) { var d = document.createElement('div'); d.className = cls; d.textContent = txt; c.appendChild(d); };
    if (cj) linha('id-pos', String(cj.pos));
    linha('id-nome', prog.nome || 'Tela');
    if (cj) linha('id-conj', (cj.nome || 'Conjunto') + ' · ' + cj.cols + ' × ' + cj.rows + (cj.modo === 'wall' ? ' · videowall' : ' · cardápio'));
    c.hidden = false;
    if (identTimer) clearTimeout(identTimer);
    identTimer = setTimeout(function () { c.hidden = true; }, 10000);
  }

  /** O canal da TV digital por comando: grava (como o menu da TV), passa a fonte para a TV digital e redesenha. */
  function canalPorComando(a, id, alvo) {
    ctxTela.hdmi = ctxTela.hdmi || (raiz.TelasHdmi ? raiz.TelasHdmi.criar() : null);
    if (!ctxTela.hdmi || !ctxTela.hdmi.disponivel()) { a.comandoFeito(id, false, 'esta TV não mostra a TV digital pelo app (só na Samsung)'); return; }
    var aplicar = function (canal, nome) {
      A.gravar('canalTv', canal); A.gravar('hdmiEntrada', 'tv');
      desenhar(true);
      a.comandoFeito(id, true, 'canal ' + canal + (nome ? ' ' + nome : ''));
    };
    ctxTela.hdmi.canais(function (lista) {
      var nomes = {}; (lista || []).forEach(function (x) { nomes[x.canal] = x.nome; });
      if (alvo !== '+1' && alvo !== '-1') { aplicar(alvo, nomes[alvo] || ''); return; }
      if (!lista || !lista.length) { a.comandoFeito(id, false, 'a TV não tem canais: faça a busca de canais no menu da TV'); return; }
      var i = lista.map(function (x) { return x.canal; }).indexOf(ctxTela.canalTv());
      var j = i < 0 ? 0 : (i + (alvo === '+1' ? 1 : lista.length - 1)) % lista.length;
      aplicar(lista[j].canal, lista[j].nome);
    });
  }
  function comandos(a, lista) {
    (Array.isArray(lista) ? lista : []).forEach(function (c) {
      var t = c && c.type;
      if (t === 'reload') {
        // Recarregar: busca a configuração de novo (ignora o rev guardado), tenta outra vez os arquivos que falharam e redesenha
        falhasArquivo = {}; desistidos = {};
        a.comandoFeito(c.id, true, 'recarregado');
        a.config('').then(function (r) {
          hora(r.horaServidor);
          if (!r.json) return;
          est.cfgNova = r.json; A.gravar('cfgNova', r.json);
          est.nova = lerCfg(r.json, { teste: teste, marcaAtivacao: A.ler('marcaAtivacao', null) });
          if (est.atual && est.nova.rev === est.atual.rev) { est.nova = null; est.cfgNova = null; A.gravar('cfgNova', null); desenhar(true); return; }
          return reconciliar();
        }).catch(function (e) { erro('recarregar: ' + (e && e.message)); desenhar(true); });
      }
      else if (t === 'restart-app') a.comandoFeito(c.id, true, 'reiniciando o app').then(P.reiniciarApp);
      else if (t === 'clear-content' || t === 'clear-cache') {
        A.guardados().then(function (g) { return Promise.all(g.map(A.apagar)); }).then(function () {
          a.comandoFeito(c.id, true, 'conteúdo apagado; baixando de novo');
          est.nova = est.atual; est.cfgNova = est.cfgAtual; est.atual = null; telaObj.limpar(); reconciliar();
        });
      }
      else if (t === 'identify') { identificar(); a.comandoFeito(c.id, true, 'identificada por 10 s'); }
      // 09/12: o canal da TV digital mandado pelo celular (Início → Na TV agora): o número, o seguinte (+1) ou o anterior (-1)
      else if (typeof t === 'string' && t.indexOf('tv-canal:') === 0) canalPorComando(a, c.id, t.slice(9));
      // e a fonte da TV (a entrada HDMI 1 a 8 ou a TV digital), a mesma escolha do menu da TV
      else if (typeof t === 'string' && t.indexOf('tv-fonte:') === 0) {
        var fonte = t.slice(9) === 'tv' ? 'tv' : Number(t.slice(9));
        if (fonte !== 'tv' && !(fonte >= 1 && fonte <= 8)) a.comandoFeito(c.id, false, 'fonte inválida');
        else {
          A.gravar('hdmiEntrada', fonte);
          desenhar(true);
          a.comandoFeito(c.id, true, fonte === 'tv' ? 'TV digital' : 'HDMI ' + fonte);
        }
      }
      else if (t === 'reboot') a.comandoFeito(c.id, false, 'esta TV não deixa o app reiniciar o aparelho');
      else if (t === 'screenshot') a.comandoFeito(c.id, false, 'captura de tela indisponível no app da TV');
      else if (c && c.id) a.comandoFeito(c.id, false, 'comando desconhecido');
    });
  }

  // ------------------------------------------------------------------ ajustes escondidos (↑ ↑ ↓ ↓ OK)

  var seq = [];
  // ------------------------------------------------------------------ menu do app (tecla verde ou ↑ ↑ ↓ ↓ OK)
  // Pede a senha do menu (a mesma em todos os aparelhos). Depois: a entrada HDMI dos layouts com HDMI e o tamanho da imagem
  // (a margem nas bordas, para a TV que corta a imagem).
  // o teclado da senha no padrão do app Android (09/12): a grade 3 × 4 do controle (1 2 3 / 4 5 6 / 7 8 9 / Apagar 0 OK), as
  // quatro setas andam pela grade e o foco começa no 5; a última linha da tela é o Cancelar
  var TECLADO = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Apagar', '0', 'OK'];
  var CANCELAR = TECLADO.length; // o foco no botão Cancelar, embaixo da grade
  var menu = { aberto: false, etapa: 'senha', senha: '', tecla: 0, linha: 0, ops: [], foco: 0, msg: '' };
  function abrirMenu() {
    menu.aberto = true; menu.etapa = 'senha'; menu.senha = ''; menu.tecla = 4; menu.msg = '';
    desenharMenu();
    $('menu').hidden = false;
  }
  // as linhas dos ajustes: a entrada HDMI, o tamanho da imagem, o giro da tela, a legenda e o diagnóstico
  // 09/12: o canal da TV digital logo depois da fonte de entrada
  var LINHAS = 6, L_CANAL = 1, L_MARGEM = 2, L_GIRO = 3, L_LEGENDA = 4, L_DIAG = 5;
  /** As opções do ajuste Legenda agora: desligada, português e os idiomas do guia do canal no ar (ou a do próprio stream). */
  function opcoesLegenda() {
    var leg = ctxTela.legenda, vivo = ctxTela.aoVivo;
    return Lg.opcoesLegenda(!!(leg && leg.temGuia()), leg ? leg.idiomas() : [], !!(vivo && vivo.legendaPropria));
  }
  function escolhaLegenda() { return Lg.limparEscolha(A.ler('legenda', null)); }
  function abrirAjustes() {
    ctxTela.hdmi = ctxTela.hdmi || (raiz.TelasHdmi ? raiz.TelasHdmi.criar() : null);
    var listar = ctxTela.hdmi ? ctxTela.hdmi.entradas : function (cb) { cb(N.entradasHdmi(null)); };
    listar(function (lista) {
      var atualN = ctxTela.hdmiEntrada();
      // 08/12: a TV digital (a antena da própria TV, no canal em que ela estiver) também é uma fonte do menu
      menu.ops = lista.concat(ctxTela.hdmi && ctxTela.hdmi.disponivel() ? [{ n: 'tv' }] : []);
      menu.foco = Math.max(0, menu.ops.map(function (o) { return o.n; }).indexOf(atualN));
      menu.etapa = 'ajustes'; menu.linha = 0;
      menu.canais = null; // a lista de canais da TV chega logo depois (a busca de canais que a TV já fez)
      desenharMenu();
      if (ctxTela.hdmi && ctxTela.hdmi.canais) ctxTela.hdmi.canais(function (l) { menu.canais = l; if (menu.aberto && menu.etapa === 'ajustes') desenharMenu(); });
      else menu.canais = [];
    });
  }
  function el2(tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  function desenharMenu() {
    var m = $('menu');
    m.innerHTML = '';
    m.className = '';
    m.appendChild(el2('h2', '', 'Configurações'));
    if (menu.etapa === 'senha') {
      m.className = 'menu-pin';
      m.appendChild(el2('div', 'pin-titulo', 'Digite a senha do menu'));
      m.appendChild(el2('div', 'pin-dica', 'De 4 a 8 números. Depois aperte OK.'));
      m.appendChild(el2('div', 'pin-bolinhas', menu.senha.replace(/./g, '● ').trim() || ' '));
      m.appendChild(el2('div', 'pin-msg', menu.msg || ' '));
      var tk = el2('div', 'pin-grade');
      TECLADO.forEach(function (t, i) { tk.appendChild(el2('div', 'pin-tecla' + (i === menu.tecla ? ' foco' : ''), t)); });
      m.appendChild(tk);
      m.appendChild(el2('div', 'pin-cancelar' + (menu.tecla === CANCELAR ? ' foco' : ''), 'Cancelar'));
      return;
    }
    var atualN = ctxTela.hdmiEntrada();
    m.appendChild(el2('div', 'menu-item' + (menu.linha === 0 ? ' ativo' : ''), 'Fonte de entrada (quando o layout do painel não escolhe uma)'));
    var ops = el2('div', 'menu-opcoes');
    menu.ops.forEach(function (o, i) {
      ops.appendChild(el2('div', 'menu-op' + (o.n === atualN ? ' sel' : '') + (menu.linha === 0 && i === menu.foco ? ' foco' : ''),
        o.n === 'tv' ? 'TV digital' : 'HDMI ' + o.n + (o.conectada === true ? ' ●' : o.conectada === false ? ' (sem cabo)' : '')));
    });
    m.appendChild(ops);
    // o canal da TV digital: os canais que a TV já sintonizou; ◀ ▶ troca na hora (vale quando a fonte é a TV digital)
    var cAtual = ctxTela.canalTv();
    m.appendChild(el2('div', 'menu-item' + (menu.linha === L_CANAL ? ' ativo' : ''), 'Canal da TV digital'));
    var cs = el2('div', 'menu-opcoes');
    if (menu.canais == null) cs.appendChild(el2('div', 'menu-op', 'procurando os canais…'));
    else if (!menu.canais.length) cs.appendChild(el2('div', 'menu-op', 'nenhum canal: faça a busca de canais no menu da própria TV'));
    else {
      var ci = Math.max(0, menu.canais.map(function (c) { return c.canal; }).indexOf(cAtual));
      // uma janela de 5 canais em volta do escolhido (a lista pode ser longa)
      var ini = Math.max(0, Math.min(ci - 2, menu.canais.length - 5));
      menu.canais.slice(ini, ini + 5).forEach(function (c) {
        var sel = c.canal === cAtual || (!cAtual && c === menu.canais[0]);
        cs.appendChild(el2('div', 'menu-op' + (sel ? ' sel' : '') + (menu.linha === L_CANAL && sel ? ' foco' : ''), c.canal + (c.nome ? ' ' + c.nome : '')));
      });
    }
    m.appendChild(cs);
    var mg = ctxTela.margem();
    m.appendChild(el2('div', 'menu-item' + (menu.linha === L_MARGEM ? ' ativo' : ''), 'Tamanho da imagem (margem nas bordas)'));
    var mgs = el2('div', 'menu-opcoes');
    N.MARGENS.forEach(function (v) { mgs.appendChild(el2('div', 'menu-op' + (v === mg ? ' sel' : '') + (menu.linha === L_MARGEM && v === mg ? ' foco' : ''), v + '%')); });
    m.appendChild(mgs);
    var gi = N.limparGiro(A.ler('giro', N.GIRO_AUTO));
    m.appendChild(el2('div', 'menu-item' + (menu.linha === L_GIRO ? ' ativo' : ''), 'Girar a tela'));
    var gs = el2('div', 'menu-opcoes');
    N.GIROS.forEach(function (v) {
      gs.appendChild(el2('div', 'menu-op' + (v === gi ? ' sel' : '') + (menu.linha === L_GIRO && v === gi ? ' foco' : ''),
        v === N.GIRO_AUTO ? 'Automático' : v + '°'));
    });
    m.appendChild(gs);
    var ol = opcoesLegenda(), lv = escolhaLegenda();
    if (ol.indexOf(lv) < 0) ol.push(lv); // a escolha guardada aparece mesmo fora da lista de agora (outro programa no ar)
    m.appendChild(el2('div', 'menu-item' + (menu.linha === L_LEGENDA ? ' ativo' : ''), 'Legenda do ao vivo'));
    var ls = el2('div', 'menu-opcoes');
    ol.forEach(function (v) {
      ls.appendChild(el2('div', 'menu-op' + (v === lv ? ' sel' : '') + (menu.linha === L_LEGENDA && v === lv ? ' foco' : ''), Lg.nomeIdioma(v)));
    });
    m.appendChild(ls);
    m.appendChild(el2('div', 'menu-item' + (menu.linha === L_DIAG ? ' ativo' : ''), (menu.linha === L_DIAG ? '▶ ' : '') + 'Ver o diagnóstico (OK)'));
    var dica = (ctxTela.hdmi && ctxTela.hdmi.disponivel() ? '' : 'Esta TV não mostra a entrada HDMI pelo app. ') +
      '▲ ▼ escolhe o ajuste · ◀ ▶ muda · OK salva a entrada · Voltar fecha. Aumente a margem se a TV cortar as bordas.';
    if (menu.linha === L_CANAL) dica = 'O canal da TV digital (antena) quando a fonte é TV digital e o layout não escolhe um canal. ◀ ▶ troca, na hora.';
    if (menu.linha === L_GIRO) dica = gi === N.GIRO_AUTO ? 'Automático: só o layout em pé gira (90°) numa TV deitada. ◀ ▶ muda, na hora.' : 'A tela gira ' + gi + '° em qualquer layout. Vale nesta TV. ◀ ▶ muda, na hora.';
    if (menu.linha === L_LEGENDA) {
      dica = ctxTela.legenda && ctxTela.legenda.temGuia()
        ? 'Os idiomas do programa no ar (a original e as traduções do canal). ◀ ▶ muda. Vale nesta TV.'
        : (ol.length > 1 ? 'Este canal não lista traduções: só a legenda que o próprio canal entrega. ◀ ▶ muda.' : 'O ao vivo de agora não traz legenda que esta TV mostre.');
    }
    m.appendChild(el2('div', 'menu-dica', dica));
  }
  function fecharMenu() { menu.aberto = false; menu.senha = ''; $('menu').hidden = true; }
  function digitoMenu(d) {
    if (d === 'Apagar' || d === '⌫') menu.senha = menu.senha.slice(0, -1);
    else if (d === 'OK') {
      if (menu.senha.length < 4) { menu.msg = 'A senha tem de 4 a 8 números.'; desenharMenu(); return; }
      if (N.senhaMenuOk(menu.senha, raiz.TelasSha256)) { menu.senha = ''; abrirAjustes(); return; }
      menu.msg = 'Senha errada.'; menu.senha = '';
    } else if (menu.senha.length < 8) { menu.senha += d; menu.msg = ''; }
    desenharMenu();
  }
  function teclaMenu(k, ev) {
    if (k === 'BACK' || k === 'GREEN') { fecharMenu(); return; }
    if (menu.etapa === 'senha') {
      var c = ev && ev.keyCode;
      if (c >= 48 && c <= 57) { digitoMenu(String(c - 48)); return; }
      if (c >= 96 && c <= 105) { digitoMenu(String(c - 96)); return; }
      // a grade 3 × 4 e o Cancelar embaixo: as setas andam como no teclado do Android
      var t = menu.tecla;
      if (t === CANCELAR) { if (k === 'UP') menu.tecla = 10; else if (k === 'OK') { fecharMenu(); return; } }
      else if (k === 'LEFT') menu.tecla = t % 3 === 0 ? t + 2 : t - 1;
      else if (k === 'RIGHT') menu.tecla = t % 3 === 2 ? t - 2 : t + 1;
      else if (k === 'UP') menu.tecla = t >= 3 ? t - 3 : t;
      else if (k === 'DOWN') menu.tecla = t + 3 < TECLADO.length ? t + 3 : CANCELAR;
      else if (k === 'OK') { digitoMenu(TECLADO[t]); return; }
      desenharMenu();
      return;
    }
    if (k === 'UP') { menu.linha = (menu.linha + LINHAS - 1) % LINHAS; desenharMenu(); return; }
    if (k === 'DOWN') { menu.linha = (menu.linha + 1) % LINHAS; desenharMenu(); return; }
    if (menu.linha === L_DIAG) { if (k === 'OK') { fecharMenu(); diagnostico(); } return; }
    if (menu.linha === L_GIRO) {
      // o giro: muda e redesenha na hora (fica gravado no aparelho)
      if (k === 'OK') { fecharMenu(); return; }
      if (k !== 'LEFT' && k !== 'RIGHT') return;
      A.gravar('giro', N.proximoGiro(A.ler('giro', N.GIRO_AUTO), k === 'LEFT' ? -1 : 1));
      desenhar(true);
      desenharMenu();
      return;
    }
    if (menu.linha === L_LEGENDA) {
      if (k === 'OK') { fecharMenu(); return; }
      if (k !== 'LEFT' && k !== 'RIGHT') return;
      var ol = opcoesLegenda(), j = ol.indexOf(escolhaLegenda());
      j = j < 0 ? 0 : (j + (k === 'LEFT' ? ol.length - 1 : 1)) % ol.length;
      A.gravar('legenda', ol[j]);
      if (ctxTela.legenda) ctxTela.legenda.passo();
      desenharMenu();
      return;
    }
    if (menu.linha === L_CANAL) {
      if (k === 'OK') { fecharMenu(); return; }
      if ((k !== 'LEFT' && k !== 'RIGHT') || !menu.canais || !menu.canais.length) return;
      var lc = menu.canais.map(function (c) { return c.canal; }), jc = lc.indexOf(ctxTela.canalTv());
      jc = jc < 0 ? 0 : (jc + (k === 'LEFT' ? lc.length - 1 : 1)) % lc.length;
      A.gravar('canalTv', lc[jc]);
      A.gravar('hdmiEntrada', 'tv'); // quem troca o canal quer a TV digital: a fonte do menu passa a ser ela
      desenhar(true); // a zona da TV digital sintoniza o canal novo
      desenharMenu();
      return;
    }
    if (menu.linha === L_MARGEM) {
      // o tamanho da imagem: muda e redesenha na hora (fica gravado no aparelho)
      var i = N.MARGENS.indexOf(ctxTela.margem());
      if (k === 'LEFT') i = Math.max(0, i - 1);
      else if (k === 'RIGHT') i = Math.min(N.MARGENS.length - 1, i + 1);
      else if (k === 'OK') { fecharMenu(); return; }
      A.gravar('margem', N.MARGENS[i]);
      desenhar(true);
      desenharMenu();
      return;
    }
    var n = menu.ops.length;
    if (!n) return;
    if (k === 'LEFT') menu.foco = (menu.foco - 1 + n) % n;
    else if (k === 'RIGHT') menu.foco = (menu.foco + 1) % n;
    else if (k === 'OK') {
      A.gravar('hdmiEntrada', menu.ops[menu.foco].n);
      fecharMenu();
      erro(null);
      desenhar(true); // o layout com HDMI já aparece com a entrada nova
      return;
    }
    desenharMenu();
  }

  function teclas(ev) {
    var k = P.tecla(ev);
    // com o menu aberto, os números do controle também contam (a senha)
    if (menu.aberto && (k || (ev.keyCode >= 48 && ev.keyCode <= 57) || (ev.keyCode >= 96 && ev.keyCode <= 105))) { ev.preventDefault(); teclaMenu(k, ev); return; }
    // dentro do campo da chave, Backspace/Esc são do campo (apagar), não o "Voltar" do app
    if (ev.target && ev.target.tagName === 'INPUT' && (ev.keyCode === 8 || ev.keyCode === 27 || ev.keyCode === 13 || ev.keyCode === 65376)) return;
    if (k === 'BACK') { ev.preventDefault(); if (!$('diag').hidden) $('diag').hidden = true; return; } // não sai do app
    if (!k) return;
    // tela da chave: OK no controle traz o teclado da TV de volta para o campo
    var campo = $('cad-chave');
    if (k === 'OK' && !$('cadastro').hidden && !campo.hidden && document.activeElement !== campo) { campo.focus(); return; }
    seq.push(k); seq = seq.slice(-5);
    // ↑ ↑ ↓ ↓ OK (a mesma de todos os apps) ou a tecla verde: o menu, que pede a senha; INFO: o diagnóstico
    if (seq.join(' ') === 'UP UP DOWN DOWN OK' || k === 'GREEN') { seq = []; $('diag').hidden = true; abrirMenu(); }
    else if (k === 'INFO') { seq = []; diagnostico(); }
  }

  function diagnostico() {
    var d = $('diag');
    var tela = A.ler('tela', {}) || {};
    A.espaco().then(function (esp) {
      var linhas = [
        ['Tela', tela.nome || '—'],
        ['Plataforma', P.nome + ' · ' + P.sistema()],
        ['Versão', N.VERSAO],
        ['Servidor', servidor || '—'],
        ['Internet', est.online ? 'sim' : 'não'],
        ['Programação', est.atual ? est.atual.rev : '—'],
        ['Chegando', est.baixando ? est.baixando.files + ' arquivo(s), ' + Math.ceil(est.baixando.bytes / 1048576) + ' MB' : '—'],
        ['Bloco agora', est.bloco || '(padrão)'],
        ['Rádio', ctxTela.radio && ctxTela.radio.atual() ? 'tocando ' + (ctxTela.radio.atual().nome || ctxTela.radio.atual().url) : '—'],
        ['Ao vivo', ctxTela.aoVivo ? ctxTela.aoVivo.motor + (ctxTela.aoVivo.ativo() ? ' · tocando ' + ctxTela.aoVivo.url() : ' · parado') : '—'],
        ['Espaço', esp ? Math.round(esp.used / 1048576) + ' MB usados, ' + Math.round(esp.free / 1048576) + ' MB livres' : 'a TV não informa'],
        ['Hora', new Date(agora()).toLocaleString('pt-BR')],
        ['Entrada HDMI', (ctxTela.hdmiEntrada() === 'tv' ? 'TV digital' : 'HDMI ' + ctxTela.hdmiEntrada()) + (ctxTela.hdmi && ctxTela.hdmi.disponivel() ? '' : ' (esta TV não mostra pelo app)')],
        ['Menu', 'tecla verde ou ↑ ↑ ↓ ↓ OK (pede a senha)'],
        ['Margem da tela', ctxTela.margem() + '%'],
        ['Girar a tela', 'escolhido ' + N.rotuloGiro(A.ler('giro', N.GIRO_AUTO), 90) + '; aplicado ' + (est.giro || 0) + '°'],
        ['Legenda', Lg.nomeIdioma(escolhaLegenda()) + (ctxTela.aoVivo && ctxTela.aoVivo.legendaPropria ? '' : ' (esta TV não mostra a legenda do próprio canal)')],
        ['Guia das legendas', ctxTela.legenda ? ctxTela.legenda.resumo() : '—'],
        ['Último erro', est.erro || '—']
      ];
      $('diag-lista').innerHTML = '';
      linhas.forEach(function (l) {
        var li = document.createElement('div');
        li.innerHTML = '<b></b> <span></span>';
        li.firstChild.textContent = l[0];
        li.lastChild.textContent = l[1];
        $('diag-lista').appendChild(li);
      });
      d.hidden = false;
      clearTimeout(diagnostico.t);
      diagnostico.t = setTimeout(function () { d.hidden = true; }, 30000);
    });
  }

  // ------------------------------------------------------------------ partida

  function iniciar() {
    // erro de JS não pode sumir calado: vai para a linha de diagnóstico e para o sinal de vida
    window.addEventListener('error', function (ev) { erro('js: ' + (ev.message || 'erro') + (ev.lineno ? ' (' + String(ev.filename || '').split('/').pop() + ':' + ev.lineno + ')' : '')); });
    window.addEventListener('unhandledrejection', function (ev) { erro('js: ' + ((ev.reason && ev.reason.message) || ev.reason)); });
    // a prévia carrega antes deste arquivo: se ela falhou, os itens saem no desenho simples (só o texto); avisa
    if (!window.TelasPrevia) erro('previa.js não carregou: itens no desenho simples');
    else N.definirArtes(window.TelasPrevia.ARTES);
    P.preparar();
    A.persistir();
    conteudo = $('conteudo');
    ctxTela.aoVivo = raiz.TelasAoVivo.criar($('aovivo'), {
      mudo: function () { return ctxTela.mudo; },
      volume: function () { return ctxTela.volume; },
      agora: function () { return Date.now(); },
      aoErro: function (m) { erro('ao vivo (' + ctxTela.aoVivo.motor + '): ' + m); },
      giro: function () { return est.giro || 0; },
      aoTextoLegenda: function (t) { if (ctxTela.legenda) ctxTela.legenda.textoProprio(t); }
    });
    ctxTela.giro = function () { return est.giro || 0; };
    // a legenda do ao vivo: as traduções do guia do canal (ou a do próprio stream), no idioma escolhido no menu
    ctxTela.legenda = Lg.criar($('legenda-tv'), {
      hls: function () { return ctxTela.aoVivo.url(); },
      escolha: function () { return A.ler('legenda', null); },
      propria: function (sim) { ctxTela.aoVivo.legenda(sim); },
      retangulo: function () { return ctxTela.aoVivo.retangulo(); },
      agora: function () { return Date.now(); },
      // o guia do canal passa pelo servidor (o site do canal não libera a leitura direta pela TV: CORS)
      ponte: function (u) { return servidor ? String(servidor).replace(/\/+$/, '') + '/api/telas/guia-legenda?u=' + encodeURIComponent(u) : u; }
    });
    // a rádio de fundo do layout sem vídeo (layout.audio)
    // a entrada HDMI da TV nas zonas 'hdmi' (só Samsung); a escolhida no menu fica no aparelho (padrão: HDMI 1)
    ctxTela.hdmi = raiz.TelasHdmi ? raiz.TelasHdmi.criar() : null;
    // a fonte do menu: HDMI 1 a 8 ou 'tv' (a TV digital, 08/12)
    // o canal da TV digital escolhido no menu ("7" ou "7.1"), ou null (fica no canal em que a TV estiver)
    ctxTela.canalTv = function () { var c = A.ler('canalTv', null); return typeof c === 'string' && /^\d{1,4}(\.\d{1,3})?$/.test(c) ? c : null; };
    ctxTela.hdmiEntrada = function () { var v = A.ler('hdmiEntrada', 1); if (v === 'tv') return 'tv'; var n = Number(v); return n >= 1 && n <= 8 ? n : 1; };
    // a margem da tela (menu → Tamanho da imagem), de 0 a 8%; padrão 0: a imagem inteira
    ctxTela.margem = function () { return N.limparMargem(A.ler('margem', 0)); };
    ctxTela.radio = raiz.TelasRadio.criar({
      mudo: function () { return ctxTela.mudo; },
      volume: function () { return ctxTela.volume; },
      aoErro: function (m) { erro(m); }
    });
    telaObj = raiz.TelasTela.criar(conteudo, ctxTela);
    document.addEventListener('keydown', teclas);
    window.addEventListener('online', function () { ciclo(); });
    window.addEventListener('offline', function () { online(false); });
    document.body.classList.toggle('sem-rede', !est.online);

    // abertura com a logo da revenda (se a tela já conhece a marca)
    camada('abertura');
    est.alerta = A.ler('alerta', null);
    A.abrir().then(function () {
      if (est.cfgAtual) {
        est.atual = lerCfg(est.cfgAtual, { teste: teste, marcaAtivacao: A.ler('marcaAtivacao', null) });
        somDa(est.atual);
      }
      if (est.cfgNova) est.nova = lerCfg(est.cfgNova, { teste: teste, marcaAtivacao: A.ler('marcaAtivacao', null) });
      setTimeout(function () {
        if (est.atual) desenhar(true);
        else mostrarSemConteudo();
        mostrarAlerta();
        if (est.nova) reconciliar(); // continua o download que parou ao desligar
        ciclo();
      }, est.atual ? 1500 : 800);
    }, function (e) {
      erro('armazenamento indisponível: ' + (e && e.message));
      ciclo();
    });

    // grade e horário pelo relógio, sem depender da rede
    setInterval(function () { desenhar(false); mostrarAlerta(); if (est.codigo) mostrarCodigo(); }, 15000);
    setInterval(function () { try { verSpots(); } catch (e) { erro('spot: ' + (e && e.message)); } }, 1000);
    vigiarFila();
  }

  raiz.TelasApp = { iniciar: iniciar, _estado: est };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})(typeof self !== 'undefined' ? self : this);
