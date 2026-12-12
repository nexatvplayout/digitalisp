// TV Corporativa · aba Mídias (docs/TV-CORPORATIVA.md §2.2 e §6): a biblioteca de imagens e slides. Enviar imagem (botão
// ou arrastar e soltar: o servidor ajusta para 1920×1080 ou 1080×1920, sem os dados escondidos), criar slide a partir de
// um modelo com a prévia ao lado, aprovar ou devolver o que veio das unidades. Os vídeos ficam na biblioteca do canal.
// Rotas: GET/POST/PATCH/DELETE /api/tvcorp/media[/:id], POST /api/tvcorp/media/image (imagem crua), GET /media/:id/file.
// "Nova página": o construtor de páginas e avisos (tvcorp-pagina.js), que grava a página como imagem (com o desenho guardado).
import {
  el, guard, toast, tapi, tupload, tblob, put, f, opt, label, note, empty, btn, btns, chip, dialog, D, T,
  listOf, statusChip, when,
} from './tvcorp-base.js';
import { slidePreview } from '../../shared/tvcorp-previa.js';
import { SLIDE_TEMPLATES, SLIDE_TEMPLATE, LIMITS, ARTS } from './tvcorp-catalogo.js';
import { pageBuilder } from './tvcorp-pagina.js';
import { PAGE_PRESETS, newBlock } from '../../shared/pagina.js';

const V = { kind: '', status: '', office: '' };
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
// o vídeo próprio (comercial, institucional, treinamento): o servidor converte para MP4 que toda TV toca (server/tvcorp-video.js)
const VIDEO_ACCEPT = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska', 'video/x-msvideo'];
const VIDEO_MAX = 500 * 1024 * 1024;
const isVideo = (file) => VIDEO_ACCEPT.includes(file.type) || /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(file.name || '');
const mmss = (s) => `${Math.floor((Number(s) || 0) / 60)}:${String((Number(s) || 0) % 60).padStart(2, '0')}`;
export const themeOf = () => D()?.settings?.theme || { color: '#1d4ed8', mode: 'dark' };
const officeName = (id) => (id == null ? 'Empresa toda' : D().offices.find((o) => o.id === id)?.name || `unidade #${id}`);

/** Envia as imagens escolhidas (uma por vez) e devolve quantas entraram. */
async function sendImages(files, officeId) { return (await enviarArquivos(files, officeId)).length; }
/** Envia as imagens e os vídeos (um por vez) e devolve as mídias criadas (a tela Início põe a foto na playlist). */
// Migração (12/12): muitos arquivos de uma vez (uma pasta inteira): o que falha não para os outros, e o aviso conta o andamento
export async function enviarArquivos(arquivos, officeId) {
  const files = [...(arquivos || [])];
  const ok = [];
  const falhas = [];
  const muitos = files.length > 3;
  for (const [n, file] of files.entries()) {
    if (muitos) toast(`Enviando ${n + 1} de ${files.length}: "${file.name}"…`);
    try { await enviarUm(file); } catch (e) { falhas.push(file.name); if (!muitos) throw e; }
  }
  if (falhas.length) toast(`${falhas.length} arquivo(s) não subiram: ${falhas.slice(0, 5).join(', ')}${falhas.length > 5 ? '…' : ''}. Os outros foram enviados.`, true);
  return ok;
  async function enviarUm(file) {
    if (isVideo(file)) {
      if (file.size > VIDEO_MAX) { toast(`"${file.name}" passa de 500 MB.`, true); return; }
      const vt = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, LIMITS.name);
      toast(`Enviando "${file.name}"… vídeo grande pode levar alguns minutos.`);
      ok.push(await tupload(`/api/tvcorp/media/video?title=${encodeURIComponent(vt)}${officeId ? `&officeId=${officeId}` : ''}`, file, { type: file.type || 'application/octet-stream' }));
      return;
    }
    if (!ACCEPT.includes(file.type)) { toast(`"${file.name}": envie imagem (JPEG, PNG ou WebP) ou vídeo (MP4, MOV, WebM).`, true); return; }
    if (file.size > LIMITS.imageBytes) { toast(`"${file.name}" passa de 15 MB.`, true); return; }
    const title = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, LIMITS.name);
    ok.push(await tupload(`/api/tvcorp/media/image?title=${encodeURIComponent(title)}${officeId ? `&officeId=${officeId}` : ''}`, file));
  }
}

/**
 * Os arquivos soltos no quadro, abrindo as pastas (até 5 níveis e 500 arquivos): só imagens e vídeos; o resto (atalhos,
 * Thumbs.db, documentos) fica de fora em silêncio. As entradas são lidas já no evento (depois do await o navegador as apaga).
 */
