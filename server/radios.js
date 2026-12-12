// DIGITAL ISP · rádios do Brasil como som de fundo dos layouts sem o vídeo do canal (loja, recepção, academia).
// A lista (server/radios-br.json, ~1.200 rádios) veio do NEXA Broadcast e é gerada a partir do Radio Browser
// (https://www.radio-browser.info), base comunitária e aberta: o stream e o nome apontam para os servidores das próprias
// rádios; nada de áudio de terceiros passa por aqui.
//
// GET /api/radios                     a lista compacta para o painel escolher (gêneros, estados e rádios)
// GET /api/tvcorp/layouts/:id/radio   a rádio de fundo do layout ({ station } ou { station: null })
// PUT /api/tvcorp/layouts/:id/radio   { station: id | null, volume? 10-100 } (só layout sem zona de vídeo)
// audioOf(tenantId, layoutId) -> o bloco layout.audio do JSON da tela, ou null
// 11/12: as LISTAS DE MÚSICAS (isp_audio_lista): vários áudios próprios em sequência, repetindo (station "lista:<id>").
//   GET/POST /api/audio-listas, PUT/DELETE /api/audio-listas/:id. Na tela: layout.audio com tracks [{ url, name }] (o app
//   antigo toca só a primeira, repetindo). faixaDe(tenantId, audioId) -> { url, name } (os spots usam, server/spots.js).
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';

export const RADIOS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'radios-br.json');
let LIST = null;
function list() {
  if (LIST) return LIST;
  try {
    const j = JSON.parse(fs.readFileSync(RADIOS_FILE, 'utf8'));
    LIST = { genres: j.genres || [], states: j.states || [], stations: j.stations || [], source: j.source || '', updatedAt: j.updatedAt || null };
  } catch { LIST = { genres: [], states: [], stations: [], source: '', updatedAt: null }; }
  LIST.byId = new Map(LIST.stations.map((s) => [String(s.id), s]));
  return LIST;
}
export const stationOf = (id) => list().byId.get(String(id)) || null;

const byLayout = new Map(); // layoutId -> { tenantId, station, volume }
// 09/12: os áudios próprios da empresa (isp_audio): id -> { tenantId, nome, file }. No layout, station = "audio:<id>"
const audios = new Map();
let arquivosDeAudio = () => null; // o armazenamento (graphics/, prefixo tvcaudio-), dado por mountRadios
export const AUDIO_MAX = 30 * 1024 * 1024;
const AUDIO_RE = /^audio:(\d{1,12})$/;
const LISTA_RE = /^lista:(\d{1,12})$/;
const listas = new Map(); // id -> { tenantId, nome, itens: [ids de áudio], aleatorio }
export const LISTA_MAX = Object.freeze({ porEmpresa: 50, faixas: 200 });
const jsonOu = (t, fb) => { try { const v = JSON.parse(t); return v ?? fb; } catch { return fb; } };
export async function loadRadios() {
  byLayout.clear();
  audios.clear();
  listas.clear();
  for (const l of await db.all('SELECT id, tenant_id, nome, itens, aleatorio FROM isp_audio_lista').catch(() => [])) listas.set(Number(l.id), { tenantId: Number(l.tenant_id), nome: l.nome, itens: jsonOu(l.itens, []).map(Number), aleatorio: Boolean(Number(l.aleatorio)) });
  for (const a of await db.all('SELECT id, tenant_id, nome, file FROM isp_audio').catch(() => [])) audios.set(Number(a.id), { tenantId: Number(a.tenant_id), nome: a.nome, file: a.file });
  for (const r of await db.all('SELECT layout_id, tenant_id, station, volume FROM isp_layout_radio')) byLayout.set(Number(r.layout_id), { tenantId: Number(r.tenant_id), station: String(r.station), volume: Number(r.volume) || 100 });
}

/** O áudio próprio da empresa como faixa para a tela: { url, name } (ou null: sumiu, é de outra empresa, sem armazenamento). */
export function faixaDe(tenantId, audioId) {
  const a = audios.get(Number(audioId));
  const url = a && a.tenantId === Number(tenantId) ? arquivosDeAudio()?.url(a.file) : null;
  return url ? { url, name: a.nome } : null;
}
/** O áudio é desta empresa? */
export const audioDaEmpresa = (tenantId, audioId) => audios.get(Number(audioId))?.tenantId === Number(tenantId);

