// DIGITAL ISP · o CONTROLE da demonstração (/revenda/controle/<token>; /parceiro/controle/ também abre): o parceiro comercial, no celular, escolhe o que a
// tela de demonstração do cliente mostra (server/parceiros.js, PUT /api/parceiro-controle/<token>). A tela confere a cada 2 s.
import { el, aviso, qrSvg, copiar, whatsapp } from './comum.js';

const token = decodeURIComponent(location.pathname.split('/').filter(Boolean)[2] || '');
const API = `/api/parceiro-controle/${encodeURIComponent(token)}`;
const box = document.getElementById('ct');
let D = null;

async function carregar() {
  const r = await fetch(API, { cache: 'no-store', credentials: 'omit' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { box.replaceChildren(el('h1', { text: 'Controle da demonstração' }), el('p', { class: 'pc-erro', text: j.error || 'Link indisponível.' })); return; }
  D = j; pintar();
}
async function mandar(mud) {
  try {
    const r = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...D.estado, ...mud }), credentials: 'omit' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Não deu para mandar.');
    D.estado = j.estado;
    if (mud.youtube && !j.estado.youtube) { pintar(); aviso('Este link não é de um vídeo do YouTube. Copie o link do vídeo (youtube.com/watch?v=… ou youtu.be/…).'); return; }
    // o layout ou o vídeo mudou: a lista dos tipos de negócio mostra os layouts de agora
    if ('desenho' in mud || 'youtube' in mud || 'porNegocio' in mud || 'radio' in mud) { await carregar(); aviso('Enviado para a tela.'); return; }
    pintar(); aviso('Enviado para a tela.');
  } catch (ex) { aviso(ex.message); }
}

// a rádio: a lista (só as de stream https) vem na primeira busca; mostra até 30 que batem com o texto (nome, cidade ou gênero)
let RADIOS = null;
function painelRadio(e) {
  const atual = el('p', { class: 'pc-dim', text: e.radio ? `Tocando: ${D.radioNome || 'rádio escolhida'} (o som sai na tela depois de "Ligar o som")` : 'Sem rádio.' });
  const busca = el('input', { placeholder: 'Procure: nome da rádio, cidade ou estilo (ex.: sertanejo, gospel, notícias)', maxlength: '60' });
  const lista = el('div', { class: 'ct-layouts' });
  const sem = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const filtrar = async () => {
    if (!RADIOS) { try { RADIOS = await (await fetch(`${API}/radios`, { credentials: 'omit' })).json(); } catch { RADIOS = { radios: [], generos: [] }; } }
    const q = sem(busca.value.trim());
    if (q.length < 2) { lista.replaceChildren(); return; }
    const gen = new Map((RADIOS.generos || []).map((g) => [g.id, sem(g.nome)]));
    const achou = (RADIOS.radios || []).filter((r) => sem(r.n).includes(q) || sem(r.uf).includes(q) || (r.g || []).some((g) => g.includes(q) || (gen.get(g) || '').includes(q))).slice(0, 30);
    lista.replaceChildren(...(achou.length ? achou.map((r) => el('button', { type: 'button', 'aria-pressed': String(e.radio === r.id), onclick: () => mandar({ radio: r.id }) },
      el('span', { text: r.n }), el('span', { class: 'pc-dim', text: r.uf || '' }))) : [el('p', { class: 'pc-dim', text: 'Nenhuma rádio com esse nome.' })]));
  };
  let t = null;
  busca.addEventListener('input', () => { clearTimeout(t); t = setTimeout(filtrar, 250); });
  return el('div', { class: 'pc-card', style: 'display:grid;gap:8px' }, atual, busca, lista,
    e.radio ? el('button', { type: 'button', text: 'Tirar a rádio', onclick: () => mandar({ radio: '' }) }) : null);
}