export async function arquivosDoArraste(dt) {
  const entradas = [...(dt?.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entradas.some((e) => e.isDirectory)) return [...(dt?.files || [])];
  const out = [];
  const midia = (f) => /\.(jpe?g|png|webp|mp4|m4v|mov|webm|mkv|avi)$/i.test(f.name);
  const andar = async (e, nivel) => {
    if (out.length >= 500 || nivel > 5) return;
    if (e.isFile) { const f = await new Promise((ok, err) => e.file(ok, err)).catch(() => null); if (f && midia(f)) out.push(f); return; }
    const leitor = e.createReader();
    for (;;) {
      const lote = await new Promise((ok, err) => leitor.readEntries(ok, err)).catch(() => []);
      if (!lote.length) break;
      for (const c of lote) await andar(c, nivel + 1);
    }
  };
  for (const e of entradas) await andar(e, 0);
  return out.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
}

/**
 * O editor do slide: o modelo, os campos dele, a arte de fundo, os segundos e a prévia ao lado (o mesmo desenho do app).
 * m: o slide que já existe (ou null). images: as imagens da biblioteca para os campos de imagem. onSaved(): depois de gravar.
 * template + fields + name: um slide novo já preenchido (a aba Templates: "Usar este template").
 */
export function slideEditor(m, images, onSaved, { template = null, fields = null, name = '', aviso = false } = {}) {
  const st = { template: m?.template || template || 'comunicado', fields: { ...(m?.fields || fields || SLIDE_TEMPLATE[template || 'comunicado']?.sample || {}) } };
  if (st.fields.image && typeof st.fields.image === 'object') st.fields.image = st.fields.image.id ?? null;
  const title = el('input', { type: 'text', maxlength: String(LIMITS.name), value: m?.title || name || '', placeholder: 'Nome na biblioteca (só no painel)' });
  const seconds = el('input', { type: 'number', min: String(LIMITS.secondsMin), max: String(LIMITS.secondsMax), value: String(m?.seconds ?? 12) });
  const office = el('select', {}, opt('', 'Empresa toda', m?.officeId == null), ...D().offices.map((o) => opt(o.id, o.name, m?.officeId === o.id)));
  const tpl = el('select', {}, ...SLIDE_TEMPLATES.map((t) => opt(t.key, t.label, t.key === st.template)));
  const art = el('select', {}, opt('', 'Sem arte (a cor do tema)', !st.fields.art), ...ARTS.map((a) => opt(a.key, a.label, st.fields.art === a.key)));
  // a cor de destaque: vazio = a cor da empresa
  const accentOn = el('input', { type: 'checkbox', checked: Boolean(st.fields.accent) });
  const accent = el('input', { type: 'color', value: st.fields.accent || '#1d4ed8', 'aria-label': 'Cor de destaque' });
  const fieldsBox = el('div', { class: 'pf-grid' });
  const pv = el('div', { class: 'tc-slide-pv' });
  const imgUrls = new Map();
  const imageUrl = async (id) => { if (!id) return null; if (!imgUrls.has(id)) imgUrls.set(id, await tblob(`/api/tvcorp/media/${id}/file`).catch(() => null)); return imgUrls.get(id); };
  const repaint = async () => { const u = await imageUrl(st.fields.image); put(pv, slidePreview(st.template, { ...st.fields, art: art.value || undefined }, { theme: themeOf(), image: u })); };
  const paintFields = () => {
    const t = SLIDE_TEMPLATE[st.template];
    put(fieldsBox, ...t.fields.map((fd) => {
      let input;
      if (fd.kind === 'textarea') { input = el('textarea', { rows: '3', maxlength: String(fd.max) }); input.value = st.fields[fd.key] || ''; }
      else if (fd.kind === 'image') input = el('select', {}, opt('', images.length ? 'Sem imagem' : 'Nenhuma imagem na biblioteca ainda', !st.fields[fd.key]), ...images.map((i) => opt(i.id, i.title, Number(st.fields[fd.key]) === i.id)));
      // o formato não tem "o da empresa": sem ele, deitado
      else if (fd.kind === 'choice') input = el('select', {}, fd.key === 'orient' ? null : opt('', /Size$/.test(fd.key) ? 'Médio (padrão)' : 'O da empresa (Configurações)', !st.fields[fd.key]), ...(fd.options || []).map((o, i) => opt(o, fd.labels?.[i] || o, st.fields[fd.key] === o || (fd.key === 'orient' && !st.fields[fd.key] && o === 'land'))));
      else input = el('input', { type: { date: 'date', datetime: 'datetime-local', url: 'url' }[fd.kind] || 'text', maxlength: fd.max ? String(fd.max) : null, value: st.fields[fd.key] ?? '', placeholder: fd.kind === 'url' ? 'https://…' : null });
      const read = () => {
        if (fd.kind === 'image') st.fields[fd.key] = input.value ? Number(input.value) : null;
        else st.fields[fd.key] = input.value;
        guard(repaint)();
      };
      input.addEventListener('input', read); input.addEventListener('change', read);
      const hint = fd.kind === 'textarea' ? `Até ${fd.max} letras e ${LIMITS.slideLines} linhas.` : fd.kind === 'url' ? 'O QR code leva a este endereço (só https).' : fd.kind === 'datetime' ? 'Data e hora (a tela conta o tempo que falta).' : null;
      return f(`${fd.label}${fd.required ? ' *' : ''}`, input, hint);
    }));
  };
  tpl.addEventListener('change', () => { st.template = tpl.value; st.fields = { ...(SLIDE_TEMPLATE[st.template].sample || {}), art: st.fields.art }; paintFields(); guard(repaint)(); });
  art.addEventListener('change', () => guard(repaint)());
  paintFields(); guard(repaint)();
  dialog(m ? `Slide · ${m.title}` : 'Novo slide', el('div', { class: 'tc-two tc-pv-topo' },
    el('div', { class: 'pf-grid' }, f('Modelo', tpl), fieldsBox, f('Arte de fundo', art), el('label', { class: 'pf-check' }, accentOn, el('span', { text: 'Cor de destaque própria' }), accent), el('div', { class: 'pf-grid two' }, f('Segundos na tela', seconds), f('De quem é', office)), f('Nome na biblioteca', title)),
    el('div', {}, label('Como aparece na TV'), pv, note('A cor sai do tema da empresa (Configurações). O aplicativo desenha o slide na própria TV box: a letra fica nítida em qualquer tela. A arte de fundo aparece aqui na prévia; na TV box o fundo é a cor do tema.'))), {
    wide: true,
    save: async () => {
      const t = SLIDE_TEMPLATE[st.template];
      const fields = Object.fromEntries(t.fields.map((fd) => [fd.key, st.fields[fd.key]]).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));
      if (art.value) fields.art = art.value;
      if (accentOn.checked) fields.accent = accent.value;
      const miss = t.fields.find((fd) => fd.required && (fields[fd.key] == null || fields[fd.key] === ''));
      if (miss) throw new Error(`Preencha: ${miss.label}.`);
      if (fields.qr && !/^https:\/\//.test(fields.qr)) throw new Error('O endereço do QR code precisa começar com https://');
      if (!fields.title && !fields.image) throw new Error('Escreva o título do slide.');
      const body = { kind: 'slide', title: title.value.trim() || fields.title || fields.caption || t.label, template: st.template, fields, seconds: Number(seconds.value) || 12, officeId: office.value ? Number(office.value) : null };
      const salvo = m ? await tapi(`/api/tvcorp/media/${m.id}`, { method: 'PATCH', body }) : await tapi('/api/tvcorp/media', { method: 'POST', body });
      if (!aviso) toast(m ? 'Slide salvo. As telas trocam em segundos.' : 'Slide criado. Ponha-o numa playlist para ir às telas.');
      await onSaved?.(salvo);
    },
  });
}

function editVideo(m, onSaved) {
  const title = el('input', { type: 'text', maxlength: String(LIMITS.name), value: m.title || '' });
  const sound = el('input', { type: 'checkbox', checked: Boolean(m.fields?.sound) });
  dialog(`Vídeo · ${m.title}`, el('div', { class: 'pf-grid' }, f('Nome', title),
    el('label', { class: 'pf-check' }, sound, el('span', { text: 'Tocar o som do vídeo (o volume é o da tela)' })),
    note(`${m.width || '?'}×${m.height || '?'} · ${mmss(m.seconds)} · ${Math.round((m.bytes || 0) / 1048576)} MB · enviado ${when(m.createdAt)}${m.createdBy ? ` por ${m.createdBy}` : ''}. Na playlist ele toca inteiro.`)), {
    save: async () => { await tapi(`/api/tvcorp/media/${m.id}`, { method: 'PATCH', body: { title: title.value, sound: sound.checked } }); toast('Vídeo salvo.'); await onSaved(); },
  });
}
function editImage(m, onSaved) {
  const title = el('input', { type: 'text', maxlength: String(LIMITS.name), value: m.title || '' });
  const seconds = el('input', { type: 'number', min: String(LIMITS.secondsMin), max: String(LIMITS.secondsMax), value: String(m.seconds ?? 10) });
  dialog(`Imagem · ${m.title}`, el('div', { class: 'pf-grid' }, f('Nome', title), f('Segundos na tela (padrão nas playlists)', seconds),
    note(`${m.width || '?'}×${m.height || '?'} · ${Math.round((m.bytes || 0) / 1024)} KB · enviada ${when(m.createdAt)}${m.createdBy ? ` por ${m.createdBy}` : ''}`)), {
    save: async () => { await tapi(`/api/tvcorp/media/${m.id}`, { method: 'PATCH', body: { title: title.value, seconds: Number(seconds.value) || 10 } }); toast('Imagem salva.'); await onSaved(); },
  });
}
/** Aprovar ou devolver (com o motivo) o que veio das unidades e do celular. */
export const decideMedia = (m, ok, onSaved) => guard(async () => {
  let reason = '';
  if (!ok) { reason = prompt(`Devolver "${m.title}"? Escreva o motivo (quem enviou vê):`, ''); if (reason === null) return; }
  // a decisão é pela fila de aprovação (o pedido tvc-media desta mídia)
  const a = listOf(await tapi('/api/tvcorp/approvals'), 'approvals').find((x) => x.kind === 'tvc-media' && x.refId === m.id && x.status === 'pending');
  if (!a) throw new Error('O pedido desta mídia não está mais na fila de aprovação.');
  await tapi(`/api/tvcorp/approvals/${a.id}/decide`, { method: 'POST', body: { approve: ok, note: reason } });
  toast(ok ? 'Aprovado: entra nas playlists em que estiver.' : 'Devolvido.');
  await onSaved();
});

/* os 200 modelos de slide prontos do DIGITAL ISP (101 a 200: limpos, sem o quadrado da logo nem a faixa) (modelos-slides/): por setor; "Usar" põe a arte na biblioteca da conta */
const PRONTOS = { aberto: false, setor: '', lista: null, molduras: localStorage.getItem('disp.modelos.molduras') === '1' };
/** A arte do modelo com ou sem as molduras (o quadrado da logo e a faixa de baixo); mini: a miniatura. */
const arteDo = (m, mini = false) => `/modelos-slides/${!PRONTOS.molduras && m.semMolduras ? 'sem/' : ''}${mini ? 'mini/' : ''}${m.arquivo}`;
/**
 * Nunca mostrar a moldura vazia: quando o quadrado da logo e a faixa de baixo aparecem, a miniatura e a arte grande já vêm
 * APLICADAS, com a logomarca da conta dentro do quadrado (sem logomarca, uma logo de exemplo "SUA MARCA") e um texto de
 * exemplo na faixa. Só a vitrine: a arte que vai para a biblioteca continua a do arquivo; o Editar põe a logo de verdade.
 */
const LOGO_EXEMPLO = '/tvcorp/logo-exemplo.svg';
const FAIXA_EXEMPLO = 'Rua Exemplo, 123 · Centro · (00) 0000-0000';
const SVG_NS = 'http://www.w3.org/2000/svg';
async function carregarLogoDaConta() { if (PRONTOS.logo === undefined) PRONTOS.logo = await tblob('/api/tvcorp/settings/logo').catch(() => null); }
/** Um elemento SVG com atributos (posição e tamanho por atributo, sem estilo pelo script). */
const svgEl = (tag, attrs, ...kids) => { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); n.append(...kids.filter((x) => x != null)); return n; };
/**
 * A arte do modelo como vai ficar (um SVG de 1600×900 por cima da arte): com as molduras, a logo dentro do quadrado (m.logo,
 * em %) e o texto de exemplo centrado na faixa (m.faixa); sem elas, a arte limpa.
 */
