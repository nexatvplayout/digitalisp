// Início: a tela do dia a dia do comerciante, pensada para o celular (é a primeira tela no celular). Três atalhos grandes:
// "Trocar preço" (abre o slide de preços, ou a lista deles), "Nova oferta" (o slide de oferta, já preenchido) e "Enviar foto"
// (a câmera ou a galeria). O que é criado aqui já entra na playlist escolhida, para ir às telas sem passar pela tela Playlists.
// Rotas: GET /api/tvcorp/media, GET /api/tvcorp/playlists/:id, PUT /api/tvcorp/playlists/:id/items (a lista inteira).
import { el, guard, toast, tapi, put, opt, note, empty, btn, listOf, D, T, active, counters } from './tvcorp-base.js';
import { slideEditor, enviarArquivos, themeOf } from './tvcorp-midias.js';
import { carregarDados } from './tvcorp.js';
import { slidePreview } from '../../shared/tvcorp-previa.js';
import { paintNaTv } from './na-tv.js';
import { icone } from '../casca.js';

/** Os modelos de slide que têm preço: a tabela, a oferta e o combo. */
const DE_PRECO = ['precos', 'oferta', 'combo'];
const NOME_MODELO = { precos: 'Tabela de preços', oferta: 'Oferta', combo: 'Combo' };
const PLAYLIST_KEY = 'disp.inicio.playlist';

/** Acrescenta a mídia no fim da playlist (a lista inteira volta para o servidor, como na tela Playlists). */
async function porNaPlaylist(plId, media) {
  if (!plId || !media?.id) return false;
  const full = await tapi(`/api/tvcorp/playlists/${plId}`);
  const items = (full?.items || []).map(({ refKind, refId, params, seconds, days, timeFrom, timeTo, validFrom, validTo }) => ({ refKind, refId, params: params || {}, seconds: Number(seconds) || 12, days: days || '', timeFrom: timeFrom ?? null, timeTo: timeTo ?? null, validFrom: validFrom || null, validTo: validTo || null }));
  if (items.some((i) => i.refKind === 'media' && i.refId === media.id)) return true;
  items.push({ refKind: 'media', refId: media.id, params: {}, seconds: Number(media.seconds) || 12, days: '', timeFrom: null, timeTo: null, validFrom: null, validTo: null });
  await tapi(`/api/tvcorp/playlists/${plId}/items`, { method: 'PUT', body: { items } });
  return true;
}

function atalho(ico, titulo, texto, onclick, cls = '') {
  return el('button', { type: 'button', class: `in-atalho ${cls}`, onclick },
    el('span', { class: 'in-ico', 'aria-hidden': 'true' }, icone(ico)),
    el('span', { class: 'in-txt' }, el('b', { text: titulo }), el('small', { text: texto })));
}

