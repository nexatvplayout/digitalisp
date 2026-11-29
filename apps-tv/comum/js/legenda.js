/*
 * As legendas TRADUZIDAS do canal ao vivo (o mesmo do app Android: core/GuideCaptions e MainActivity.tickGuide).
 * O vídeo do canal do NEXA Broadcast leva só a legenda original (CEA-608); as traduções são arquivos WebVTT listados no guia
 * público do canal (GET https://<site>/api/c/<canal>/epg?count=3, derivado do HLS https://hls.<site>/hls/<canal>/…), com os
 * mesmos tempos da original. O app baixa o arquivo do idioma escolhido e desenha o texto por cima da zona de vídeo:
 *   posição no arquivo = (agora_no_ar − startsAt) / 1000 + mediaOffset, com agora_no_ar = serverTime − airLagMs + o tempo
 *   passado desde a busca do guia.
 * O guia é relido a cada 30 s; com alerta de emergência no ar (eas.cards não vazio) a legenda some.
 * Sem guia (outro canal): só a legenda que o próprio stream entrega, se o player da TV mostrar; senão, nada.
 *
 * As partes sem tela nem rede são testadas com `node --test` (teste/legenda.test.js). Sintaxe do Chromium 53 (webOS 4).
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica(raiz);
  else raiz.TelasLegenda = fabrica(raiz);
})(typeof self !== 'undefined' ? self : this, function (raiz) {
  'use strict';

  /** Releitura do guia (o canal pede ~30 s). */
  var RELEITURA_MS = 30000;
  /** A escolha "a legenda do próprio stream" (o CC do canal). */
  var CANAL = 'canal';

  var HLS = /^https?:\/\/hls\.([^\/]+)\/hls\/([A-Za-z0-9_-]{1,60})\//i;

  /** O endereço do guia do canal a partir do HLS dele, ou null (não é um canal com guia). */
  function enderecoGuia(hls) {
    var m = HLS.exec(typeof hls === 'string' ? hls : '');
    return m ? 'https://' + m[1] + '/api/c/' + m[2] + '/epg?count=3' : null;
  }

  /** A raiz do site do guia, para as URLs relativas das legendas. */
  function siteDoGuia(url) {
    var i = String(url || '').indexOf('/api/');
    return i < 0 ? String(url || '') : String(url).slice(0, i);
  }

  function absoluta(site, url) {
    if (/^https?:\/\//i.test(url)) return url;
    var s = String(site || '').replace(/\/+$/, '');
    return url.charAt(0) === '/' ? s + url : s + '/' + url;
  }

  function numero(v, padrao) { var n = Number(v); return v === null || v === undefined || v === '' || isNaN(n) ? padrao : n; }

  /**
   * O guia (texto JSON ou objeto já lido) no formato do app:
   * { serverTime, airLagMs, itens: [{ kind, startsAt, endsAt, mediaOffset, legendas: [{ lang, url }] }], bloqueado }, ou null.
   * O item "live" não tem tradução (é o próprio ao vivo, sem arquivo).
   */
  function lerGuia(json, site) {
    var o = json;
    if (typeof json === 'string') { try { o = JSON.parse(json); } catch (e) { return null; } }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    var itens = [];
    (Array.isArray(o.items) ? o.items : []).forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      var legendas = [];
      (Array.isArray(it.captions) ? it.captions : []).forEach(function (c) {
        if (!c || typeof c !== 'object') return;
        var lang = String(c.lang || '').trim(), url = String(c.url || '').trim();
        if (lang && url) legendas.push({ lang: lang, url: absoluta(site, url) });
      });
      var kind = String(it.kind || '');
      itens.push({
        kind: kind,
        startsAt: Math.floor(numero(it.startsAt, 0)),
        endsAt: Math.floor(numero(it.endsAt, 0)),
        mediaOffset: numero(it.mediaOffset, 0),
        legendas: kind === 'live' ? [] : legendas
      });
    });
    var eas = o.eas && typeof o.eas === 'object' ? o.eas : null;
    var bloqueado = !!(eas && Array.isArray(eas.cards) && eas.cards.length > 0);
    return { serverTime: Math.floor(numero(o.serverTime, 0)), airLagMs: Math.floor(numero(o.airLagMs, 0)), itens: itens, bloqueado: bloqueado };
  }

  /** O item no ar no horário `t` (ms de época), ou null. */
  function itemNoAr(guia, t) {
    if (!guia) return null;
    for (var i = 0; i < guia.itens.length; i++) { var it = guia.itens[i]; if (t >= it.startsAt && t < it.endsAt) return it; }
    return null;
  }

  function base(lang) { return String(lang || '').toLowerCase().split('-')[0]; }

  /** O arquivo do idioma pedido (pt casa com pt-BR; zh-CN com zh-cn), ou null. */
  function legendaDoItem(item, lang) {
    if (!item || !lang || lang === CANAL) return null;
    var quer = String(lang).toLowerCase(), i;
    for (i = 0; i < item.legendas.length; i++) if (item.legendas[i].lang.toLowerCase() === quer) return item.legendas[i];
    for (i = 0; i < item.legendas.length; i++) if (base(item.legendas[i].lang) === base(quer)) return item.legendas[i];
    return null;
  }

  /** Os idiomas das legendas do item no ar (a original primeiro), para o ajuste do menu. */
  function idiomasNoAr(guia, t) {
    var it = itemNoAr(guia, t);
    return it ? it.legendas.map(function (c) { return c.lang; }) : [];
  }

  /** O horário da imagem na tela pelo guia: o do servidor menos o atraso do ar, andando pelo relógio desde a busca. */
  function agoraNoAr(guia, buscadoEm, agora) { return guia.serverTime - guia.airLagMs + (agora - buscadoEm); }

  /** A posição no arquivo do item no ar (segundos): (agora_no_ar − startsAt)/1000 + mediaOffset. */
  function posicaoNoArquivo(item, tNoAr) { return (tNoAr - item.startsAt) / 1000 + item.mediaOffset; }

  var TEMPO = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
  function segundos(s) {
    var m = TEMPO.exec(String(s || '').trim());
    if (!m) return null;
    var frac = (m[4] + '00').slice(0, 3);
    return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(frac) / 1000;
  }

  function semMarcas(linha) {
    return linha.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
      .replace(/&lrm;|&rlm;/g, '').replace(/&amp;/g, '&');
  }

  /** Lê um WebVTT: os trechos { ini, fim, texto } (segundos), sem as marcas <i>, <b>, <c.x>…, em ordem de início. */
  function lerVtt(texto) {
    var out = [];
    var blocos = String(texto || '').replace(/^﻿/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split(/\n\s*\n/);
    blocos.forEach(function (b) {
      var linhas = b.split('\n').map(function (l) { return l.replace(/\s+$/, ''); }).filter(function (l) { return l.length > 0; });
      var i = -1;
      for (var k = 0; k < linhas.length; k++) if (linhas[k].indexOf('-->') >= 0) { i = k; break; }
      if (i < 0) return;
      var partes = linhas[i].split('-->');
      var ini = segundos(partes[0]);
      var fim = segundos(String(partes[1] || '').trim().split(/\s+/)[0]);
      if (ini === null || fim === null) return;
      var corpo = linhas.slice(i + 1).map(semMarcas).join('\n').trim();
      if (corpo && fim > ini) out.push({ ini: ini, fim: fim, texto: corpo });
    });
    // ordem estável pelo início
    return out.map(function (c, n) { return { c: c, n: n }; })
      .sort(function (a, b) { return a.c.ini - b.c.ini || a.n - b.n; }).map(function (x) { return x.c; });
  }

  /** O texto da legenda na posição `pos` (segundos) do arquivo; '' = nada na tela. */
  function textoNa(trechos, pos) {
    var lo = 0, hi = trechos.length - 1, achou = -1;
    while (lo <= hi) {
      var meio = (lo + hi) >> 1;
      if (trechos[meio].ini <= pos) { achou = meio; lo = meio + 1; } else hi = meio - 1;
    }
    if (achou < 0) return '';
    // trechos que se sobrepõem: junta os que ainda valem
    var agora = [];
    for (var k = achou; k >= 0 && agora.length < 3; k--) {
      if (pos < trechos[k].fim) agora.unshift(trechos[k].texto);
      if (achou - k > 6) break;
    }
    return agora.join('\n');
  }

  var NOMES = { pt: 'Português', en: 'Inglês', es: 'Espanhol', fr: 'Francês', de: 'Alemão', it: 'Italiano', zh: 'Chinês',
    ja: 'Japonês', ko: 'Coreano', ar: 'Árabe', ru: 'Russo', hi: 'Hindi', nl: 'Holandês', pl: 'Polonês', tr: 'Turco', he: 'Hebraico' };
  /** O nome do idioma no menu ("en" → "Inglês"; o desconhecido fica com o código). */
  function nomeIdioma(lang) {
    if (lang === null || lang === undefined || lang === '') return 'Desligada';
    if (lang === CANAL) return 'A do canal';
    return NOMES[base(lang)] || String(lang).toUpperCase();
  }

  /**
   * As opções do ajuste "Legenda" do menu: null (desligada) e depois
   *   - com guia: português e os idiomas que o guia lista (sem repetir o mesmo idioma), e "a do canal" se a TV mostra;
   *   - sem guia: só "a do canal" se a TV mostra a legenda do próprio stream.
   */
  function opcoesLegenda(temGuia, idiomas, propria) {
    var ops = [null];
    if (temGuia) {
      var vistos = { pt: true };
      ops.push('pt');
      (idiomas || []).forEach(function (l) { var b = base(l); if (b && !vistos[b]) { vistos[b] = true; ops.push(l); } });
    }
    if (propria) ops.push(CANAL);
    return ops;
  }

  /** A escolha guardada vale como está (texto curto de idioma, CANAL ou null). */
  function limparEscolha(v) {
    if (v === CANAL) return CANAL;
    return typeof v === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(v) ? v : null;
  }

  // ------------------------------------------------------------------ controlador (na TV)

  function pedirTexto(url, ok, falha) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.timeout = 15000;
    x.onload = function () { if (x.status >= 200 && x.status < 300) ok(x.responseText || ''); else falha('HTTP ' + x.status); };
    x.onerror = function () { falha('sem conexão'); };
    x.ontimeout = function () { falha('tempo esgotado'); };
    try { x.setRequestHeader('Accept', 'application/json, text/vtt'); } catch (e) { /* nada */ }
    x.send();
  }

  /**
   * @param caixa  o elemento da legenda (por cima do vídeo, dentro do palco que gira)
   * @param op     { hls() → endereço do ao vivo tocando ou null, escolha() → null | 'pt' | 'en'… | CANAL,
   *                 propria(sim) → a TV mostra (true) ou não (false) a legenda do próprio stream, retangulo() → {x,y,w,h} % ou null,
   *                 agora() → ms, pedir(url, ok, falha) opcional (teste) }
   */
  function criar(caixa, op) {
    var pedir = op.pedir || pedirTexto;
    var g = { url: null, guia: null, buscadoEm: 0, buscando: false, proxima: 0, erro: '',
      trechos: [], trechosUrl: null, carregando: null, falhouEm: 0, mostrado: '', propria: null };
    var texto = caixa.firstChild || caixa.appendChild(document.createElement('span'));

    function mostrar(t) {
      if (t === g.mostrado) return;
      g.mostrado = t;
      texto.textContent = t;
      caixa.hidden = !t;
    }
    function propria(sim) {
      if (g.propria === sim) return;
      g.propria = sim;
      try { op.propria(sim); } catch (e) { /* o player sem legenda */ }
    }

    function buscarGuia(url) {
      g.buscando = true;
      // o guia do NEXA não manda o cabeçalho de CORS: a TV lê pela ponte do servidor do DIGITAL ISP (op.ponte)
      pedir(op.ponte ? op.ponte(url) : url, function (t) {
        g.buscando = false;
        if (url !== g.url) return;
        var guia = lerGuia(t, siteDoGuia(url)), agora = op.agora();
        if (guia) { g.guia = guia; g.buscadoEm = agora; g.proxima = agora + RELEITURA_MS; g.erro = ''; }
        else { g.erro = 'resposta inválida'; g.proxima = agora + 15000; }
      }, function (e) {
        g.buscando = false;
        g.erro = String(e).slice(0, 80);
        if (url === g.url) g.proxima = op.agora() + 15000;
      });
    }

    function carregar(url) {
      if (g.carregando === url) return;
      if (g.falhouEm && op.agora() - g.falhouEm < 10000) return; // falhou agora há pouco: espera 10 s
      g.carregando = url;
      pedir(url, function (t) {
        g.carregando = null;
        g.trechos = lerVtt(t); g.trechosUrl = url;
      }, function () { g.carregando = null; g.falhouEm = op.agora(); });
    }

    function posicionar() {
      var r = op.retangulo ? op.retangulo() : null;
      if (!r) return;
      // dentro da área do vídeo, perto da base e longe das bordas
      caixa.style.left = (r.x + r.w * 0.05) + '%'; caixa.style.width = (r.w * 0.9) + '%';
      caixa.style.top = ''; caixa.style.bottom = (100 - r.y - r.h + r.h * 0.06) + '%';
      // a letra pela altura do vídeo (o palco pode estar girado: vh não serve)
      var alto = caixa.parentNode && caixa.parentNode.offsetHeight;
      if (alto) caixa.style.fontSize = Math.max(14, Math.round(alto * r.h / 100 * 0.05)) + 'px';
    }

    function passo() {
      var hls = op.hls();
      var url = enderecoGuia(hls);
      var agora = op.agora();
      if (url !== g.url) {
        g.url = url; g.guia = null; g.buscadoEm = 0; g.proxima = 0; g.trechos = []; g.trechosUrl = null;
      }
      var esc = limparEscolha(op.escolha());
      // o guia é lido mesmo com a legenda desligada: o menu mostra os idiomas dele
      if (url && !g.buscando && agora >= g.proxima) buscarGuia(url);
      if (!hls || !esc) { propria(false); mostrar(''); return; }
      posicionar();
      var guia = g.guia;
      if (guia && guia.bloqueado) { propria(false); mostrar(''); return; }
      var arquivo = null, item = null, t = 0;
      if (guia && esc !== CANAL) {
        t = agoraNoAr(guia, g.buscadoEm, agora);
        item = itemNoAr(guia, t);
        // nenhum item no ar (o guia ficou velho): relê logo
        if (!item && agora - g.buscadoEm > 5000) g.proxima = 0;
        arquivo = legendaDoItem(item, esc);
      }
      if (!arquivo) {
        // sem tradução para o idioma (ou "a do canal"): a legenda que o próprio stream entrega, se a TV mostra
        // (o texto dela, quando o player entrega em texto, chega por textoProprio)
        if (!g.propria) mostrar('');
        propria(true);
        return;
      }
      if (g.propria) mostrar('');
      propria(false);
      if (arquivo.url !== g.trechosUrl) { carregar(arquivo.url); mostrar(''); return; }
      mostrar(textoNa(g.trechos, posicaoNoArquivo(item, t)));
    }

    var timer = setInterval(function () { try { passo(); } catch (e) { /* a legenda nunca derruba a tela */ } }, 250);

    return {
      passo: passo,
      parar: function () { clearInterval(timer); mostrar(''); },
      /** O texto da legenda do próprio stream que o player entrega em texto (AVPlay): aparece só quando ela está em uso. */
      textoProprio: function (t) { if (g.propria) mostrar(String(t || '').replace(/<[^>]+>/g, '').trim()); },
      /** Tem guia (o canal do ao vivo lista legendas traduzidas)? */
      temGuia: function () { return !!g.url; },
      /** Os idiomas do guia no item no ar (vazio = sem guia, guia ainda não lido ou item sem legenda). */
      idiomas: function () { return g.guia ? idiomasNoAr(g.guia, agoraNoAr(g.guia, g.buscadoEm, op.agora())) : []; },
      resumo: function () {
        if (!g.url) return 'sem guia (o canal não lista legendas traduzidas)';
        if (!g.guia) return 'lendo o guia' + (g.erro ? ' (último erro: ' + g.erro + ')' : '');
        var it = itemNoAr(g.guia, agoraNoAr(g.guia, g.buscadoEm, op.agora()));
        return g.guia.itens.length + ' item(ns); no ar: ' + (it ? it.kind + ', ' + it.legendas.length + ' legenda(s)' : 'nenhum') +
          (g.guia.bloqueado ? '; alerta no ar (legenda escondida)' : '') + (g.trechosUrl ? '; arquivo com ' + g.trechos.length + ' fala(s)' : '');
      }
    };
  }

  return {
    RELEITURA_MS: RELEITURA_MS, CANAL: CANAL,
    enderecoGuia: enderecoGuia, siteDoGuia: siteDoGuia, lerGuia: lerGuia, itemNoAr: itemNoAr, legendaDoItem: legendaDoItem,
    idiomasNoAr: idiomasNoAr, agoraNoAr: agoraNoAr, posicaoNoArquivo: posicaoNoArquivo, lerVtt: lerVtt, textoNa: textoNa,
    nomeIdioma: nomeIdioma, opcoesLegenda: opcoesLegenda, limparEscolha: limparEscolha, criar: criar
  };
});