/** O bloco de áudio do layout para a tela: a rádio de fundo, se o layout tem uma (e ela ainda está na lista). */
export function audioOf(tenantId, layoutId) {
  const r = byLayout.get(Number(layoutId));
  if (!r || r.tenantId !== Number(tenantId)) return null;
  // a lista de músicas (11/12): as faixas em sequência, repetindo; url = a primeira (o app antigo toca só ela, em loop)
  const ml = LISTA_RE.exec(r.station);
  if (ml) {
    const l = listas.get(Number(ml[1]));
    if (!l || l.tenantId !== Number(tenantId)) return null;
    const tracks = l.itens.map((id) => faixaDe(tenantId, id)).filter(Boolean);
    if (!tracks.length) return null;
    return { kind: 'radio', id: r.station, name: l.nome, url: tracks[0].url, codec: 'arquivo', bitrate: null, volume: r.volume, loop: true, tracks, ...(l.aleatorio ? { shuffle: true } : {}) };
  }
  // o áudio próprio: o endereço do arquivo, como uma rádio que repete (loop; o app antigo reconecta quando termina)
  const ma = AUDIO_RE.exec(r.station);
  if (ma) {
    const a = audios.get(Number(ma[1]));
    const url = a && a.tenantId === Number(tenantId) ? arquivosDeAudio()?.url(a.file) : null;
    return url ? { kind: 'radio', id: r.station, name: a.nome, url, codec: 'arquivo', bitrate: null, volume: r.volume, loop: true } : null;
  }
  const s = stationOf(r.station);
  if (!s?.u) return null;
  return { kind: 'radio', id: String(s.id), name: s.n, url: s.u, codec: s.k || null, bitrate: s.b || null, volume: r.volume };
}

const fail = (status, message) => Object.assign(new Error(message), { status });