function pintar() {
  const e = D.estado; const ls = D.layouts || [];
  const atual = ls.findIndex((l) => Number(l.id) === Number(e.layoutId));
  const passo = (d) => { const i = atual < 0 ? 0 : (atual + d + ls.length) % ls.length; if (ls[i]) mandar({ modo: 'fixo', layoutId: ls[i].id }); };
  // o desenho das telas: Variado (cada negócio no seu) ou um só para todas
  const ds = D.desenhos || []; const nomeDesenho = (k) => (ds.find((d) => d.id === k) || {}).nome || '';
  const desenhoAtual = e.desenho || 'auto';
  const youtube = el('input', { value: e.youtube || '', placeholder: 'https://www.youtube.com/watch?v=…', inputmode: 'url', maxlength: '200' });
  youtube.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') mandar({ youtube: youtube.value, desenho: 'youtube' }); }); // Enter também manda
  const cliente = el('input', { value: e.cliente || '', placeholder: 'Ex.: Padaria Pão Quente', maxlength: '80' });
  box.replaceChildren(...[
    el('h1', { text: 'Controle da demonstração' }),
    el('p', { class: 'pc-dim', text: `${D.parceiro}: o que você tocar aqui aparece na tela da demonstração em até 2 segundos.` }),
    el('div', { class: 'ct-grande' },
      el('button', { type: 'button', text: '◀ Anterior', onclick: () => passo(-1) }),
      el('button', { type: 'button', text: 'Automático', 'aria-pressed': String(e.modo === 'auto'), onclick: () => mandar({ modo: 'auto' }) }),
      el('button', { type: 'button', text: 'Próximo ▶', onclick: () => passo(1) })),
    el('p', { class: 'pc-dim', text: 'No automático, cada tela fica 1 minuto e passa para a próxima.' }),
    el('div', { class: 'pc-card', style: 'display:grid;gap:8px' },
      el('label', {}, 'Nome do cliente na faixa da tela', cliente),
      el('button', { class: 'pc-primario', type: 'button', text: 'Mostrar o nome', onclick: () => mandar({ cliente: cliente.value }) })),
    el('h3', { text: 'Faixa rolante' }),
    el('div', { class: 'ct-layouts ct-desenhos' },
      el('button', { type: 'button', 'aria-pressed': String(e.faixa !== false), onclick: () => mandar({ faixa: e.faixa === false }) },
        el('span', { text: e.faixa !== false ? 'Ligada' : 'Desligada' })),
      el('button', { type: 'button', 'aria-pressed': String(!e.faixaNoticias), onclick: () => mandar({ faixa: true, faixaNoticias: false }) },
        el('span', { text: 'Avisos do negócio' })),
      el('button', { type: 'button', 'aria-pressed': String(Boolean(e.faixaNoticias)), onclick: () => mandar({ faixa: true, faixaNoticias: true }) },
        el('span', { text: 'Notícias do dia' }))),
    el('div', { class: 'ct-layouts ct-desenhos' }, ...[['lenta', 'Devagar'], ['normal', 'Normal'], ['rapida', 'Rápida']].map(([k, t]) => el('button', {
      type: 'button', 'aria-pressed': String((e.velocidade || 'normal') === k), onclick: () => mandar({ velocidade: k }),
    }, el('span', { text: `Velocidade: ${t}` })))),
    el('div', { class: 'pc-card', style: 'display:grid;gap:8px' },
      el('label', {}, 'Vídeo do YouTube na tela (cole o link)', youtube),
      el('div', { class: 'ct-grande', style: 'grid-template-columns:2fr 1fr' },
        el('button', { class: 'pc-primario', type: 'button', text: 'Usar este vídeo', onclick: () => mandar({ youtube: youtube.value, desenho: 'youtube' }) }),
        el('button', { type: 'button', text: 'Tirar', onclick: () => { youtube.value = ''; mandar({ youtube: '' }); } })),
      el('button', { type: 'button', 'aria-pressed': String(Boolean(e.legenda)), onclick: () => mandar({ legenda: !e.legenda }),
        text: e.legenda ? 'Legenda do vídeo: ligada' : 'Legenda do vídeo: desligada' })),
    el('h3', { text: 'Rádio nos layouts sem vídeo' }),
    painelRadio(e),
    ds.length ? el('h3', { text: 'Layout das telas' }) : null,
    ds.length ? el('p', { class: 'pc-dim', text: 'Variado: cada tipo de negócio no layout dele. Ou escolha um layout para todos.' }) : null,
    ds.length ? el('div', { class: 'ct-layouts ct-desenhos' }, ...[{ id: 'auto', nome: 'Variado' }, ...ds].map((d) => el('button', {
      type: 'button', 'aria-pressed': String(desenhoAtual === d.id), onclick: () => mandar({ desenho: d.id }),
    }, el('span', { text: d.nome })))) : null,
    el('h3', { text: `Tipos de negócio (${ls.length})` }),
    el('div', { class: 'ct-layouts' }, ...ls.flatMap((l) => {
      const aberto = e.modo === 'fixo' && Number(e.layoutId) === Number(l.id);
      const linha = el('button', { type: 'button', 'aria-pressed': String(aberto), onclick: () => mandar({ modo: 'fixo', layoutId: l.id }) },
        el('span', { text: l.name }), el('span', { class: 'pc-dim', text: nomeDesenho(l.desenho) || (l.orientation === 'port' ? 'em pé' : 'deitado') }));
      if (!aberto || !ds.length) return [linha];
      // o negócio aberto na tela: o layout só dele (Padrão = o do Variado ou o escolhido para todos)
      const proprio = (e.porNegocio || {})[l.id] || 'auto';
      const escolher = (k) => { const pn = { ...(e.porNegocio || {}) }; if (k === 'auto') delete pn[l.id]; else pn[l.id] = k; mandar({ porNegocio: pn }); };
      return [linha, el('div', { class: 'pc-card', style: 'display:grid;gap:8px' },
        el('p', { class: 'pc-dim', text: `Layout de ${l.name}:` }),
        el('div', { class: 'ct-layouts ct-desenhos' }, ...[{ id: 'auto', nome: 'Padrão' }, ...ds].map((d) => el('button', {
          type: 'button', 'aria-pressed': String(proprio === d.id), onclick: () => escolher(d.id),
        }, el('span', { text: d.nome })))))];
    })),
    ls.length ? null : el('p', { class: 'pc-dim', text: 'Nenhum layout na demonstração ainda. Avise a DIGITAL ISP.' }),
    D.demo ? el('div', { class: 'pc-card', style: 'display:grid;gap:10px' },
      el('h2', { text: 'Link da demonstração (para a TV do cliente)' }),
      el('div', { class: 'pc-url', text: D.demo }), qrSvg(D.demo),
      el('div', { class: 'pc-acoes' },
        el('a', { class: 'pc-sec', href: D.demo, target: '_blank', rel: 'noopener', text: 'Abrir' }),
        el('button', { class: 'pc-sec', type: 'button', text: 'Copiar', onclick: () => copiar(D.demo) }),
        el('a', { class: 'pc-sec', href: whatsapp(`Veja como ficam as telas da sua empresa com a DIGITAL ISP: ${D.demo}`), target: '_blank', rel: 'noopener', text: 'WhatsApp' }))) : null,
  ].filter(Boolean));
}

if (!token) box.replaceChildren(el('p', { class: 'pc-erro', text: 'Link de controle incompleto.' }));
else carregar();

/* a versão nova do sistema (06/12): a página é aberta pela versão (/_v/<versão>/…) e fica ligada o dia todo na TV; a cada
   2 minutos confere se a página de agora aponta para outra versão e, se sim, recarrega (senão a TV segue com o código velho) */
const MINHA_VERSAO = (import.meta.url.match(/\/_v\/([^/]+)\//) || [])[1] || null;
if (MINHA_VERSAO) setInterval(async () => {
  try {
    const html = await (await fetch(location.href, { cache: 'no-store', credentials: 'omit' })).text();
    const v = (html.match(/\/_v\/([^/"]+)\//) || [])[1];
    if (v && v !== MINHA_VERSAO) location.reload();
  } catch { /* sem conexão: confere na próxima */ }
}, 120_000);
