// Os QUADROS da tela (DIGITAL ISP, 29/11): gadgets que viram uma tabela com título, linhas e destaques — o item "board" que
// o app desenha (contrato §4.1). Um só desenho para quatro gadgets:
//   fuel      preços dos combustíveis (o cliente digita; a API muda pelo sistema do posto)
//   lottery   o último resultado de uma loteria da CAIXA (fonte pública, guardada 15 min)
//   football  tabela ou jogos de um campeonato (placar público da ESPN, guardado 15 min)
//   scale     a balança: produto, peso, preço por quilo e total (o sistema da balança manda a leitura pela API)
// As fontes de fora passam pelo remoteCached (erro: fica o último resultado bom e tenta de novo em 1 min).
import { safeFetch } from './web/net.js';
import { remoteCached, REMOTE } from './fontes-remotas.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

import { LOTERIAS, LIGAS, COMBUSTIVEIS, brl, boardLocal } from '../public/shared/quadros.js';
export { LOTERIAS, LIGAS, COMBUSTIVEIS };
export const QUADRO_KINDS = Object.freeze({ fuel: 'Preços de combustível', lottery: 'Resultado da loteria', football: 'Futebol', scale: 'Balança' });

const LOT = new Map(LOTERIAS.map((l) => [l.key, l.label]));
const LIGA = new Map(LIGAS.map((l) => [l.key, l.label]));
const money = (v) => { const n = Number(String(v ?? '').replace(/\s|R\$/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

/** Os dados de cada quadro, limpos para guardar (400 com a mensagem quando falta algo). */
export function cleanQuadro(kind, d = {}) {
  if (kind === 'fuel') {
    const list = (Array.isArray(d.items) ? d.items : []).filter((x) => line(x?.name, 40));
    if (!list.length || list.length > 10) throw fail(400, 'Combustível: de 1 a 10 combustíveis com o preço.');
    const items = list.map((x) => {
      const price = money(x.price);
      if (!Number.isFinite(price) || price <= 0 || price > 100) throw fail(400, `Combustível: o preço de "${line(x.name, 40)}" (ex.: 5,899).`);
      return { name: line(x.name, 40), price: Math.round(price * 1000) / 1000, ...(x.hl ? { hl: true } : {}) };
    });
    return { title: line(d.title, 60) || 'Preços de hoje', items, note: line(d.note, 80) || 'Preço por litro', ...(d.payment ? { payment: line(d.payment, 60) } : {}) };
  }
  if (kind === 'lottery') {
    if (!LOT.has(d.game)) throw fail(400, 'Loteria: escolha o jogo.');
    return { game: d.game, title: line(d.title, 60) };
  }
  if (kind === 'football') {
    if (!LIGA.has(d.league)) throw fail(400, 'Futebol: escolha o campeonato.');
    const rows = Math.round(Number(d.rows) || 10);
    return { league: d.league, mode: d.mode === 'games' ? 'games' : 'table', rows: Math.min(20, Math.max(4, rows)), title: line(d.title, 60) };
  }
  if (kind === 'scale') {
    return { title: line(d.title, 60) || 'Balança', ...(d.reading ? { reading: cleanReading(d.reading) } : {}) };
  }
  throw fail(400, 'Tipo de quadro inválido.');
}

/** A leitura da balança (o sistema da balança manda pela API): produto, peso em kg, preço do quilo; o total sai daqui. */
export function cleanReading(r = {}, now = Date.now()) {
  const kg = Number(String(r.kg ?? r.peso ?? '').replace(',', '.'));
  const pk = money(r.pricePerKg ?? r.precoKg ?? '');
  if (!Number.isFinite(kg) || kg < 0 || kg > 2000) throw fail(400, 'Balança: o peso em kg (ex.: 0,742).');
  if (!Number.isFinite(pk) || pk < 0 || pk > 100000) throw fail(400, 'Balança: o preço do quilo (ex.: 49,90).');
  return { product: line(r.product ?? r.produto, 60), kg: Math.round(kg * 1000) / 1000, pricePerKg: Math.round(pk * 100) / 100, at: now };
}

/** Busca JSON numa fonte pública (com o cache de 15 min). */
async function jsonFrom(url, fetcher, headers = {}) {
  return remoteCached(url, async (u) => {
    const r = await fetcher(u, { timeout: 8000, redirects: 2, maxBytes: REMOTE.maxBytes, headers: { 'User-Agent': 'Mozilla/5.0 (DIGITAL ISP telas)', Accept: 'application/json', ...headers } });
    if (r.status < 200 || r.status >= 300) throw new Error(`a fonte respondeu ${r.status}`);
    return JSON.parse(r.text());
  });
}

/** O item "board" da tela para o quadro (null quando ainda não há o que mostrar). */
export async function boardOf(id, kind, d, { fetcher = safeFetch, now = Date.now() } = {}) {
  const base = { id, kind: 'board', look: kind };
  if (kind === 'fuel' || kind === 'scale') return boardLocal(id, kind, d);
  if (kind === 'lottery') {
    const j = await jsonFrom(`https://servicebus2.caixa.gov.br/portaldeloterias/api/${d.game}`, fetcher).catch(() => null);
    if (!j || !Array.isArray(j.listaDezenas)) return null;
    const nome = LOT.get(d.game);
    const faixa1 = (j.listaRateioPremio || [])[0];
    const rows = [];
    if (faixa1) rows.push({ c: [faixa1.descricaoFaixa || 'Prêmio principal', faixa1.numeroDeGanhadores ? `${faixa1.numeroDeGanhadores} ganhador(es) · ${brl(faixa1.valorPremio)}` : 'Ninguém acertou'] });
    if (j.valorEstimadoProximoConcurso) rows.push({ c: [`Próximo sorteio${j.dataProximoConcurso ? ` (${j.dataProximoConcurso})` : ''}`, `Estimativa ${brl(j.valorEstimadoProximoConcurso, 0)}`], hl: true });
    return { ...base, title: d.title || nome, sub: `Concurso ${j.numero}${j.dataApuracao ? ` · ${j.dataApuracao}` : ''}${j.acumulado ? ' · ACUMULOU!' : ''}`, balls: j.listaDezenas.slice(0, 20).map(String), ...(Array.isArray(j.listaDezenasSegundoSorteio) && j.listaDezenasSegundoSorteio.length ? { balls2: j.listaDezenasSegundoSorteio.map(String) } : {}), rows, foot: 'Resultado oficial da CAIXA' };
  }
  if (kind === 'football') {
    const liga = LIGA.get(d.league);
    if (d.mode === 'games') {
      const j = await jsonFrom(`https://site.api.espn.com/apis/site/v2/sports/soccer/${d.league}/scoreboard`, fetcher).catch(() => null);
      const evs = (j?.events || []).slice(0, d.rows);
      if (!evs.length) return { ...base, title: d.title || liga, sub: 'Jogos', rows: [{ c: ['Sem jogos nesta rodada', ''] }] };
      const rows = evs.map((e) => {
        const c = e.competitions?.[0] || {};
        const home = c.competitors?.find((x) => x.homeAway === 'home'); const away = c.competitors?.find((x) => x.homeAway === 'away');
        const st = c.status?.type || e.status?.type || {};
        const when = st.state === 'pre' ? new Date(e.date).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : st.state === 'in' ? 'AO VIVO' : 'Fim';
        const placar = st.state === 'pre' ? '×' : `${home?.score ?? 0} × ${away?.score ?? 0}`;
        return { c: [home?.team?.shortDisplayName || home?.team?.displayName || '', placar, away?.team?.shortDisplayName || away?.team?.displayName || '', when], ...(st.state === 'in' ? { hl: true } : {}) };
      });
      return { ...base, title: d.title || liga, sub: 'Jogos da rodada', rows, foot: 'Placar ESPN' };
    }
    const j = await jsonFrom(`https://site.api.espn.com/apis/v2/sports/soccer/${d.league}/standings`, fetcher).catch(() => null);
    const entries = j?.children?.[0]?.standings?.entries || j?.standings?.entries || [];
    if (!entries.length) return j ? boardOf(id, kind, { ...d, mode: 'games' }, { fetcher, now }) : null; // copa (mata-mata): sem tabela, os jogos
    const stat = (e, n) => e.stats?.find((x) => x.name === n)?.value;
    const sorted = [...entries].sort((a, b) => (stat(a, 'rank') ?? 99) - (stat(b, 'rank') ?? 99)).slice(0, d.rows);
    return { ...base, title: d.title || liga, sub: 'Classificação', head: ['#', 'Time', 'P', 'J', 'SG'],
      rows: sorted.map((e, i) => ({ c: [String(stat(e, 'rank') ?? i + 1), e.team?.shortDisplayName || e.team?.displayName || '', String(stat(e, 'points') ?? 0), String(stat(e, 'gamesPlayed') ?? 0), String(stat(e, 'pointDifferential') ?? 0)], ...(i < 4 ? { hl: true } : {}) })), foot: 'Fonte: ESPN' };
  }
  void now;
  return null;
}