function arteAplicada(m, { mini = false, cls = '' } = {}) {
  if (typeof document.createElementNS !== 'function') return el('img', { src: arteDo(m, mini), alt: m.nome });
  const W = 1600; const H = 900; const X = W / 100; const Y = H / 100;
  const comMolduras = !m.limpo && (PRONTOS.molduras || !m.semMolduras); // o modelo limpo (101 a 200) não tem moldura
  const kids = [svgEl('image', { href: arteDo(m, mini), x: 0, y: 0, width: W, height: H, preserveAspectRatio: 'xMidYMid slice' })];
  if (comMolduras && m.logo) {
    const p = Math.min(m.logo.w * X, m.logo.h * Y) * 0.12;
    kids.push(svgEl('image', { href: PRONTOS.logo || LOGO_EXEMPLO, x: m.logo.x * X + p, y: m.logo.y * Y + p, width: Math.max(1, m.logo.w * X - 2 * p), height: Math.max(1, m.logo.h * Y - 2 * p), preserveAspectRatio: 'xMidYMid meet' }));
  }
  if (comMolduras && m.faixa) {
    const t = svgEl('text', { x: (m.faixa.x + m.faixa.w / 2) * X, y: (m.faixa.y + m.faixa.h / 2) * Y, 'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': Math.round(Math.min(m.faixa.h * Y * 0.42, 44)), 'font-weight': 700, 'font-family': 'system-ui, Segoe UI, Arial, sans-serif', fill: m.faixaEscura ? '#ffffff' : '#111111' });
    t.textContent = FAIXA_EXEMPLO;
    kids.push(t);
  }
  return svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: `tc-pr-arte ${cls}`, role: 'img', 'aria-label': m.nome }, ...kids);
}
/** A proporção (largura/altura) da logomarca da conta, ou null sem logomarca. */
async function proporcaoDaLogo() {
  const u = await tblob('/api/tvcorp/settings/logo').catch(() => null);
  if (!u) return null;
  return new Promise((ok) => { const i = new Image(); i.onload = () => ok(i.naturalWidth && i.naturalHeight ? i.naturalWidth / i.naturalHeight : null); i.onerror = () => ok(null); i.src = u; });
}
/**
 * O desenho para editar um modelo: a arte de fundo (já na biblioteca), a logomarca DENTRO da moldura vazia da arte (m.logo,
 * em %: cabe inteira, centrada, com folga) e o texto centrado na faixa de baixo (m.faixa; letra clara na faixa escura).
 */
