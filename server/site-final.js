// O site de vendas ao CLIENTE FINAL (site-final/): a empresa que quer a TV corporativa na loja, clínica, restaurante...
// Fica num endereço próprio (SITE_FINAL_HOSTS, server/config.js): nesses Hosts, a raiz e os arquivos do site-final/ vêm
// antes do site das revendas (site/). O que não existe no site-final/ (as fotos em /img, os ícones, /admin, /api) segue
// igual para todos os Hosts. Prévia sem o domínio: /cliente-final/ no endereço atual, fora das buscas (noindex).
import express from 'express';
import path from 'node:path';
import { config } from './config.js';

export const SITE_FINAL_DIR = path.join(config.root, 'site-final');
export const PREVIA = '/cliente-final';

/** O Host (sem porta, minúsculo) é um endereço do site do cliente final? */
export function ehHostDoSiteFinal(host, hosts = config.siteFinalHosts) {
  const h = String(host || '').trim().toLowerCase().replace(/\.$/, '');
  return !!h && hosts.includes(h);
}

/**
 * Monta o site do cliente final no app. Chame ANTES do express.static do site/ (e depois das rotas do painel e da API,
 * que continuam valendo em qualquer Host).
 */
export function montarSiteFinal(app, { dir = SITE_FINAL_DIR, hosts = config.siteFinalHosts, maxAge = 0 } = {}) {
  const estatico = express.static(dir, { maxAge, index: 'index.html' });
  // o LEIAME.md (as notas do dono) nunca sai pela web
  const servir = (req, res, next) => (/\.md$/i.test(req.path) ? res.status(404).type('text/plain').send('não encontrado') : estatico(req, res, next));
  if (hosts.length) app.use((req, res, next) => (ehHostDoSiteFinal(req.hostname, hosts) ? servir(req, res, next) : next()));
  app.use(PREVIA, (_req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); }, servir);
}