/** O arquivo é um áudio que as TVs tocam? (MP3, M4A/AAC, OGG, WAV) -> a extensão, ou null. */
export function tipoDeAudio(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  if (b.slice(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3'; // MP3 (e o AAC cru, que também começa assim)
  if (b.slice(4, 8).toString('latin1') === 'ftyp') return 'm4a';
  if (b.slice(0, 4).toString('latin1') === 'OggS') return 'ogg';
  if (b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WAVE') return 'wav';
  return null;
}

export function mountRadios(app, { needs, signedIn, ah, onChange = () => {}, arquivos = null }) {
  const M = needs('tvcorp.manage');
  if (arquivos) arquivosDeAudio = arquivos;
  const limpo = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

  /* ---- os áudios próprios (09/12): a lista, enviar (o arquivo cru no corpo, ?nome=) e apagar */
  app.get('/api/audios', M, (req, res) => {
    const lista = [...audios.entries()].filter(([, a]) => a.tenantId === Number(req.tenantId)).map(([id, a]) => ({ id, nome: a.nome, station: `audio:${id}`, url: arquivosDeAudio()?.url(a.file) || null }));
    res.set('Cache-Control', 'no-store').json({ audios: lista.sort((a, b) => b.id - a.id) });
  });
  app.post('/api/audios', M, express.raw({ type: () => true, limit: AUDIO_MAX }), ah(async (req, res) => {
    const st = arquivosDeAudio();
    if (!st) throw fail(503, 'O envio de áudio não está disponível neste servidor.');
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    const ext = tipoDeAudio(buf);
    if (!ext) throw fail(400, 'Envie um áudio em MP3, M4A, OGG ou WAV.');
    if (Number((await db.get('SELECT COUNT(*) AS n FROM isp_audio WHERE tenant_id = ?', [req.tenantId]))?.n) >= 100) throw fail(409, 'A empresa já tem 100 áudios: apague os que não usa.');
    const nome = limpo(req.query.nome, 80) || 'Meu áudio';
    const file = `tvcaudio-${randomUUID()}.${ext}`;
    await fs.promises.mkdir(st.dir, { recursive: true });
    await fs.promises.writeFile(path.join(st.dir, file), buf);
    try { await st.put(file); } catch { await fs.promises.rm(path.join(st.dir, file), { force: true }).catch(() => {}); throw fail(502, 'Não foi possível guardar o áudio agora. Tente de novo.'); }
    const id = Number(await db.insert('INSERT INTO isp_audio(tenant_id, nome, file, bytes, created_at) VALUES(?,?,?,?,?)', [req.tenantId, nome, file, buf.length, Date.now()]));
    audios.set(id, { tenantId: Number(req.tenantId), nome, file });
    res.locals.audit = `áudio próprio enviado: ${nome} (${Math.round(buf.length / 1024)} KB)`;
    res.status(201).json({ id, nome, station: `audio:${id}` });
  }));
  app.delete('/api/audios/:id', M, ah(async (req, res) => {
    const id = Number(req.params.id);
    const a = audios.get(id);
    if (!a || a.tenantId !== Number(req.tenantId)) throw fail(404, 'Áudio não encontrado.');
    // os layouts que tocavam este áudio ficam sem som de fundo
    await db.run('DELETE FROM isp_layout_radio WHERE tenant_id = ? AND station = ?', [req.tenantId, `audio:${id}`]);
    for (const [lid, r] of byLayout) if (r.station === `audio:${id}`) byLayout.delete(lid);
    // e sai das listas de músicas (a lista que fica vazia continua, sem tocar)
    for (const [lid, l] of listas) {
      if (l.tenantId !== Number(req.tenantId) || !l.itens.includes(id)) continue;
      l.itens = l.itens.filter((x) => x !== id);
      await db.run('UPDATE isp_audio_lista SET itens = ? WHERE id = ?', [JSON.stringify(l.itens), lid]);
    }
    await db.run('DELETE FROM isp_audio WHERE id = ? AND tenant_id = ?', [id, req.tenantId]);
    audios.delete(id);
    await arquivosDeAudio()?.remove(a.file).catch(() => {});
    onChange(req.tenantId);
    res.locals.audit = `áudio próprio apagado: ${a.nome}`;
    res.json({ ok: true });
  }));
  /* ---- as listas de músicas (11/12): vários áudios próprios em sequência como som de fundo */
  const listaDto = (id, l) => ({ id, nome: l.nome, itens: l.itens.filter((x) => audios.get(x)?.tenantId === l.tenantId), aleatorio: l.aleatorio, station: `lista:${id}` });
  const limparLista = (b, tenantId) => {
    const nome = limpo(b?.nome, 80);
    if (!nome) throw fail(400, 'Dê um nome à lista (ex.: Músicas da loja).');
    const itens = [...new Set((Array.isArray(b?.itens) ? b.itens : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (itens.length > LISTA_MAX.faixas) throw fail(400, `No máximo ${LISTA_MAX.faixas} músicas por lista.`);
    if (itens.some((x) => audios.get(x)?.tenantId !== Number(tenantId))) throw fail(400, 'Um dos áudios não foi encontrado.');
    return { nome, itens, aleatorio: Boolean(b?.aleatorio) };
  };
  const minhaLista = (req) => {
    const id = Number(req.params.id); const l = listas.get(id);
    if (!l || l.tenantId !== Number(req.tenantId)) throw fail(404, 'Lista não encontrada.');
    return [id, l];
  };
  app.get('/api/audio-listas', M, (req, res) => {
    const out = [...listas.entries()].filter(([, l]) => l.tenantId === Number(req.tenantId)).map(([id, l]) => listaDto(id, l));
    res.set('Cache-Control', 'no-store').json({ listas: out.sort((a, b) => b.id - a.id) });
  });
  app.post('/api/audio-listas', M, ah(async (req, res) => {
    const v = limparLista(req.body, req.tenantId);
    if ([...listas.values()].filter((l) => l.tenantId === Number(req.tenantId)).length >= LISTA_MAX.porEmpresa) throw fail(409, `A empresa já tem ${LISTA_MAX.porEmpresa} listas: apague as que não usa.`);
    const id = Number(await db.insert('INSERT INTO isp_audio_lista(tenant_id, nome, itens, aleatorio, created_at) VALUES(?,?,?,?,?)', [req.tenantId, v.nome, JSON.stringify(v.itens), v.aleatorio ? 1 : 0, Date.now()]));
    listas.set(id, { tenantId: Number(req.tenantId), ...v });
    res.locals.audit = `lista de músicas criada: ${v.nome} (${v.itens.length})`;
    res.status(201).json(listaDto(id, listas.get(id)));
  }));
  app.put('/api/audio-listas/:id', M, ah(async (req, res) => {
    const [id] = minhaLista(req);
    const v = limparLista(req.body, req.tenantId);
    await db.run('UPDATE isp_audio_lista SET nome = ?, itens = ?, aleatorio = ? WHERE id = ? AND tenant_id = ?', [v.nome, JSON.stringify(v.itens), v.aleatorio ? 1 : 0, id, req.tenantId]);
    listas.set(id, { tenantId: Number(req.tenantId), ...v });
    onChange(req.tenantId);
    res.locals.audit = `lista de músicas alterada: ${v.nome} (${v.itens.length})`;
    res.json(listaDto(id, listas.get(id)));
  }));
  app.delete('/api/audio-listas/:id', M, ah(async (req, res) => {
    const [id, l] = minhaLista(req);
    await db.run('DELETE FROM isp_layout_radio WHERE tenant_id = ? AND station = ?', [req.tenantId, `lista:${id}`]);
    for (const [lid, r] of byLayout) if (r.station === `lista:${id}`) byLayout.delete(lid);
    await db.run('DELETE FROM isp_audio_lista WHERE id = ? AND tenant_id = ?', [id, req.tenantId]);
    listas.delete(id);
    onChange(req.tenantId);
    res.locals.audit = `lista de músicas apagada: ${l.nome}`;
    res.json({ ok: true });
  }));
  app.get('/api/radios', signedIn, (req, res) => {
    const l = list();
    res.set('Cache-Control', 'private, max-age=3600').json({
      source: l.source, updatedAt: l.updatedAt, genres: l.genres, states: l.states,
      stations: l.stations.map((s) => ({ id: s.id, n: s.n, g: s.g, uf: s.uf || null, k: s.k || null, b: s.b || null, https: /^https:/i.test(s.u || '') ? s.u : null })),
    });
  });
  const ownLayout = async (req) => {
    const id = Number(req.params.id);
    const lay = Number.isInteger(id) ? await db.get('SELECT id, zones FROM tvcorp_layouts WHERE id = ? AND tenant_id = ?', [id, req.tenantId]) : null;
    if (!lay) throw fail(404, 'Layout não encontrado.');
    return lay;
  };
  app.get('/api/tvcorp/layouts/:id/radio', M, ah(async (req, res) => {
    const lay = await ownLayout(req);
    const r = byLayout.get(Number(lay.id));
    const ma = r ? AUDIO_RE.exec(r.station) : null;
    const ml = r ? LISTA_RE.exec(r.station) : null;
    const a = ma ? audios.get(Number(ma[1])) : null;
    const li = ml ? listas.get(Number(ml[1])) : null;
    const s = r && !ma && !ml ? stationOf(r.station) : null;
    res.set('Cache-Control', 'no-store').json({ station: a ? { id: r.station, n: a.nome, audio: true } : li ? { id: r.station, n: li.nome, lista: true } : s ? { id: s.id, n: s.n, g: s.g, uf: s.uf || null } : null, volume: r?.volume ?? 100 });
  }));
  app.put('/api/tvcorp/layouts/:id/radio', M, ah(async (req, res) => {
    const lay = await ownLayout(req);
    const b = req.body || {};
    const station = b.station == null || b.station === '' ? null : String(b.station);
    if (station) {
      const ma = AUDIO_RE.exec(station);
      const ml = LISTA_RE.exec(station);
      if (ml ? listas.get(Number(ml[1]))?.tenantId !== Number(req.tenantId) : ma ? audios.get(Number(ma[1]))?.tenantId !== Number(req.tenantId) : !stationOf(station)) throw fail(400, ml ? 'Lista de músicas não encontrada.' : ma ? 'Áudio não encontrado.' : 'Rádio não encontrada na lista.');
      let zones = []; try { zones = JSON.parse(lay.zones || '[]'); } catch { /* sem zonas */ }
      if (zones.some((z) => z.kind === 'video')) throw fail(400, 'Este layout tem o vídeo do canal ao vivo: a rádio de fundo é para layouts sem vídeo.');
      if (zones.some((z) => z.kind === 'hdmi')) throw fail(400, 'Este layout tem a entrada HDMI da TV, que já traz o som dela: a rádio de fundo é para layouts sem HDMI.');
    }
    const volume = Math.min(100, Math.max(10, Math.round(Number(b.volume) || 100)));
    await db.run('DELETE FROM isp_layout_radio WHERE layout_id = ?', [lay.id]);
    if (station) await db.run('INSERT INTO isp_layout_radio(layout_id, tenant_id, station, volume) VALUES(?,?,?,?)', [lay.id, req.tenantId, station, volume]);
    if (station) byLayout.set(Number(lay.id), { tenantId: Number(req.tenantId), station, volume }); else byLayout.delete(Number(lay.id));
    onChange(req.tenantId);
    res.locals.audit = station ? `som de fundo do layout #${lay.id}: ${stationOf(station)?.n || audios.get(Number(AUDIO_RE.exec(station)?.[1]))?.nome || listas.get(Number(LISTA_RE.exec(station)?.[1]))?.nome || station}` : `rádio de fundo do layout #${lay.id} retirada`;
    res.json({ ok: true });
  }));
}
