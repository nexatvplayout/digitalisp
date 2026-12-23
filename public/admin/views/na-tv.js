// "NA TV AGORA" (09/12): o controle do dia a dia de cada tela, no topo do Início, pensado para o celular e para quem não
// conhece o sistema. Uma tela por vez, com botões grandes:
//   - o layout da tela (trocar por outro, na hora: a programação própria da tela, a mesma da aba Telas)
//   - as fotos e os vídeos da playlist principal da tela (ver, tirar e pôr mais, pela câmera ou pela galeria)
//   - a rádio de fundo (ligar, desligar e trocar; nos layouts sem vídeo e sem HDMI; vale para as telas desse layout)
//   - o vídeo ao vivo (o canal cadastrado ou um link do YouTube; nos layouts com a zona de vídeo)
// Rotas (as mesmas das outras telas): /api/tvcorp/schedules, /api/tvcorp/playlists/:id(/items), /api/tvcorp/layouts/:id/radio,
// /api/radios, /api/hls, /api/hls/telas, /api/hls/tela/:id.
import { el, guard, toast, tapi, tupload, tblob, put, opt, note, btn, D, statusOf, STATUS } from './tvcorp-base.js';
import { api } from '../lib.js';
import { icone } from '../casca.js';
import { enviarArquivos } from './tvcorp-midias.js';
import { novoCanalYoutube } from './tvcorp-youtube.js';
import { TVC_PLAYLIST_ZONES } from '../../shared/tvcorp-tipos.js';

const TELA_KEY = 'disp.natv.tela';
const RADIO_KEY = (layoutId) => `disp.natv.radio.${layoutId}`; // a última rádio do layout (para o Ligar voltar nela)

/** A programação desta tela: a própria (a da aba Telas) ou a primeira grade que a alcança; e o layout dela. */
function daTela(d) {
  const data = D();
  const nome = `Tela ${d.name}`;
  const scs = data.schedules || [];
  const proprias = scs.filter((g) => g.scope?.kind === 'devices' && (g.scope.devices || []).length === 1 && Number(g.scope.devices[0]) === d.id && g.name === nome).sort((a, b) => b.id - a.id);
  const minha = proprias[0] || null;
  const grade = minha || scs.find((g) => g.scope?.kind === 'devices' && (g.scope.devices || []).map(Number).includes(d.id)) || null;
  const layout = grade ? (data.layouts || []).find((l) => l.id === grade.layoutId) || null : null;
  return { nome, minha, copias: proprias.slice(1), grade, layout };
}

/** A zona de playlist principal do layout: a "main", senão a maior. */
function zonaPrincipal(l) {
  const zs = (l?.zones || []).filter((z) => TVC_PLAYLIST_ZONES.includes(z.kind));
  return zs.find((z) => z.id === 'main') || zs.sort((a, b) => b.w * b.h - a.w * a.h)[0] || null;
}

/** As playlists das zonas para um layout: a que a tela já usava na mesma zona, a do layout ou a primeira da empresa. */
function playlistsPara(l, antes = {}) {
  const pls = D().playlists || [];
  const out = {};
  for (const z of (l?.zones || []).filter((x) => TVC_PLAYLIST_ZONES.includes(x.kind))) {
    const id = antes[z.id] ?? z.playlist ?? pls[0]?.id ?? null;
    if (id != null) out[z.id] = id;
  }
  return out;
}

/** Os itens da playlist no formato que o PUT aceita (a lista inteira volta, como na aba Playlists). */
const itensParaSalvar = (items) => (items || []).map(({ refKind, refId, params, seconds, days, timeFrom, timeTo, validFrom, validTo }) => ({
  refKind, refId, params: params || {}, seconds: Number(seconds) || 12, days: days || '', timeFrom: timeFrom ?? null, timeTo: timeTo ?? null, validFrom: validFrom || null, validTo: validTo || null }));