export async function paintInicio(box) {
  put(box, note('Carregando…'));
  await carregarDados();
  const r = await tapi('/api/tvcorp/media');
  const all = listOf(r, 'media');
  const images = all.filter((m) => m.kind === 'image' && m.status !== 'rejected');
  const precos = all.filter((m) => m.kind === 'slide' && DE_PRECO.includes(m.template));
  const playlists = D()?.playlists || [];
  const again = () => paintInicio(box);

  // para qual playlist vai o que é criado aqui (lembrado neste aparelho)
  const guardada = localStorage.getItem(PLAYLIST_KEY);
  const destino = el('select', { 'aria-label': 'Playlist que recebe o que você criar aqui', onchange: () => localStorage.setItem(PLAYLIST_KEY, destino.value) },
    ...playlists.map((p, i) => opt(p.id, p.name, guardada ? String(p.id) === guardada : i === 0)),
    opt('', 'Só guardar na biblioteca', guardada === '' || !playlists.length));
  const depois = async (media, oQue) => {
    const ok = await porNaPlaylist(Number(destino.value) || null, media).catch((e) => { toast(`Criado, mas não entrou na playlist: ${e.message}`, true); return null; });
    if (ok) toast(`${oQue} na TV. As telas trocam em segundos.`);
    else if (ok === false) toast(`${oQue} na biblioteca. Para ir às telas, escolha uma playlist aqui em cima.`);
    await again();
  };

  const editar = (m) => slideEditor(m, images, async () => { toast('Preço trocado. As telas mudam em segundos.'); await again(); });
  const novo = (template, oQue) => slideEditor(null, images, (media) => depois(media, oQue), { template, aviso: true });
  const lista = el('div', { class: 'in-lista', id: 'inPrecos' });
  const trocarPreco = () => {
    if (precos.length === 1) return editar(precos[0]);
    if (!precos.length) return novo('precos', 'Tabela de preços');
    lista.scrollIntoView({ behavior: 'smooth', block: 'start' });
    lista.classList.remove('in-pisca'); void lista.offsetWidth; lista.classList.add('in-pisca');
    return null;
  };
  const arquivo = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm', hidden: true, 'aria-label': 'Escolher a foto' });
  arquivo.addEventListener('change', guard(async () => {
    const fl = [...(arquivo.files || [])]; arquivo.value = '';
    if (!fl.length) return;
    toast('Enviando…');
    const criadas = await enviarArquivos(fl, null);
    if (!criadas.length) return;
    if (T.demo) { await again(); return; }
    for (const m of criadas) await porNaPlaylist(Number(destino.value) || null, m).catch(() => null);
    toast(destino.value ? 'Foto na TV. As telas trocam em segundos.' : 'Foto na biblioteca. Para ir às telas, escolha uma playlist aqui em cima.');
    await again();
  }));

  put(lista,
    el('h3', { class: 'in-tit', text: `Seus preços e ofertas (${precos.length})` }),
    precos.length ? precos.map((m) => el('div', { class: 'in-item' },
      el('div', { class: 'in-mini', 'aria-hidden': 'true' }, slidePreview(m.template, m.fields, { theme: themeOf() })),
      el('div', { class: 'in-item-b' }, el('b', { text: m.title || NOME_MODELO[m.template] }), el('small', { class: 'dim', text: NOME_MODELO[m.template] || '' }),
        btn('Trocar', () => editar(m), 'primary small'))))
      : empty('Nenhum preço ainda. Toque em "Trocar preço" para criar a sua tabela.'));

  // "Na TV agora" (09/12): o controle de cada tela no topo (layout, fotos e vídeos, rádio, vídeo ao vivo), para o celular
  const naTv = el('div', { class: 'nt-box' });
  // o estado das telas, em três números (cada um leva para a lista)
  const n = counters(active());
  const num = (v, texto, cls) => el('a', { class: `tc-card ${cls}`, href: '#tvcorp/telas' }, el('b', { class: 'tc-num', text: String(v || 0) }), el('span', { text: texto }));
  put(box,
    el('div', { class: 'in-atalhos' },
      atalho('preco', 'Trocar preço', precos.length > 1 ? 'Escolha qual tabela ou oferta' : 'Mude o preço e a TV já mostra', trocarPreco, 'in-a1'),
      atalho('oferta', 'Nova oferta', 'Produto, preço e foto num slide pronto', () => novo('oferta', 'Oferta'), 'in-a2'),
      atalho('foto', 'Enviar foto', 'Tire uma foto ou escolha da galeria', () => arquivo.click(), 'in-a3')),
    arquivo,
    playlists.length ? el('label', { class: 'in-destino' }, el('span', { text: 'O que você criar aqui vai para a playlist' }), destino)
      : note('Você ainda não tem playlist: o que criar aqui fica na biblioteca. Monte uma em Conteúdo → Playlists.'),
    active().length ? el('div', { class: 'in-cab' }, el('h3', { class: 'in-tit', text: 'Suas telas' }), el('a', { href: '#tvcorp/telas', text: 'Ver todas' })) : null,
    active().length ? el('div', { class: 'tc-cards' }, num(n.on, 'no ar', 'on'), num(n.warn, 'sem imagem', n.warn ? 'warn' : ''), num((n.off || 0) + (n.never || 0), 'desligadas', n.off || n.never ? 'off' : '')) : null,
    naTv,
    lista,
    el('div', { class: 'in-links' },
      el('a', { class: 'btn', href: '#tvcorp/resumo', text: 'Como estão as telas' }),
      el('a', { class: 'btn', href: '#tvcorp/midias', text: 'Todas as mídias' }),
      el('a', { class: 'btn', href: '#tvcorp/playlists', text: 'Playlists' })));
  paintNaTv(naTv, { aoMudar: again }).catch((e) => put(naTv, note(`Não deu para carregar as telas: ${e.message}`)));
}
