/*
 * O carregador do app de TV (18/12): a TV se atualiza sozinha, sem reinstalar o pacote.
 * O empacotamento (apps-tv/scripts/empacotar.js) troca os <script> do index.html por este arquivo e por
 * window.TV_LOCAL = { versao, css, js } (a versão embutida no pacote). Ao abrir, pergunta ao servidor a versão do app
 * (GET /tv-app/versao.json). Se a do servidor for maior, usa o código dele (o corpo, os estilos e os scripts de /tv-app/);
 * senão, ou sem rede, ou se o código novo não carregar, usa o embutido. Uma versão do servidor que falhou não é tentada
 * de novo (fica em telas:tvRemotoFalhou) até sair outra.
 */
(function (raiz) {
  'use strict';
  var L = raiz.TV_LOCAL || { versao: '0', css: [], js: [] };
  var FICA = /(^|\/)(config-padrao|carregador)\.js(\?|$)|webapis/;

  function partes(v) { return String(v || '0').split('.').map(function (n) { return parseInt(n, 10) || 0; }); }
  function maior(a, b) {
    a = partes(a); b = partes(b);
    for (var i = 0; i < Math.max(a.length, b.length); i++) { var x = a[i] || 0, y = b[i] || 0; if (x !== y) return x > y; }
    return false;
  }
  function ler(k) { try { var v = localStorage.getItem('telas:' + k); return v === null ? null : JSON.parse(v); } catch (e) { return null; } }
  function gravar(k, v) { try { localStorage.setItem('telas:' + k, JSON.stringify(v)); } catch (e) { /* cheio: segue */ } }
  function servidor() {
    var m = /[?&]servidor=([^&]+)/.exec(location.search || '');
    return String((m && decodeURIComponent(m[1])) || ler('servidor') || raiz.TELAS_SERVIDOR || '').replace(/\/+$/, '');
  }
  function pegar(url, ms, ok, falha) {
    var x = new XMLHttpRequest(), feito = false;
    var fim = function (bom) { if (feito) return; feito = true; clearTimeout(t); if (bom) ok(x.responseText); else falha(); };
    var t = setTimeout(function () { try { x.abort(); } catch (e) { /* nada */ } fim(false); }, ms);
    try {
      x.open('GET', url, true);
      x.onload = function () { fim(x.status >= 200 && x.status < 300); };
      x.onerror = function () { fim(false); };
      x.send();
    } catch (e) { fim(false); }
  }
  function carregar(base, css, js, falhou) {
    var alvo = document.head || document.documentElement;
    css.forEach(function (h) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = base + h; alvo.appendChild(l); });
    var i = 0;
    (function proximo() {
      if (i >= js.length) { if (falhou && !raiz.TelasApp) falhou(); return; }
      var s = document.createElement('script');
      s.src = base + js[i++];
      s.onload = proximo;
      s.onerror = function () { if (falhou) falhou(); };
      (document.body || alvo).appendChild(s);
    })();
  }
  var foi = false;
  function embutido() { if (foi) return; foi = true; carregar('', L.css, L.js, null); }

  var S = servidor();
  if (!S || !/^https?:\/\//.test(S)) return embutido();
  pegar(S + '/tv-app/versao.json?t=' + Date.now(), 5000, function (txt) {
    var v = null;
    try { v = JSON.parse(txt).versao; } catch (e) { /* torto */ }
    if (!v || !maior(v, L.versao) || ler('tvRemotoFalhou') === v) return embutido();
    var base = S + '/tv-app/';
    pegar(base + 'index.html?v=' + encodeURIComponent(v), 8000, function (html) {
      if (foi) return;
      var doc = null;
      try { doc = new DOMParser().parseFromString(html, 'text/html'); } catch (e) { /* sem DOMParser */ }
      if (!doc || !doc.body) return embutido();
      var css = [], js = [];
      [].forEach.call(doc.querySelectorAll('link[rel="stylesheet"]'), function (l) { css.push(l.getAttribute('href') + '?v=' + v); });
      [].forEach.call(doc.querySelectorAll('script[src]'), function (s) { var h = s.getAttribute('src'); if (!FICA.test(h)) js.push(h + '?v=' + v); });
      if (!js.length) return embutido();
      foi = true;
      // o corpo da versão nova (sem os scripts dela) e as imagens e artes dela vindas do servidor
      [].forEach.call(doc.body.querySelectorAll('script'), function (s) { s.parentNode.removeChild(s); });
      document.body.innerHTML = doc.body.innerHTML;
      [].forEach.call(document.querySelectorAll('link[rel="stylesheet"]'), function (l) { l.parentNode.removeChild(l); });
      var b = document.createElement('base'); b.href = base;
      (document.head || document.documentElement).insertBefore(b, (document.head || document.documentElement).firstChild);
      raiz.TV_REMOTO = v;
      carregar(base, css, js, function () { gravar('tvRemotoFalhou', v); location.reload(); });
    }, embutido);
  }, embutido);
})(typeof self !== 'undefined' ? self : this);