export async function paintNaTv(box, { aoMudar = null } = {}) {
  const data = D();
  const telas = data.devices || [];
  if (!telas.length) { put(box, el('div', { class: 'card nt-card' }, el('h3', { text: 'Na TV agora' }), note('Nenhuma tela cadastrada ainda. Toque em "Telas" no menu para ligar a primeira TV.'))); return; }
  const guardada = Number(localStorage.getItem(TELA_KEY));
  let d = telas.find((t) => t.id === guardada) || telas[0];
  const repintar = () => paintNaTv(box, { aoMudar });
  const recarregar = async () => { await aoMudar?.(); };

  const escolheTela = el('select', { class: 'nt-tela', 'aria-label': 'Qual tela', onchange: () => { localStorage.setItem(TELA_KEY, escolheTela.value); repintar(); } },
    ...telas.map((t) => opt(t.id, t.name, t.id === d.id)));
  const info = daTela(d);
  const l = info.layout;
  const temVideo = (l?.zones || []).some((z) => z.kind === 'video');
  const temHdmi = (l?.zones || []).some((z) => z.kind === 'hdmi');

  /* ---- o layout */
  const layouts = data.layouts || [];
  const selLayout = el('select', { 'aria-label': 'Layout desta tela' }, opt('', 'Escolha o layout', !l), ...layouts.map((x) => opt(x.id, x.name, l?.id === x.id)));
  const trocarLayout = guard(async () => {
    const novo = layouts.find((x) => x.id === Number(selLayout.value));
    if (!novo) { toast('Escolha o layout.', true); return; }
    const body = { name: info.nome, layoutId: novo.id, zonePlaylists: playlistsPara(novo, info.grade?.zonePlaylists || {}), scope: { kind: 'devices', devices: [d.id] }, days: [], timeFrom: 0, timeTo: 1440, priority: 0 };
    if (info.minha) await tapi(`/api/tvcorp/schedules/${info.minha.id}`, { method: 'PATCH', body });
    else await tapi('/api/tvcorp/schedules', { method: 'POST', body });
    for (const c of info.copias) await tapi(`/api/tvcorp/schedules/${c.id}`, { method: 'DELETE' }).catch(() => {});
    toast(`Layout trocado para "${novo.name}". A TV muda em até 30 s.`);
    await recarregar();
  });

  /* ---- as fotos e os vídeos (a playlist principal da tela) */
  const zp = zonaPrincipal(l);
  const plId = zp ? (info.grade?.zonePlaylists?.[zp.id] ?? zp.playlist ?? null) : null;
  const conteudo = el('div', { class: 'nt-midias' }, note('Carregando…'));
  const arquivo = el('input', { type: 'file', accept: 'image/*,video/*', multiple: true, hidden: true, 'aria-label': 'Escolher fotos ou vídeos' });
  const pintarConteudo = async () => {
    if (!plId) { put(conteudo, note(l ? 'Este layout não tem lista de fotos. Escolha um layout com playlist.' : 'Escolha um layout para esta tela.')); return; }
    const [pl, mr] = await Promise.all([tapi(`/api/tvcorp/playlists/${plId}`).catch(() => null), tapi('/api/tvcorp/media').catch(() => null)]);
    const itens = pl?.items || [];
    const media = new Map((mr?.media || (Array.isArray(mr) ? mr : [])).map((m) => [m.id, m]));
    const tirar = (i) => guard(async () => {
      if (!confirm('Tirar este item da TV? (ele continua guardado nas mídias)')) return;
      const lista = itensParaSalvar(itens).filter((_x, j) => j !== i);
      await tapi(`/api/tvcorp/playlists/${plId}/items`, { method: 'PUT', body: { items: lista } });
      toast('Tirado da TV. As telas mudam em segundos.');
      await pintarConteudo();
    });
    put(conteudo,
      el('p', { class: 'nt-sub', text: `${pl?.name || 'Playlist'} · ${itens.length} ${itens.length === 1 ? 'item' : 'itens'}` }),
      itens.length ? el('div', { class: 'nt-grade' }, ...itens.map((it, i) => {
        const m = it.refKind === 'media' ? media.get(it.refId) : null;
        const mini = el('div', { class: 'nt-mini' }, el('span', { text: m?.kind === 'video' ? '🎬' : m?.kind === 'slide' ? '📝' : m ? '🖼️' : '📄' }));
        if (m?.kind === 'image') tblob(`/api/tvcorp/media/${m.id}/file`).then((u) => { if (u) put(mini, el('img', { src: u, alt: '' })); }, () => {});
        return el('div', { class: 'nt-item' }, mini, el('small', { text: m?.title || it.title || 'Item' }),
          el('button', { type: 'button', class: 'nt-x', 'aria-label': 'Tirar da TV', text: '✕', onclick: tirar(i) }));
      })) : note('Nada nesta lista ainda.'),
      btn('Pôr foto ou vídeo', () => arquivo.click(), 'primary nt-grande'));
  };
  arquivo.addEventListener('change', guard(async () => {
    const fl = [...(arquivo.files || [])]; arquivo.value = '';
    if (!fl.length || !plId) return;
    toast('Enviando…');
    const criadas = await enviarArquivos(fl, null);
    if (!criadas.length) return;
    const pl = await tapi(`/api/tvcorp/playlists/${plId}`);
    const lista = itensParaSalvar(pl?.items);
    for (const m of criadas) if (m?.id && !lista.some((x) => x.refKind === 'media' && x.refId === m.id)) lista.push({ refKind: 'media', refId: m.id, params: {}, seconds: Number(m.seconds) || 12, days: '', timeFrom: null, timeTo: null, validFrom: null, validTo: null });
    await tapi(`/api/tvcorp/playlists/${plId}/items`, { method: 'PUT', body: { items: lista } });
    toast(criadas.length > 1 ? `${criadas.length} itens na TV. As telas trocam em segundos.` : 'Na TV! As telas trocam em segundos.');
    await recarregar();
  }));

  /* ---- a rádio (layouts sem vídeo e sem HDMI) */
  const radio = el('div', { class: 'nt-radio' });
  const pintarRadio = async () => {
    if (!l) { put(radio, note('Escolha um layout para esta tela.')); return; }
    if (temVideo || temHdmi) { put(radio, note(temHdmi ? 'Este layout usa o som da entrada HDMI da TV.' : 'Este layout tem vídeo ao vivo: o som vem dele.')); return; }
    const r = await tapi(`/api/tvcorp/layouts/${l.id}/radio`).catch(() => null);
    const atual = r?.station || null;
    const busca = el('input', { type: 'search', placeholder: 'Procure: nome, cidade ou estilo (sertanejo, gospel…)', 'aria-label': 'Procurar rádio' });
    const achadas = el('div', { class: 'nt-radios' });
    let lista = null; let t = null;
    const sem = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const tocar = (id, nome) => guard(async () => {
      await tapi(`/api/tvcorp/layouts/${l.id}/radio`, { method: 'PUT', body: { station: id } });
      localStorage.setItem(RADIO_KEY(l.id), id);
      toast(`Tocando ${nome}. A TV muda em segundos.`);
      await pintarRadio();
    });
    busca.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => {
      lista ||= (await api('/api/radios').catch(() => ({})))?.stations || [];
      const q = sem(busca.value.trim());
      if (q.length < 2) { put(achadas); return; }
      const ok = lista.filter((s) => s.https && (sem(s.n).includes(q) || sem(s.uf).includes(q) || (s.g || []).some((g) => g.includes(q)))).slice(0, 20);
      put(achadas, ...(ok.length ? ok.map((s) => el('button', { type: 'button', class: 'nt-radio-op', onclick: tocar(s.id, s.n) }, el('span', { text: s.n }), el('small', { text: s.uf || '' })))
        : [note('Nenhuma rádio com esse nome.')]));
    }, 250); });
    // os áudios próprios da empresa (MP3, M4A, OGG ou WAV, até 30 MB): tocam de fundo no lugar da rádio, repetindo (09/12)
    const meus = (await tapi('/api/audios').catch(() => null))?.audios || [];
    const listas = (await tapi('/api/audio-listas').catch(() => null))?.listas || [];
    const arqAudio = el('input', { type: 'file', accept: 'audio/*', hidden: true, 'aria-label': 'Escolher um áudio' });
    arqAudio.addEventListener('change', guard(async () => {
      const f = arqAudio.files?.[0]; arqAudio.value = '';
      if (!f) return;
      if (f.size > 30 * 1024 * 1024) { toast('O áudio passa de 30 MB.', true); return; }
      toast('Enviando o áudio…');
      const nome = f.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80);
      const a = await tupload(`/api/audios?nome=${encodeURIComponent(nome)}`, f, { type: f.type || 'application/octet-stream' });
      if (a?.station) await tocar(a.station, a.nome)();
    }));
    const apagarAudio = (a) => guard(async () => {
      if (!confirm(`Apagar o áudio "${a.nome}"? Os layouts que tocam ele ficam sem som de fundo.`)) return;
      await tapi(`/api/audios/${a.id}`, { method: 'DELETE' });
      toast('Áudio apagado.'); await pintarRadio();
    });
    const ultima = localStorage.getItem(RADIO_KEY(l.id));
    put(radio,
      el('p', { class: 'nt-sub', text: atual ? `Tocando: ${atual.audio ? '🎵 ' : ''}${atual.n}` : 'Som de fundo desligado' }),
      el('div', { class: 'nt-botoes' },
        atual ? btn('Desligar o som', guard(async () => {
          localStorage.setItem(RADIO_KEY(l.id), atual.id);
          await tapi(`/api/tvcorp/layouts/${l.id}/radio`, { method: 'PUT', body: { station: null } });
          toast('Som de fundo desligado.'); await pintarRadio();
        }), 'nt-grande') : ultima ? btn('Ligar o som', tocar(ultima, 'o som'), 'primary nt-grande') : null),
      el('p', { class: 'nt-sub', text: 'Listas de músicas' }),
      listas.length ? el('div', { class: 'nt-radios' }, ...listas.map((x) => el('button', { type: 'button', class: 'nt-radio-op', onclick: tocar(x.station, x.nome) },
        el('span', { text: x.nome }), el('small', { text: atual?.id === x.station ? 'tocando' : `${x.itens.length} música(s)` }))))
        : note('Nenhuma lista ainda. Monte uma em "Som e spots" (várias músicas em sequência).', 'small'),
      el('a', { href: '#tvcorp/som', class: 'btn nt-grande', text: '📢 Listas de músicas e spots' }),
      el('p', { class: 'nt-sub', text: 'Meus áudios' }),
      meus.length ? el('div', { class: 'nt-radios' }, ...meus.map((a) => el('div', { class: 'nt-audio' },
        el('button', { type: 'button', class: 'nt-radio-op', onclick: tocar(a.station, a.nome) }, el('span', { text: a.nome }), el('small', { text: atual?.id === a.station ? 'tocando' : 'tocar' })),
        el('button', { type: 'button', class: 'nt-x nt-x-audio', 'aria-label': `Apagar ${a.nome}`, text: '✕', onclick: apagarAudio(a) }))))
        : note('Nenhum áudio ainda. Envie uma música ou locução (MP3) para tocar de fundo.', 'small'),
      btn('Enviar um áudio (MP3)', () => arqAudio.click(), 'nt-grande'), arqAudio,
      el('p', { class: 'nt-sub', text: '📻 Rádios' }),
      busca, achadas,
      note('O som vale para todas as telas com este layout e sai na TV. O áudio próprio repete sem parar.', 'small'));
  };

  /* ---- o vídeo ao vivo (layouts com a zona de vídeo) */
  const video = el('div', { class: 'nt-video' });
  const pintarVideo = async () => {
    const [canais, mapa] = await Promise.all([api('/api/hls').catch(() => []), api('/api/hls/telas').catch(() => ({}))]);
    const atual = mapa?.[d.id] ?? null;
    const ativos = (Array.isArray(canais) ? canais : []).filter((c) => c.ativo);
    const salvar = async (hid) => { await api(`/api/hls/tela/${d.id}`, { method: 'PUT', body: { hlsId: hid } }); toast('Vídeo trocado. A TV muda em segundos.'); await pintarVideo(); };
    const sel = el('select', { 'aria-label': 'Canal ou vídeo desta tela', onchange: guard(async () => salvar(sel.value ? Number(sel.value) : null)) },
      opt('', 'O canal da unidade (ou nenhum)', atual == null), ...ativos.map((c) => opt(c.id, c.name || c.nome || `Canal ${c.id}`, Number(atual) === c.id)));
    put(video, sel, btn('▶ Colar link do YouTube', guard(async () => { const c = await novoCanalYoutube(); if (c) await salvar(c.id); }), 'nt-grande'));
  };

  /* ---- a fonte e o canal da TV (layouts com a zona HDMI/TV): o comando vai para a TV e ela responde onde ficou */
  const tvd = el('div', { class: 'nt-tvd' });
  const resposta = el('p', { class: 'nt-sub', text: 'Troque a entrada HDMI ou o canal da antena daqui do celular.' });
  const zh = (l?.zones || []).find((z) => z.kind === 'hdmi');
  const fixa = zh?.source === 'tv' ? `O layout fixa a TV digital${zh.tvChannel ? ` no canal ${zh.tvChannel}` : ''}.` : zh?.input ? `O layout fixa a entrada HDMI ${zh.input}: para trocar daqui, tire a entrada fixa do layout.` : null;
  const mandar = (tipo) => guard(async () => {
    const r = await tapi(`/api/tvcorp/rede/devices/${d.id}/commands`, { method: 'POST', body: { type: tipo } });
    resposta.textContent = 'Enviado. A TV troca quando receber (em até 1 minuto)…';
    let n = 0;
    const ver = async () => {
      const c = await tapi(`/api/tvcorp/rede/devices/${d.id}/commands/${r.id}`).catch(() => null);
      if (c?.feito) { resposta.textContent = c.ok ? `Pronto: a TV está em ${c.detalhe || 'o que você escolheu'}.` : `A TV não trocou: ${c.detalhe || 'sem resposta'}.`; return; }
      if (++n < 40 && box.isConnected) setTimeout(ver, 3000); else if (!c?.feito) resposta.textContent = 'A TV ainda não respondeu. Veja se ela está ligada e no ar.';
    };
    setTimeout(ver, 3000);
  });
  const mandarCanal = (alvo) => mandar(`tv-canal:${alvo}`);
  const numero = el('input', { type: 'text', inputmode: 'decimal', maxlength: '8', placeholder: 'Número do canal (ex.: 7.1)', 'aria-label': 'Número do canal' });
  put(tvd, resposta, fixa ? note(fixa, 'small') : null,
    el('p', { class: 'nt-sub', text: 'Fonte' }),
    el('div', { class: 'nt-botoes nt-fontes' }, ...[1, 2, 3, 4].map((n) => btn(`HDMI ${n}`, mandar(`tv-fonte:${n}`), 'nt-grande')), btn('TV digital', mandar('tv-fonte:tv'), 'nt-grande')),
    el('p', { class: 'nt-sub', text: 'Canal da TV digital' }),
    el('div', { class: 'nt-botoes nt-dois' }, btn('◀ Canal anterior', mandarCanal('-1'), 'nt-grande'), btn('Canal seguinte ▶', mandarCanal('+1'), 'nt-grande')),
    numero, btn('Ir para este canal', guard(async () => {
      const v = numero.value.trim().replace(',', '.').replace('-', '.');
      if (!/^\d{1,4}(\.\d{1,3})?$/.test(v)) { toast('Digite o número do canal, como 7 ou 7.1.', true); return; }
      await mandarCanal(v)();
    }), 'primary nt-grande'));

  put(box, el('div', { class: 'card nt-card' },
    el('div', { class: 'nt-topo' }, el('h3', { text: 'Na TV agora' }), telas.length > 1 ? escolheTela : el('b', { text: d.name })),
    el('p', { class: `nt-status st-${statusOf(d)}`, text: `${STATUS[statusOf(d)] || ''}${l ? ` · ${l.name}` : ' · sem layout'}` }),
    el('details', { class: 'nt-sec', open: true }, el('summary', {}, icone('conteudo'), 'Fotos e vídeos nesta tela'), conteudo, arquivo),
    el('details', { class: 'nt-sec' }, el('summary', {}, icone('layout'), 'Trocar o layout'), selLayout, btn('Trocar o layout', trocarLayout, 'primary nt-grande')),
    !temVideo && !temHdmi ? el('details', { class: 'nt-sec' }, el('summary', {}, icone('som'), 'Som de fundo (rádio ou áudio)'), radio) : null,
    temVideo ? el('details', { class: 'nt-sec' }, el('summary', {}, icone('video'), 'Vídeo ao vivo / YouTube'), video) : null,
    temHdmi ? el('details', { class: 'nt-sec' }, el('summary', {}, icone('hdmi'), 'Entrada HDMI e canal da TV'), tvd) : null));
  pintarConteudo();
  if (!temVideo && !temHdmi) pintarRadio();
  if (temVideo) pintarVideo();
}