function paginaDoModelo(mediaId, m, aspecto, molduras = true) {
  const [W, H] = [1920, 1080];
  const L = m.logo || { x: 1.5, y: 2.2, w: 22.5, h: 17 };
  const F = m.faixa || { x: 1, y: 86, w: 98, h: 12 };
  const a = aspecto || 2.5;
  const w = Math.min(L.w * 0.86, (L.h * 0.8 * H * a) / W); // a largura (em % da tela) que cabe na moldura
  const h = (w * W) / a / H;
  const size = Math.round(Math.min(44, F.h * H / 100 * 0.42));
  const th = (size * 1.25 * 100) / H; // a altura da linha de texto, em %
  return { orient: 'land', bg: { type: 'photo', media: mediaId, veil: 0 }, blocks: [
    { ...newBlock('logo', 'land'), x: +(L.x + (L.w - w) / 2).toFixed(2), y: +(L.y + (L.h - h) / 2).toFixed(2), w: +w.toFixed(2) },
    { ...newBlock('text', 'land'), x: +(F.x + 2).toFixed(2), y: +(F.y + (F.h - th) / 2).toFixed(2), w: +(F.w - 4).toFixed(2), text: 'Seu telefone · seu endereço · @seuperfil', size, bold: true, lh: 1.25,
      // sem a faixa: letra branca numa tarja escura, para ler em cima de qualquer foto
      ...(molduras ? { color: m.faixaEscura ? '#ffffff' : '#111111' } : { color: '#ffffff', box: 'box', boxColor: '#000000', boxAlpha: 55, radius: 14, pad: 14 }) }] };
}
/**
 * Ver grande na mesma tela: ‹ › (e as setas do teclado) passam pela lista; Esc, Fechar ou o fundo fecham.
 * pintar(item) -> { el, nome, info }: o desenho grande do item (pode ser promessa); botoes(item, fechar) -> os botões da barra.
 * proximo(item): já vai buscando o seguinte (opcional).
 */
