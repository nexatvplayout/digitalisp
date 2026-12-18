// O código dos apps de TV (Samsung e LG) pelo servidor (18/12, pedido do dono: "os apps devem atualizar automaticamente").
// O pacote instalado na TV leva uma versão embutida e o carregador (apps-tv/comum/js/carregador.js). Ao abrir, ele
// pergunta GET /tv-app/versao.json; se a versão daqui for maior, usa o código de /tv-app/ (apps-tv/comum deste servidor),
// sem reinstalar nada na TV. Sem rede, ou se o código novo não carregar, a TV fica com a versão embutida.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const COMUM = path.join(RAIZ, 'apps-tv', 'comum');
const NUCLEO = path.join(COMUM, 'js', 'nucleo.js');

let memo = { mtime: 0, versao: null };
/** A versão do app de TV deste servidor (a VERSAO do apps-tv/comum/js/nucleo.js). null se não der para ler. */
export function versaoTv() {
  try {
    const m = fs.statSync(NUCLEO).mtimeMs;
    if (m !== memo.mtime) memo = { mtime: m, versao: (/var VERSAO = '([\d.]+)'/.exec(fs.readFileSync(NUCLEO, 'utf8')) || [])[1] || null };
  } catch { memo = { mtime: 0, versao: null }; }
  return memo.versao;
}

export function mountTvApp(app) {
  // o desenho da prévia (previa.js e previa.css) não fica no repositório: é gerado aqui, como no empacotamento
  {
    try { createRequire(import.meta.url)('../apps-tv/scripts/previa.js').gerar({ seNecessario: true }); } catch (e) { console.warn('[tv-app] prévia não gerada:', e?.message || e); }
  }
  const cors = (_req, res, next) => { res.set('Access-Control-Allow-Origin', '*'); next(); };
  app.get('/tv-app/versao.json', cors, (_req, res) => {
    const versao = versaoTv();
    res.set('Cache-Control', 'no-store');
    if (!versao) return res.status(404).json({ error: 'sem o app de TV neste servidor' });
    res.json({ versao });
  });
  // config-padrao.js é o de cada pacote (o servidor da TV): nunca sai daqui
  app.get('/tv-app/js/config-padrao.js', (_req, res) => res.status(404).end());
  app.use('/tv-app', cors, express.static(COMUM, { index: false, maxAge: 0, etag: true, dotfiles: 'ignore' }));
}