function visualizador(lista, inicio, { pintar, botoes = () => [], proximo = null, rotulo = 'Ver grande' }) {
  let i = inicio; let vez = 0;
  const palco = el('div', { class: 'tc-pr-big-box' });
  const nome = el('b', {});
  const pos = el('span', { class: 'dim small' });
  const acoes = el('div', { class: 'pf-btns' });
  const ir = (d) => { i = (i + d + lista.length) % lista.length; mostrar(); };
  const fechar = () => { box.remove(); document.removeEventListener('keydown', tecla, true); };
  const mostrar = async () => {
    const it = lista[i]; const esta = ++vez;
    palco.replaceChildren(el('span', { class: 'dim', text: 'Carregando…' }));
    acoes.replaceChildren(...botoes(it, fechar).filter(Boolean), btn('Fechar', fechar, 'small'));
    const r = await pintar(it);
    if (esta !== vez) return; // passou para outro enquanto carregava
    palco.replaceChildren(r.el);
    nome.textContent = r.nome; pos.textContent = ` · ${r.info ? `${r.info} · ` : ''}${i + 1} de ${lista.length}`;
    if (proximo && lista.length > 1) proximo(lista[(i + 1) % lista.length]);
  };
  const tecla = (e) => {
    if (e.target?.closest?.('input, textarea, select')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); ir(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); ir(-1); }
    else if (e.key === 'Escape') { e.preventDefault(); fechar(); }
  };
  const box = el('div', { class: 'tc-pr-lb', role: 'dialog', 'aria-modal': 'true', 'aria-label': rotulo, onclick: (e) => { if (e.target === box) fechar(); } },
    el('button', { type: 'button', class: 'tc-pr-nav prev', 'aria-label': 'Anterior', onclick: () => ir(-1) }, '‹'),
    el('div', { class: 'tc-pr-stage' }, palco, el('div', { class: 'tc-pr-bar' }, el('div', {}, nome, pos), acoes)),
    el('button', { type: 'button', class: 'tc-pr-nav next', 'aria-label': 'Próximo', onclick: () => ir(1) }, '›'));
  document.addEventListener('keydown', tecla, true);
  document.body.append(box);
  mostrar();
  box.querySelector('.tc-pr-nav.next').focus();
}

/** O modelo pronto grande, com Usar e Editar. */
function verGrande(lista, inicio, { usar, editar }) {
  const acao = (fn, m, fechar) => () => { fechar(); fn(m)(); };
  visualizador(lista, inicio, {
    rotulo: 'Modelo de slide',
    pintar: (m) => ({ el: arteAplicada(m, { cls: 'tc-pr-big' }), nome: m.nome, info: m.setor }),
    proximo: (m) => { new Image().src = arteDo(m); },
    botoes: (m, fechar) => [btn('Usar', acao(usar, m, fechar), 'small primary'), btn('Editar', acao(editar, m, fechar), 'small')],
  });
}

/** A mídia da biblioteca grande: a imagem inteira, o slide desenhado ou a miniatura do vídeo; com Editar. */
function verMidia(lista, inicio, { editar }) {
  const blobs = new Map();
  const blob = (u) => { if (!blobs.has(u)) blobs.set(u, tblob(u).catch(() => null)); return blobs.get(u); };
  visualizador(lista, inicio, {
    rotulo: 'Mídia da biblioteca',
    pintar: async (m) => {
      const info = m.kind === 'video' ? `Vídeo · ${mmss(m.seconds)}` : m.kind === 'slide' ? `Slide · ${SLIDE_TEMPLATE[m.template]?.label || m.template}` : m.fields?.page ? 'Página' : 'Imagem';
      if (m.kind === 'slide') {
        const u = m.fields?.image ? await blob(`/api/tvcorp/media/${m.fields.image}/file`) : null;
        return { el: el('div', { class: 'tc-pr-slide' }, slidePreview(m.template, m.fields, { theme: themeOf(), image: u })), nome: m.title || '—', info };
      }
      const u = m.kind === 'video' ? (m.poster ? await blob(m.poster) : null) : await blob(`/api/tvcorp/media/${m.id}/file`);
      return { el: u ? el('img', { class: 'tc-pr-big', src: u, alt: m.title || '' }) : el('span', { class: 'dim', text: 'Sem imagem para mostrar.' }), nome: m.title || '—', info };
    },
    proximo: (m) => { if (m.kind === 'image') blob(`/api/tvcorp/media/${m.id}/file`); },
    botoes: (m, fechar) => [m.status === 'processing' ? null : btn('Editar', () => { fechar(); editar(m); }, 'small primary')],
  });
}

function modelosProntos(again, images) {
  const grid = el('div', { class: 'tc-mgrid tc-prontos' });
  const setor = el('select', { 'aria-label': 'Setor dos modelos' });
  const conta = el('span', { class: 'dim small' });
  const usar = (m) => guard(async () => {
    await tapi(`/api/tvcorp/modelos-slides/${m.id}/usar`, { method: 'POST', body: { molduras: PRONTOS.molduras } });
    toast(`"${m.nome}" foi para a biblioteca. Ponha numa playlist para ir às telas.`);
    await again();
  });
  const editar = (m) => guard(async () => {
    // a arte vai para a biblioteca como o fundo; o construtor de páginas abre com ela, a logomarca e a faixa de texto
    // (o fundo deste modelo que já está na biblioteca serve de novo: editar duas vezes não duplica a arte)
    const mold = !m.limpo && (PRONTOS.molduras || !m.semMolduras); // o limpo: logo e texto com fundo próprio, por cima da foto
    const titulo = `Fundo: ${m.nome}${mold ? '' : ' (sem molduras)'}`.slice(0, LIMITS.name);
    const fundo = images.find((x) => x.title === titulo && !x.fields?.page)
      || await tapi(`/api/tvcorp/modelos-slides/${m.id}/usar`, { method: 'POST', body: { title: titulo, molduras: mold } });
    const aspecto = await proporcaoDaLogo();
    pageBuilder(null, [fundo, ...images.filter((x) => x.id !== fundo.id)], again, { page: paginaDoModelo(fundo.id, m, aspecto, mold), name: m.nome });
  });
  // "__limpos": só os modelos limpos (sem o quadrado da logo e sem a faixa)
  const visiveis = () => (PRONTOS.lista || []).filter((m) => !PRONTOS.setor || (PRONTOS.setor === '__limpos' ? m.limpo : m.setor === PRONTOS.setor));
  const draw = () => {
    const l = visiveis();
    conta.textContent = `${l.length} modelo(s)`;
    grid.replaceChildren(...l.map((m, i) => el('div', { class: 'tc-mcard' },
      el('button', { type: 'button', class: 'tc-thumb tc-pr-thumb', title: 'Ver grande', 'aria-label': `Ver grande: ${m.nome}`, onclick: () => verGrande(l, i, { usar, editar }) },
        arteAplicada(m, { mini: true })),
      el('div', { class: 'tc-mcard-b' }, el('b', { text: m.nome }), el('div', { class: 'dim small', text: m.setor }),
        el('div', { class: 'pf-btns left' },
          btn('Usar', usar(m), 'small primary'),
          btn('Editar', editar(m), 'small'),
          btn('Ver grande', () => verGrande(l, i, { usar, editar }), 'small'))))));
  };
  const carregar = async () => {
    if (!PRONTOS.lista) { const l = await tapi('/api/tvcorp/modelos-slides').catch(() => null); PRONTOS.lista = Array.isArray(l) ? l : []; }
    await carregarLogoDaConta();
    const setores = [...new Set(PRONTOS.lista.map((m) => m.setor))];
    setor.replaceChildren(opt('', 'Todos os setores', !PRONTOS.setor), opt('__limpos', 'Só os modelos limpos (sem logo e sem faixa)', PRONTOS.setor === '__limpos'), ...setores.map((s) => opt(s, s, PRONTOS.setor === s)));
    draw();
  };
  setor.addEventListener('change', () => { PRONTOS.setor = setor.value; draw(); });
  // o quadrado da logo e a faixa de baixo das artes: opcionais (desligados = a arte limpa)
  const molduras = el('input', { type: 'checkbox', checked: PRONTOS.molduras, onchange: () => { PRONTOS.molduras = molduras.checked; localStorage.setItem('disp.modelos.molduras', molduras.checked ? '1' : '0'); draw(); } });
  const d = el('details', { class: 'tc-prontos-box' },
    el('summary', {}, el('b', { text: 'Modelos prontos do DIGITAL ISP (400 artes temáticas)' }), el('span', { class: 'dim small', text: ' · clínica, fast food, padaria, academia, igreja, prefeitura, provedor, datas comemorativas, promoções, RH, hotel, condomínio, indústria, imobiliária, dentista, hospital, turismo e, novos, manicure, barbearia, açaí, hamburgueria, açougue, hortifrúti, lava-jato, ótica, celulares e confeitaria' })),
    el('div', { class: 'pf-bar' }, setor, el('label', { class: 'pf-check', title: 'O quadrado vazio para a logomarca (em cima) e a faixa vazia embaixo' }, molduras, el('span', { text: 'Com a logo e a faixa de texto (aqui com uma logo de exemplo; os modelos limpos ficam sempre sem)' })), conta),
    note('Usar: a arte entra na sua biblioteca como está (1920×1080). Editar: abre a arte no construtor de páginas para pôr a sua logomarca, telefone, endereço e outros textos; ao salvar, a página pronta vai para a biblioteca. Clique na arte para ver grande e passe pelos modelos com as setas.'),
    grid);
  d.open = PRONTOS.aberto;
  if (d.open) carregar();
  d.addEventListener('toggle', () => { PRONTOS.aberto = d.open; if (d.open) carregar(); });
  return d;
}

export default async function paintMidias(box, ctx) {
  const r = await tapi('/api/tvcorp/media');
  const all = listOf(r, 'media');
  const again = async () => { await paintMidias(box, ctx); ctx.refreshBadge(); };
  const images = all.filter((m) => m.kind === 'image' && m.status !== 'rejected');
  const shown = all.filter((m) => (!V.kind || m.kind === V.kind) && (!V.status || (m.status || 'ok') === V.status) && (!V.office || String(m.officeId ?? 'empresa') === V.office));
  const file = el('input', { type: 'file', accept: [...ACCEPT, ...VIDEO_ACCEPT, '.mp4', '.mov', '.webm', '.mkv', '.avi'].join(','), multiple: true, hidden: true, 'aria-label': 'Escolher imagens ou vídeos' });
  // vídeo sendo preparado: confere de novo em 15 s (só enquanto a aba está aberta)
  clearTimeout(paintMidias.again);
  if (all.some((m) => m.status === 'processing')) paintMidias.again = setTimeout(() => { if (box.isConnected) again(); }, 15000);
  const upOffice = el('select', { 'aria-label': 'De quem é a imagem' }, opt('', 'Empresa toda', true), ...D().offices.map((o) => opt(o.id, o.name)));
  const upload = guard(async (files) => { const n = await sendImages([...files], Number(upOffice.value) || null); if (n) { toast(`${n} arquivo(s) enviado(s). Vídeo leva um tempo para ficar pronto; depois ponha numa playlist.`); await again(); } });
  file.addEventListener('change', () => { const fl = file.files; if (fl?.length) upload(fl).finally(() => { file.value = ''; }); });
  const videoFile = el('input', { type: 'file', accept: [...VIDEO_ACCEPT, '.mp4', '.mov', '.webm', '.mkv', '.avi'].join(','), multiple: true, hidden: true, 'aria-label': 'Escolher vídeos' });
  videoFile.addEventListener('change', () => { const fl = videoFile.files; if (fl?.length) upload(fl).finally(() => { videoFile.value = ''; }); });
  const drop = el('div', { class: 'tc-drop', role: 'button', tabindex: '0', 'aria-label': 'Arraste as imagens para cá ou clique para escolher',
    onclick: () => file.click(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } },
    ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); arquivosDoArraste(e.dataTransfer).then((fl) => { if (fl.length) upload(fl); else toast('Nenhuma imagem ou vídeo nesta pasta.', true); }); } },
  el('b', { text: 'Arraste imagens, vídeos ou uma pasta inteira para cá' }), el('span', { class: 'dim small', text: 'ou clique para escolher. Imagem: JPEG, PNG ou WebP até 15 MB (o servidor ajusta para a tela e tira os dados escondidos). Vídeo: MP4, MOV ou WebM até 500 MB e 10 minutos (o servidor converte para um MP4 que toda TV toca).' }));
  const sel = (key, first, options) => el('select', { 'aria-label': first, onchange: (e) => { V[key] = e.target.value; ctx.repaint(); } }, opt('', first, !V[key]), ...options.map(([v, t]) => opt(v, t, V[key] === String(v))));
  const abrirEditor = (m) => (m.kind === 'slide' ? slideEditor(m, images, again) : m.fields?.page ? pageBuilder(m, images, again) : m.kind === 'video' ? editVideo(m, again) : editImage(m, again));
  const cards = shown.map((m, idx) => {
    // clicar na miniatura abre grande na mesma tela (‹ › passam pelas mídias da lista)
    const thumb = el('div', { class: `tc-thumb tc-pr-thumb${m.height > m.width ? ' port' : ''}`, role: 'button', tabindex: '0', title: 'Ver grande', 'aria-label': `Ver grande: ${m.title || ''}`,
      onclick: () => verMidia(shown, idx, { editar: abrirEditor }), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); verMidia(shown, idx, { editar: abrirEditor }); } } });
    if (m.kind === 'slide') {
      put(thumb, slidePreview(m.template, m.fields, { theme: themeOf() }));
      // o slide com foto (boas-vindas, reconhecimento…): a miniatura busca a imagem pela sessão e redesenha com ela
      if (m.fields?.image) tblob(`/api/tvcorp/media/${m.fields.image}/file`).then((u) => { if (u) put(thumb, slidePreview(m.template, m.fields, { theme: themeOf(), image: u })); }, () => {});
    }
    else if (m.kind === 'video') {
      const img = el('img', { alt: m.title || 'Vídeo', hidden: true });
      put(thumb, img, el('span', { class: 'tc-vbadge', text: m.status === 'processing' ? 'Preparando…' : m.status === 'error' ? 'Não converteu' : `▶ ${mmss(m.seconds)}` }));
      if (m.poster) tblob(m.poster).then((u) => { if (u) { img.src = u; img.hidden = false; } }, () => {});
    }
    else {
      const img = el('img', { alt: m.title || 'Imagem', hidden: true });
      put(thumb, img, el('span', { class: 'dim small', text: T.demo ? 'Imagem (exemplo)' : '' }));
      tblob(`/api/tvcorp/media/${m.id}/file`).then((u) => { if (u) { img.src = u; img.hidden = false; } }, () => {});
    }
    return el('div', { class: `tc-mcard${m.status === 'pending' ? ' pending' : ''}` }, thumb,
      el('div', { class: 'tc-mcard-b' },
        el('b', { text: m.title || '—' }),
        el('div', { class: 'dim small', text: m.kind === 'video' ? `Vídeo${m.width ? ` · ${m.width}×${m.height}` : ''} · ${mmss(m.seconds)}${m.fields?.sound ? ' · com som' : ' · sem som'} · ${officeName(m.officeId)}` : `${m.kind === 'slide' ? `Slide · ${SLIDE_TEMPLATE[m.template]?.label || m.template}` : `${m.fields?.page ? 'Página' : 'Imagem'}${m.width ? ` · ${m.width}×${m.height}` : ''}`} · ${m.seconds || 10} s · ${officeName(m.officeId)}` }),
        m.status === 'error' && m.fields?.error ? el('div', { class: 'small tc-err', text: m.fields.error }) : null,
        el('div', {}, statusChip(m.status), m.reason ? el('span', { class: 'dim small', text: ` ${m.reason}` }) : null),
        el('div', { class: 'pf-btns left' },
          m.status === 'pending' ? btn('Aprovar', decideMedia(m, true, again), 'small primary') : null,
          m.status === 'pending' ? btn('Devolver', decideMedia(m, false, again), 'small') : null,
          m.status === 'processing' ? null : btn('Editar', () => abrirEditor(m), 'small'),
          btn('Apagar', guard(async () => { if (!confirm(`Apagar "${m.title}"? Sai das playlists e das telas.`)) return; await tapi(`/api/tvcorp/media/${m.id}`, { method: 'DELETE' }); toast('Apagado.'); await again(); }), 'small danger'))));
  });
  put(box,
    note('A biblioteca: imagens, vídeos e slides que entram nas playlists. O vídeo da playlist toca inteiro na zona dela; o canal ao vivo continua na zona de vídeo do layout.'),
    el('div', { class: 'tc-two' }, drop,
      el('div', { class: 'pf-grid' }, f('As imagens enviadas são de', upOffice),
        // 11/12: os botões à vista (antes só o "arraste aqui"): o vídeo próprio entra na biblioteca e daí nas playlists
        btns(btn('🎬 Enviar vídeo', () => videoFile.click(), 'primary'), btn('🖼️ Enviar imagem', () => file.click())),
        btns(btn('+ Nova página', () => pageBuilder(null, images, again), 'primary'), btn('+ Novo slide', () => slideEditor(null, images, again))),
        note('Nova página: monte a tela ou o aviso do seu jeito (fundo de cor, degradê ou foto; texto com cor, negrito, itálico, fonte e tamanho; ícone, imagem, logomarca e QR).'),
        note('PDF ou apresentação: exporte as páginas como imagem no seu programa e envie as imagens.'))),
    file, videoFile,
    el('div', { class: 'pf-bar' }, sel('kind', 'Imagens, vídeos e slides', [['image', 'Só imagens e páginas'], ['video', 'Só vídeos'], ['slide', 'Só slides']]), sel('status', 'Qualquer situação', [['ok', 'Publicados'], ['pending', 'Aguardando aprovação'], ['rejected', 'Devolvidos']]),
      sel('office', 'De todos', [['empresa', 'Empresa toda'], ...D().offices.map((o) => [o.id, o.name])]), el('span', { class: 'dim small', text: `${all.length} de ${r?.max || LIMITS.media}` })),
    label('Páginas e avisos prontos para editar'),
    el('div', { class: 'pf-btns left tc-pg-presets' }, ...PAGE_PRESETS.map((p) => btn(p.label, () => pageBuilder(null, images, again, { preset: p.key }), 'small'))),
    label('Modelos de slide'),
    el('div', { class: 'tc-tpls' }, ...SLIDE_TEMPLATES.map((t) => el('button', { class: 'tc-tpl', type: 'button', title: `Novo slide: ${t.label}`, onclick: () => slideEditor(null, images, again, { template: t.key }) },
      slidePreview(t.key, t.sample, { theme: themeOf() }), el('span', { text: t.label })))),
    modelosProntos(again, images),
    label(`Na biblioteca (${shown.length})`),
    cards.length ? el('div', { class: 'tc-mgrid' }, ...cards) : empty(all.length ? 'Nada com esses filtros.' : 'A biblioteca está vazia. Envie uma imagem ou crie um slide a partir de um modelo.'));
}
