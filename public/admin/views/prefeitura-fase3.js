// Painel da Prefeitura, fases 3 e 4 (docs/PREFEITURA.md §10 a §16): as abas Senhas (as filas de cada repartição, o totem e o
// relatório com CSV), Cartões (merenda, escala, vagas, agenda, pauta, avisos da unidade), Vídeos guardados (o que as telas
// tocam sem internet) e Aprovações (a fila da SECOM), mais os campos novos do Padrão da prefeitura (cidade do clima, modo
// eleitoral, aprovação, alerta de emergência do canal e aviso de tela desligada). A casca (abas, janela, tabela) é a de
// views/prefeitura.js, que passa os ajudantes dela em `ui`.
import { el, api, guard, toast, copyText, state, bytes } from '../lib.js';
import { UFS } from '../../shared/br-docs.js';
import { qrSvg } from '../../shared/telas-previa.js';
import { SENHA_MODELOS, filasQueFaltam } from '../../shared/senha-modelos.js'; // a senha em um clique, por segmento

/** Os links de todas as salas juntos: um cartão por sala (nome, QR code, link) e a folha para imprimir e colar em cada porta. */
function todasAsSalas(b, links, rolar = true) {
  b.hidden = false;
  const cards = links.map((l) => el('div', { class: 'pf-sala-link' }, el('b', { text: l.name }), qrSvg(l.url, 'pf-link-qr'), el('div', { class: 'pf-url small', text: l.url }),
    el('div', { class: 'pf-btns left' }, el('button', { class: 'btn small', type: 'button', onclick: () => copyText(l.url) }, 'Copiar'), el('a', { class: 'btn small', href: l.url, target: '_blank', rel: 'noopener noreferrer', text: 'Abrir' }))));
  const imprimir = () => {
    const w = window.open('', '_blank'); if (!w) return;
    const doc = w.document;
    doc.title = 'Links das salas';
    const st = doc.createElement('style');
    st.textContent = 'body{font-family:system-ui,sans-serif;margin:16px}.g{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}.c{border:1px solid #999;border-radius:8px;padding:14px;text-align:center;break-inside:avoid}.c b{font-size:22px;display:block;margin-bottom:8px}.c svg{width:220px;height:220px}.c p{font-size:11px;word-break:break-all}';
    doc.head.append(st);
    const g = doc.createElement('div'); g.className = 'g';
    for (const l of links) { const c = doc.createElement('div'); c.className = 'c'; const t = doc.createElement('b'); t.textContent = l.name; const p = doc.createElement('p'); p.textContent = l.url; c.append(t, qrSvg(l.url, 'q'), p); g.append(c); }
    const h = doc.createElement('h2'); h.textContent = 'Links das salas: o profissional lê o QR code com o celular para chamar e finalizar';
    doc.body.append(h, g);
    setTimeout(() => w.print(), 300);
  };
  b.replaceChildren(el('p', { class: 'dim small', text: 'Os links de todas as salas (ficam guardados aqui: copie, abra ou imprima a folha e cole o QR code na porta de cada consultório).' }),
    el('div', { class: 'pf-btns left' }, el('button', { class: 'btn primary', type: 'button', onclick: imprimir }, 'Imprimir a folha com os QR codes')),
    el('div', { class: 'pf-salas-links' }, ...cards));
  if (rolar) b.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
}

/** Um link gerado (totem, guichê ou sala): o texto, o endereço, o QR code para abrir no celular, copiar e abrir. */
function mostrarLink(b, text, url) {
  b.hidden = false;
  b.replaceChildren(el('div', { class: 'pf-link' },
    qrSvg(url, 'pf-link-qr'),
    el('div', { class: 'pf-link-b' }, el('p', { class: 'dim small', text }), el('div', { class: 'pf-url', text: url }),
      el('div', { class: 'pf-btns left' }, el('button', { class: 'btn small', type: 'button', onclick: () => copyText(url) }, 'Copiar o link'),
        el('a', { class: 'btn small', href: url, target: '_blank', rel: 'noopener noreferrer', text: 'Abrir' })),
      el('p', { class: 'dim small', text: 'Leia o QR code com a câmera do celular para abrir lá. O link fica guardado aqui; gerar outro derruba este.' }))));
}
import { ROOM_KINDS, roomKindLabel, roomStateLabel } from '../../shared/telas-salas.js';
import {
  OFFICE_TYPE, typeShort, LIMITS, CARD_KINDS, CARD_KIND, officeCardKinds, WEEKDAYS, CONTENT_CLASSES, classLabel, RISKS,
} from '../../shared/telas-tipos.js';

const F = { office: '', cardOffice: '', scope: 'default', scopeId: '', report: null, from: '', to: '', reportOffice: '' };
/** replaceChildren sem os vazios (um null entre os filhos sairia escrito "null" na tela). */
const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
const classSelect = (sel = 'utilidade') => el('select', { 'aria-label': 'Classificação' }, ...CONTENT_CLASSES.map((c) => el('option', { value: c.key, text: c.label, selected: c.key === sel })));
const day = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const brDay = (d) => String(d || '').split('-').reverse().join('/');
const minutes = (v) => (v == null ? '—' : `${String(v).replace('.', ',')} min`);
/** Repartição (Painel da Prefeitura, /api/prefeitura) ou unidade (as contas sem o modo prefeitura, /api/tvcorp/rede). */
export const officeWord = (prefixOrBase) => (String(prefixOrBase || '').startsWith('/api/prefeitura') ? 'repartição' : 'unidade');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const ART37 = 'Lembrete (Constituição, art. 37, §1º): a publicidade dos atos e das campanhas dos órgãos públicos é educativa, informativa ou de orientação social, sem nomes, símbolos ou imagens que caracterizem promoção pessoal de autoridades ou servidores.';

/** O aviso do período eleitoral no alto do painel. */
export function electoralBanner(d) {
  const e = d.defaults.electoral;
  if (!d.defaults.electoralOn || !e) return null;
  return el('p', { class: 'pf-banner', role: 'note', text: `Modo eleitoral em vigor (de ${brDay(e.from)} a ${brDay(e.to)}): o conteúdo classificado como institucional (avisos, cartões, alertas e vídeos guardados) está retido e não vai às telas. Nada foi apagado: volta sozinho depois do período. Utilidade pública e emergência seguem normalmente.` });
}

/* ================================================================== Senhas */
/** As partes da tela da chamada de senha (o módulo Senhas, views/senhas.js, mostra uma de cada vez; sem parts, todas). */
export const QUEUE_PARTS = Object.freeze(['contadores', 'rapido', 'filas', 'salas', 'voz', 'ordem', 'totem', 'guiche']);
/** A chamada de senha de uma repartição (ou unidade). prefix: /api/prefeitura (Painel da Prefeitura) ou /api/tvcorp/rede (as
 * unidades da TV corporativa, as mesmas rotas com tvcorp.manage). opts.parts: só estas seções (QUEUE_PARTS); sem parts, a tela
 * inteira de sempre (a janela "Chamada de senha" das unidades). */
export async function paintQueueOffice(box, ui, o, prefix = '/api/prefeitura', opts = {}) {
  const parts = Array.isArray(opts.parts) && opts.parts.length ? new Set(opts.parts) : null;
  const has = (p) => !parts || parts.has(p);
  const q = await api(`${prefix}/offices/${o.id}/queue`);
  const base = `${prefix}/offices/${o.id}/queue`;
  const again = () => paintQueueOffice(box, ui, o, prefix, opts);
  const pal = officeWord(prefix);
  const c = q.config;
  const title = el('input', { type: 'text', maxlength: String(LIMITS.queueTitle), value: c.title });
  const chk = (v) => el('input', { type: 'checkbox', checked: v });
  const voice = chk(c.voice); const showName = chk(c.showName); const risk = chk(c.risk); const print = chk(c.print);
  const ratio = el('input', { type: 'number', min: String(LIMITS.queueRatioMin), max: String(LIMITS.queueRatioMax), step: '1', value: String(c.ratio) });
  const sName = el('input', { type: 'text', maxlength: String(LIMITS.queueServiceName), placeholder: 'Ex.: Atendimento geral', 'aria-label': 'Nome da fila' });
  const sPrefix = el('input', { type: 'text', maxlength: String(LIMITS.queuePrefix), placeholder: 'A', 'aria-label': 'Letra da senha', class: 'pf-short' });
  const sPrio = chk(true);
  // cada link aparece logo abaixo do botão dele (o do totem e o do guichê; o das salas fica na etapa 3)
  const urlBox = el('div', { class: 'pf-keybox pf-kb-totem', hidden: true });
  const guicheBox = el('div', { class: 'pf-keybox pf-kb-guiche', hidden: true });
  const roomsBox = el('div', {});
  // DIGITAL ISP · começar rápido: o segmento cria as filas e ajusta o painel (o resto fica em "Mais opções")
  const aplicarModelo = (m) => guard(async () => {
    const falta = filasQueFaltam(m, q.services);
    if (q.services.length && !confirm(`Usar o modelo "${m.label}"? ${falta.length ? `Entram as filas: ${falta.map((s) => `${s.prefix} (${s.name})`).join(', ')}.` : 'As filas dele já existem.'} As filas que já estão aqui continuam.${m.layout ? ` O painel da TV desta ${pal} passa a ser o de Pedidos.` : ''}`)) return;
    for (const s of falta) await api(`${base}/services`, { method: 'POST', body: { name: s.name, prefix: s.prefix, priority: s.priority } });
    await api(`${base}/config`, { method: 'PUT', body: { title: m.title, ratio: c.ratio, voice: m.voice, showName: c.showName, risk: m.risk, print: m.print } });
    // o modo Pedidos (Lanchonete): os textos do cartão "pronto" e da faixa, e o painel "Pedidos" (queue-pedidos) na TV da unidade
    if (m.orders) await api(`${base}/orders/config`, { method: 'PUT', body: { ...m.orders } });
    if (m.layout) await api(`${prefix}/offices/${o.id}`, { method: 'PATCH', body: { config: { layout: m.layout } } });
    toast(m.layout
      ? `Pronto: modo Pedidos configurado. A TV da ${pal} mostra PREPARANDO | PRONTO (se o grupo ou a própria tela tiver outro layout, troque lá para "Pedidos"). Lance os pedidos em Senhas → Pedidos ou no link do guichê.`
      : `Pronto: senha de ${m.label.toLowerCase()} configurada. Abra o link do totem na entrada e o do guichê no computador do atendente.`);
    await again();
  });
  const rapido = el('div', { class: 'pf-senha-rapido' },
    el('div', { class: 'label', text: q.services.length ? 'Trocar ou completar pelo modelo do segmento' : 'Começar rápido: escolha o seu tipo de atendimento' }),
    el('p', { class: 'dim small', text: 'Um clique cria as filas certas (com a senha prioritária da lei onde precisa), liga a voz e a impressão no totem e gera os links do totem e do guichê. Dá para mudar tudo depois.' }),
    el('div', { class: 'pf-senha-modelos' }, ...SENHA_MODELOS.map((m) => el('button', { class: 'pf-senha-modelo', type: 'button', title: m.desc, onclick: aplicarModelo(m) },
      el('span', { class: 'pf-sm-ic', text: m.icon }), el('b', { text: m.label }), el('span', { class: 'dim small', text: `${m.services.map((s) => s.name).join(' · ')}${m.layout ? ' · painel Pedidos na TV' : ''}` })))));
  const rows = q.services.map((s) => el('tr', { class: s.active ? '' : 'pf-gone' },
    el('td', {}, el('b', { text: s.prefix })), el('td', { text: s.name }), el('td', { text: s.priority ? `${s.prefix}P: com prioritária` : 'sem prioritária' }), el('td', { text: s.active ? 'ativa' : 'desativada' }),
    el('td', { class: 'pf-actions' },
      el('button', { class: 'btn small', type: 'button', onclick: guard(async () => { await api(`${base}/services/${s.id}`, { method: 'PATCH', body: { active: !s.active } }); await again(); }) }, s.active ? 'Desativar' : 'Reativar'),
      el('button', { class: 'btn small danger', type: 'button', onclick: guard(async () => { if (!confirm(`Remover a fila "${s.name}"? Com histórico, ela fica desativada (o relatório ainda a mostra).`)) return; await api(`${base}/services/${s.id}`, { method: 'DELETE' }); await again(); }) }, 'Remover'))));
  // cada parte da tela (QUEUE_PARTS); a janela das unidades e o Painel da Prefeitura mostram todas, o módulo Senhas uma de cada vez
  const salvarCfg = () => el('div', { class: 'pf-btns left' }, el('button', { class: 'btn primary', type: 'button', onclick: guard(async () => { await api(`${base}/config`, { method: 'PUT', body: { title: title.value, ratio: Number(ratio.value), voice: voice.checked, showName: showName.checked, risk: risk.checked, print: print.checked } }); toast('Configuração da senha salva. As telas trocam em até 10 segundos.'); await again(); }) }, 'Salvar configuração'));
  const campoTitulo = ui.f('Título do painel de senha', title);
  const campoRatio = ui.f('Senhas normais para cada prioritária', ratio, 'A prioridade legal (60+, gestantes, pessoas com deficiência, lactantes, criança de colo) é intercalada: depois de N normais, a vez é de uma prioritária. Quem tem 80 anos ou mais passa à frente das outras prioridades.');
  const campoVoz = el('label', { class: 'pf-check' }, voice, el('span', { text: 'A tela fala a senha e o guichê' }));
  const campoNome = el('label', { class: 'pf-check' }, showName, el('span', { text: 'Mostrar (e falar) o primeiro nome e a inicial do sobrenome no lugar da senha, quando o nome foi informado' }));
  const campoRisco = el('label', { class: 'pf-check' }, risk, el('span', { text: `Classificação de risco por cor (${RISKS.map((r) => r.key).join(', ')}): a ordem de chamada passa a ser a da cor e, depois, a chegada` }));
  const campoPrint = el('label', { class: 'pf-check' }, print, el('span', { text: 'O totem imprime a senha (pela impressão do navegador do aparelho)' }));
  const secContadores = () => el('div', { class: 'pf-counters' },
    el('div', { class: 'pf-count' }, el('b', { text: String(q.waiting.length) }), el('span', { text: 'esperando agora' })),
    el('div', { class: 'pf-count on' }, el('b', { text: String(q.serving.length) }), el('span', { text: 'em atendimento' })),
    el('div', { class: 'pf-count' }, el('b', { text: q.calls[0]?.ticket || '—' }), el('span', { text: q.calls[0] ? `última chamada · ${q.calls[0].desk}` : 'nenhuma chamada hoje' })),
    q.config.risk ? el('div', { class: `pf-count${q.overdue ? ' off' : ''}` }, el('b', { text: String(q.overdue || 0) }), el('span', { text: 'passaram do tempo-alvo' })) : null,
    (q.support || []).length ? el('div', { class: 'pf-count off' }, el('b', { text: String(q.support.length) }), el('span', { text: 'pedidos de apoio abertos' })) : null);
  const secFilas = () => [
    el('div', { class: 'label', text: '1. Filas (a letra é o começo da senha: A001; a prioritária leva um P: AP001)' }),
    rows.length ? ui.table(['Letra', 'Fila', 'Prioridade', 'Situação', ''], rows) : el('p', { class: 'dim small', text: 'Nenhuma fila ainda. Crie ao menos uma para emitir senhas.' }),
    el('div', { class: 'pf-bar' }, sName, sPrefix, el('label', { class: 'pf-check' }, sPrio, el('span', { text: 'Tem senha prioritária' })),
      el('button', { class: 'btn primary', type: 'button', onclick: guard(async () => { await api(`${base}/services`, { method: 'POST', body: { name: sName.value, prefix: sPrefix.value, priority: sPrio.checked } }); toast('Fila criada.'); await again(); }) }, '+ Adicionar fila'))];
  // a ordem de configurar (pedido do dono): filas, grupos e salas; depois a ordem de chamada, o totem e o guichê
  // o que é de quem precisa de mais: salas e consultórios, a ordem de chamada, o risco e o nome (fechado por padrão)
  const secMais = () => el('details', { class: 'pf-senha-mais' }, el('summary', {}, el('b', { text: 'Mais opções' }), el('span', { class: 'dim small', text: ' · salas e consultórios, título do painel, ordem das prioritárias, voz, nome na tela, risco por cor e impressão' })),
    roomsBox,
    el('div', { class: 'label', text: '4. Na tela e na ordem de chamada' }),
    el('div', { class: 'pf-grid' }, campoTitulo, campoRatio, campoVoz, campoNome, campoRisco, campoPrint, salvarCfg()));
  const secVoz = () => [el('div', { class: 'label', text: 'Na tela: o título do painel, a voz, o nome e a impressão do totem' }), el('div', { class: 'pf-grid' }, campoTitulo, campoVoz, campoNome, campoPrint, salvarCfg())];
  const secOrdem = () => [el('div', { class: 'label', text: 'Ordem de chamada: a intercalação das prioritárias e a classificação de risco' }), el('div', { class: 'pf-grid' }, campoRatio, campoRisco, salvarCfg())];
  const secTotem = () => [
    el('div', { class: 'label', text: '5. Totem: onde o cliente tira a senha (tablet ou tela de toque na entrada)' }),
    el('p', { class: 'dim small', text: q.totem.on ? `Totem ligado desde ${ui.when(q.totem.at)}. O endereço não fica guardado: se perdeu, gere outro (o anterior deixa de valer). O endereço do totem só emite senha: não abre o link de controle nem vê a fila.` : `O totem tem um endereço próprio, que só emite senha (não é o link de controle e não precisa da senha da ${pal}). A emissão tem freio contra abuso.` }),
    el('div', { class: 'pf-btns left' },
      el('button', { class: 'btn', type: 'button', disabled: !q.enabled, onclick: guard(async () => {
        if (q.totem.on && !confirm('Gerar outro endereço? O totem que está aberto para de emitir senhas.')) return;
        const r = await api(`${base}/totem`, { method: 'POST', body: {} });
        await again();
        const b = box.querySelector('.pf-kb-totem'); if (!b) return; b.hidden = false; b.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        mostrarLink(b, 'O link do totem: abra no tablet ou computador da entrada (é ali que o cliente tira a senha).', r.url);
      }) }, q.totem.on ? 'Gerar outro link e QR code do totem' : 'Gerar o link e QR code do totem'),
      q.totem.on ? el('button', { class: 'btn danger', type: 'button', onclick: guard(async () => { if (!confirm('Desligar o totem?')) return; await api(`${base}/totem`, { method: 'DELETE' }); toast('Totem desligado.'); await again(); }) }, 'Desligar o totem') : null),
    urlBox];
  // o endereço do guichê: só chama e dá andamento à senha (sem usuário nem senha; não emite e não abre o painel da repartição)
  const secGuiche = () => [
    el('div', { class: 'label', text: '6. Guichê: onde o atendente chama a senha (o computador de cada atendente)' }),
    el('p', { class: 'dim small', text: q.guiche?.on ? `Endereço do guichê ligado desde ${ui.when(q.guiche.at)}. Ele não fica guardado: se perdeu, gere outro (o anterior deixa de valer).` : 'Um endereço próprio, sem usuário nem senha, que só chama a próxima senha, repete, marca "não compareceu", finaliza e encaminha. Não emite senha, não escreve avisos nem alertas.' }),
    el('div', { class: 'pf-btns left' },
      el('button', { class: 'btn', type: 'button', disabled: !q.enabled, onclick: guard(async () => {
        if (q.guiche?.on && !confirm('Gerar outro endereço? Os guichês abertos com o endereço de antes param de chamar.')) return;
        const r = await api(`${base}/guiche`, { method: 'POST', body: {} });
        await again();
        const b = box.querySelector('.pf-kb-guiche'); if (!b) return; b.hidden = false; b.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        mostrarLink(b, 'O link do guichê: abra no computador de cada atendente (é ali que ele chama a senha).', r.url);
      }) }, q.guiche?.on ? 'Gerar outro link e QR code do guichê' : 'Gerar o link e QR code do guichê'),
      q.guiche?.on ? el('button', { class: 'btn danger', type: 'button', onclick: guard(async () => { if (!confirm('Desligar o endereço do guichê?')) return; await api(`${base}/guiche`, { method: 'DELETE' }); toast('Endereço do guichê desligado.'); await again(); }) }, 'Desligar') : null),
    guicheBox];
  put(box,
    q.enabled ? null : el('p', { class: 'pf-banner', text: pal === 'repartição' ? 'A chamada de senha está desligada nesta repartição. Ligue o módulo "Chamada de senha" em Repartições → Editar.' : 'A chamada de senha está desligada nesta unidade. Ligue em Senhas → Configurações.' }),
    has('contadores') ? secContadores() : null,
    has('rapido') ? rapido : null,
    has('filas') ? secFilas() : null,
    parts ? null : secMais(),
    parts?.has('salas') ? roomsBox : null,
    parts?.has('voz') ? secVoz() : null,
    parts?.has('ordem') ? secOrdem() : null,
    has('totem') ? secTotem() : null,
    has('guiche') ? secGuiche() : null,
    parts ? null : el('p', { class: 'dim small', text: pal === 'repartição' ? 'Emitir pela recepção, chamar, repetir, encaminhar e finalizar são feitos na página de controle da repartição (o link de controle, em Repartições).' : 'Emitir pela recepção, chamar, repetir, encaminhar e finalizar são feitos na página de controle da unidade (o link de controle) ou no menu Senhas → Guichês.' }));
  if (has('salas')) await paintRooms(roomsBox, ui, o, base);
  // DIGITAL ISP: os links ficam à vista (guardados no servidor); o que ainda não existe nasce sozinho ao abrir
  const L = q.links || {};
  if (q.enabled && q.services?.length && (!q.totem.on || !q.guiche?.on) && !o._linksAuto) {
    o._linksAuto = true; // uma vez por abertura da janela (se falhar, não fica tentando)
    if (!q.totem.on) await api(`${base}/totem`, { method: 'POST', body: {} }).catch(() => null);
    if (!q.guiche?.on) await api(`${base}/guiche`, { method: 'POST', body: {} }).catch(() => null);
    return again();
  }
  if (q.totem.on && L.totem && has('totem')) mostrarLink(urlBox, 'O link do totem: abra no tablet ou computador da entrada (é ali que o cliente tira a senha).', L.totem);
  if (q.guiche?.on && L.guiche && has('guiche')) mostrarLink(guicheBox, 'O link do guichê: abra no computador de cada atendente (é ali que ele chama a senha).', L.guiche);
}
/** §26 a §31: as salas e consultórios da repartição, os grupos (com o automático) e o endereço de cada sala; os indicadores em CSV. */
async function paintRooms(box, ui, o, base) {
  let r = await api(`${base}/rooms`);
  const semLink = r.rooms.filter((x) => x.active && !x.link.on && !(o._salasAuto || new Set()).has(x.id));
  if (semLink.length) {
    o._salasAuto = new Set([...(o._salasAuto || []), ...semLink.map((x) => x.id)]); // cada sala uma vez por abertura
    for (const x of semLink) await api(`${base}/rooms/${x.id}/link`, { method: 'POST', body: {} }).catch(() => null);
    r = await api(`${base}/rooms`);
  }
  const again = () => paintRooms(box, ui, o, base);
  const keyBox = el('div', { class: 'pf-keybox', hidden: true });
  const panicBox = el('div', {});
  // a grade com o QR code de cada sala (o link guardado), sempre à vista
  const gradeSalas = el('div', { class: 'pf-keybox' });
  const comLink = r.rooms.filter((x) => x.active && x.url);
  if (comLink.length) todasAsSalas(gradeSalas, comLink.map((x) => ({ name: x.name, url: x.url })), false); else gradeSalas.hidden = true;
  const groupSel = (cur) => el('select', { 'aria-label': 'Grupo' }, ui.opt('', 'Sem grupo', cur == null), ...r.groups.map((g) => ui.opt(g.id, g.name, g.id === cur)));
  const rName = el('input', { type: 'text', maxlength: '40', placeholder: 'Ex.: Consultório 3', 'aria-label': 'Nome da sala' });
  const rKind = el('select', { 'aria-label': 'Tipo da sala' }, ...ROOM_KINDS.map((k) => ui.opt(k.key, k.label, k.key === 'consultorio')));
  const rGroup = groupSel(null);
  const gName = el('input', { type: 'text', maxlength: '40', placeholder: 'Ex.: Clínico geral', 'aria-label': 'Nome do grupo' });
  const gChecks = r.services.filter((x) => x.active).map((x) => el('label', { class: 'pf-check' }, el('input', { type: 'checkbox', value: String(x.id) }), el('span', { text: x.name })));
  const gAuto = el('input', { type: 'checkbox' });
  const showUrl = (text, url) => { const b = box.querySelector('.pf-keybox') || keyBox; mostrarLink(b, text, url); b.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); };
  const csv = guard(async () => {
    const res = await fetch(`${base}/indicators?format=csv&by=day`, { headers: { 'x-admin-token': state.token || '' }, cache: 'no-store' });
    if (!res.ok) throw new Error('Não foi possível gerar o CSV.');
    const a = el('a', { href: URL.createObjectURL(await res.blob()), download: `indicadores-${o.name}.csv` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  put(box,
    el('div', { class: 'label', text: '2. Grupos de salas (as salas que atendem as mesmas filas; chamada em rodízio)' }),
    r.groups.length ? ui.table(['Grupo', 'Filas', 'Modo', ''], r.groups.map((g) => el('tr', {},
      el('td', { text: g.name }), el('td', { text: g.serviceIds.map((id) => r.services.find((x) => x.id === id)?.name || '?').join(', ') }), el('td', { text: g.auto ? 'automático' : 'manual' }),
      el('td', { class: 'pf-actions' },
        el('button', { class: 'btn small', type: 'button', onclick: guard(async () => { await api(`${base}/room-groups/${g.id}`, { method: 'PATCH', body: { auto: !g.auto } }); await again(); }) }, g.auto ? 'Desligar automático' : 'Ligar automático'),
        el('button', { class: 'btn small danger', type: 'button', onclick: guard(async () => { if (!confirm(`Remover o grupo "${g.name}"?`)) return; await api(`${base}/room-groups/${g.id}`, { method: 'DELETE' }); await again(); }) }, 'Remover'))))) : el('p', { class: 'dim small', text: 'Nenhum grupo ainda. Um grupo junta as salas que atendem as mesmas filas (ex.: Clínico geral = Consultórios 1, 2 e 3).' }),
    el('div', { class: 'pf-bar' }, gName, ...gChecks, el('label', { class: 'pf-check' }, gAuto, el('span', { text: 'automático' })),
      el('button', { class: 'btn', type: 'button', onclick: guard(async () => {
        // o grupo junta salas que atendem as mesmas filas: sem fila marcada (ou sem fila criada) não há grupo
        if (!gChecks.length) throw new Error('Crie primeiro uma fila (em Filas, acima): o grupo diz quais filas as salas dele atendem.');
        if (!gChecks.some((l) => l.querySelector('input').checked)) throw new Error('Marque ao menos uma fila que o grupo atende (as caixinhas ao lado do nome).');
        await api(`${base}/room-groups`, { method: 'POST', body: { name: gName.value, serviceIds: gChecks.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => Number(i.value)), auto: gAuto.checked } }); toast('Grupo criado.'); await again(); }) }, '+ Adicionar grupo')),
    el('div', { class: 'label', text: '3. Salas e consultórios (o nome da sala vai à tela: "Consultório 3")' }),
    el('p', { class: 'dim small', text: 'Cada sala tem o seu link (botão "Gerar link e QR code da sala" na linha dela): o profissional abre no celular ou computador do consultório e, ali, chama o paciente, finaliza o atendimento (a senha sai) e chama o próximo.' }),
    r.rooms.length ? ui.table(['Sala', 'Tipo', 'Grupo', 'Situação', ''], r.rooms.map((x) => el('tr', { class: x.active ? '' : 'pf-gone' },
      el('td', { text: x.name }), el('td', { text: roomKindLabel(x.kind) }), el('td', { text: r.groups.find((g) => g.id === x.groupId)?.name || '—' }),
      el('td', { text: x.active ? `${roomStateLabel(x.state)}${x.ticket ? ` · ${x.ticket.code}` : ''}` : 'desativada' }),
      el('td', { class: 'pf-actions' },
        el('button', { class: 'btn small', type: 'button', onclick: guard(async () => { if (x.link.on && !confirm(`Gerar outro endereço para "${x.name}"? O de antes deixa de valer.`)) return; const u = await api(`${base}/rooms/${x.id}/link`, { method: 'POST', body: {} }); await again(); showUrl(`O link de "${x.name}": o profissional abre no celular ou computador da sala para chamar o paciente, finalizar o atendimento e chamar o próximo.`, u.url); }) }, x.link.on ? 'Gerar outro link e QR code' : 'Gerar link e QR code da sala'),
        x.link.on ? el('button', { class: 'btn small', type: 'button', onclick: guard(async () => { if (!confirm(`Revogar o endereço de "${x.name}"?`)) return; await api(`${base}/rooms/${x.id}/link`, { method: 'DELETE' }); await again(); }) }, 'Revogar') : null,
        el('button', { class: 'btn small', type: 'button', onclick: guard(async () => { await api(`${base}/rooms/${x.id}`, { method: 'PATCH', body: { active: !x.active } }); await again(); }) }, x.active ? 'Desativar' : 'Reativar'),
        el('button', { class: 'btn small danger', type: 'button', onclick: guard(async () => { if (!confirm(`Remover a sala "${x.name}"?`)) return; await api(`${base}/rooms/${x.id}`, { method: 'DELETE' }); await again(); }) }, 'Remover'))))) : el('p', { class: 'dim small', text: 'Nenhuma sala ainda.' }),
    el('div', { class: 'pf-bar' }, rName, rKind, rGroup, el('button', { class: 'btn primary', type: 'button', onclick: guard(async () => {
      // a sala nasce com o link dela: o profissional abre (QR code) e chama, pausa e finaliza cada paciente
      const nova = await api(`${base}/rooms`, { method: 'POST', body: { name: rName.value, kind: rKind.value, groupId: rGroup.value ? Number(rGroup.value) : null } });
      const sala = nova?.room || nova;
      const link = sala?.id ? await api(`${base}/rooms/${sala.id}/link`, { method: 'POST', body: {} }).catch(() => null) : null;
      toast('Sala criada.'); await again();
      if (link?.url) showUrl(`O link de "${sala.name || rName.value}": o profissional abre no celular ou computador da sala para chamar o paciente, pausar, finalizar o atendimento e chamar o próximo.`, link.url);
    }) }, '+ Adicionar sala')),
    el('div', { class: 'pf-btns left' }, el('button', { class: 'btn primary', type: 'button', onclick: guard(async () => {
      const salas = r.rooms.filter((x) => x.active);
      if (!salas.length) throw new Error('Cadastre primeiro as salas (o nome, por exemplo Consultório 1, e "+ Adicionar sala"): cada sala ganha o link dela.');
      if (salas.some((x) => x.link.on) && !confirm('Gerar os links de todas as salas? Os links de antes deixam de valer (abra os novos em cada consultório).')) return;
      const links = [];
      for (const x of salas) links.push({ name: x.name, url: (await api(`${base}/rooms/${x.id}/link`, { method: 'POST', body: {} })).url });
      await again();
      todasAsSalas(box.querySelector('.pf-keybox') || keyBox, links);
    }) }, 'Gerar os links de todas as salas (com QR code)')),
    keyBox,
    gradeSalas,
    el('p', { class: 'dim small', text: `Etapas do atendimento: ${r.upa.flow.length ? r.upa.flow.map((x) => x.name || r.services.find((y) => y.id === x.serviceId)?.name).join(' → ') : 'não configuradas'}. QR do acompanhante: ${r.upa.follow ? 'ligado' : 'desligado'}. As etapas, o QR, a espera estimada e os pedidos de apoio se configuram na página de controle da ${officeWord(base)}, aba Salas e consultórios.` }),
    el('div', { class: 'pf-btns left' }, el('button', { class: 'btn', type: 'button', onclick: csv }, 'Indicadores dos últimos 7 dias (CSV)')),
    panicBox);
  // DIGITAL ISP: os pânicos acionados nas salas, com a gravação de 2 minutos (ouvir aqui) e o encerrar
  api(`${base}/panic`).then((p) => {
    const lista = p?.panic || [];
    put(panicBox, el('div', { class: 'label', text: `Pânicos acionados nas salas (${lista.length})` }),
      lista.length ? ui.table(['Sala', 'Quando', 'Situação', 'Gravação', ''], lista.map((x) => el('tr', {},
        el('td', { text: x.room }), el('td', { text: ui.when(x.at) }), el('td', { text: x.closedAt ? `encerrado ${ui.when(x.closedAt)}${x.closedBy ? ` por ${x.closedBy}` : ''}` : 'ABERTO' }),
        el('td', {}, x.audio ? el('button', { class: 'btn small', type: 'button', onclick: guard(async (e) => { const r = await api(`${base}/panic/${x.id}/audio`); const bin = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)); const au = el('audio', { controls: true, src: URL.createObjectURL(new Blob([bin], { type: r.mime })) }); e.currentTarget.replaceWith(au); au.play?.().catch(() => {}); }) }, 'Ouvir') : el('span', { class: 'dim small', text: '—' })),
        el('td', {}, x.closedAt ? null : el('button', { class: 'btn small danger', type: 'button', onclick: guard(async () => { await api(`${base}/panic/${x.id}/close`, { method: 'POST', body: {} }); await again(); }) }, 'Encerrar'))))) : el('p', { class: 'dim small', text: 'Nenhum pânico acionado.' }));
  }).catch(() => {});
}

/** O relatório das senhas (JSON e CSV). prefix: /api/prefeitura ou /api/tvcorp/rede (o módulo Senhas, views/senhas.js). */
export async function paintReport(box, ui, prefix = '/api/prefeitura') {
  const d = ui.data();
  const today = day(Date.now());
  if (!F.to) { F.to = today; F.from = day(Date.now() - 6 * 86400000); }
  const from = el('input', { type: 'date', value: F.from, max: today, 'aria-label': 'Primeiro dia' });
  const to = el('input', { type: 'date', value: F.to, max: today, 'aria-label': 'Último dia' });
  // sem o modo prefeitura (/api/tvcorp/rede) a conta tem unidades, não repartições
  const pal = officeWord(prefix);
  const office = el('select', { 'aria-label': cap(pal) }, ui.opt('', pal === 'repartição' ? 'Todas as repartições' : 'Todas as unidades', !F.reportOffice), ...d.offices.map((o) => ui.opt(o.id, o.name, String(o.id) === F.reportOffice)));
  const out = el('div', {});
  const query = () => `from=${F.from}&to=${F.to}${F.reportOffice ? `&officeId=${F.reportOffice}` : ''}`;
  const load = guard(async () => {
    F.from = from.value; F.to = to.value; F.reportOffice = office.value;
    const r = await api(`${prefix}/queue/report?${query()}`);
    put(out, 
      el('p', { class: 'dim small', text: `De ${brDay(r.from)} a ${brDay(r.to)}: ${r.totals.issued} senha(s) emitida(s), ${r.totals.served} atendida(s), ${r.totals.noshow} não compareceram. O histórico fica ${r.keepDays} dias.` }),
      r.rows.length ? ui.table(['Dia', cap(pal), 'Fila', 'Emitidas', 'Prioritárias', 'Atendidas', 'Não compareceram', 'Espera média', 'Atendimento médio'], r.rows.map((x) => el('tr', {},
        el('td', { text: brDay(x.day) }), el('td', { text: x.office }), el('td', { text: `${x.service}${x.prefix ? ` (${x.prefix})` : ''}` }), el('td', { text: String(x.issued) }), el('td', { text: String(x.priority) }),
        el('td', { text: String(x.served) }), el('td', { text: String(x.noshow) }), el('td', { text: minutes(x.avgWaitMin) }), el('td', { text: minutes(x.avgServiceMin) }))))
        : el('p', { class: 'dim small', text: 'Nenhuma senha no período.' }));
  });
  // o CSV vem com a sessão do painel (vira um arquivo baixado por esta página)
  const csv = guard(async () => {
    F.from = from.value; F.to = to.value; F.reportOffice = office.value;
    const res = await fetch(`${prefix}/queue/report?${query()}&format=csv`, { headers: { 'x-admin-token': state.token || '' }, cache: 'no-store' });
    if (!res.ok) throw new Error('Não foi possível gerar o CSV.');
    const a = el('a', { href: URL.createObjectURL(await res.blob()), download: `senhas-${F.from}-a-${F.to}.csv` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  put(box, el('div', { class: 'pf-bar' }, from, to, office, el('button', { class: 'btn', type: 'button', onclick: load }, 'Ver'), el('button', { class: 'btn', type: 'button', onclick: csv }, 'Exportar CSV')), out);
  await load();
}
export async function paintSenhas(box, ui) {
  const d = ui.data();
  const list = d.offices.filter((o) => o.modules.senha);
  if (!list.some((o) => String(o.id) === F.office)) F.office = list[0] ? String(list[0].id) : '';
  const officeBox = el('div', { class: 'pf-sub' }); const reportBox = el('div', { class: 'pf-sub' });
  const pick = el('select', { 'aria-label': 'Repartição', onchange: guard(async (e) => { F.office = e.target.value; await paintQueueOffice(officeBox, ui, d.offices.find((o) => String(o.id) === F.office)); }) },
    ...list.map((o) => ui.opt(o.id, `${o.name} · ${typeShort(o.type)}`, String(o.id) === F.office)));
  put(box, 
    el('p', { class: 'dim small', text: 'A chamada de senha de cada repartição: as filas, a ordem de chamada, o totem de retirada e o que a tela mostra (layout "Chamada de senha" ou o bloco "Senha atual" na lateral). A chamada chega à tela em menos de 2 segundos.' }),
    list.length ? el('div', { class: 'pf-bar' }, el('span', { class: 'label', text: 'Repartição' }), pick) : el('p', { class: 'dim', text: 'Nenhuma repartição com a chamada de senha ligada. Ligue o módulo em Repartições → Editar (UBS, UPA, hospital, CRAS, Central do Cidadão e SINE já nascem com ele).' }),
    officeBox,
    el('div', { class: 'label', text: 'Relatório: senhas emitidas, espera e atendimento por repartição, fila e dia' }), reportBox);
  if (F.office) await paintQueueOffice(officeBox, ui, d.offices.find((o) => String(o.id) === F.office));
  await paintReport(reportBox, ui);
}

/* ================================================================== Cartões */
function editCard(ui, o, kinds, c, done) {
  const kind = el('select', {}, ...CARD_KINDS.filter((k) => kinds.includes(k.key)).map((k) => ui.opt(k.key, k.label, c?.kind === k.key)));
  const title = el('input', { type: 'text', maxlength: String(LIMITS.cardTitle), value: c?.title || '' });
  const lines = el('textarea', { rows: '6' }); lines.value = (c?.lines || []).join('\n');
  const weekday = el('select', {}, ui.opt('', 'Todos os dias', c?.weekday == null), ...WEEKDAYS.map((w, i) => ui.opt(i, w, c?.weekday === i)));
  const from = el('input', { type: 'date', value: c?.dateFrom || '' }); const to = el('input', { type: 'date', value: c?.dateTo || '' });
  const seconds = el('input', { type: 'number', min: String(LIMITS.cardSecondsMin), max: String(LIMITS.cardSecondsMax), step: '1', value: String(c?.seconds ?? LIMITS.cardSeconds) });
  const sort = el('input', { type: 'number', min: '-999', max: '999', step: '1', value: String(c?.sort ?? 0) });
  const cls = classSelect(c?.class);
  const hint = el('small', { class: 'dim' });
  const sync = () => { const k = CARD_KIND[kind.value]; title.placeholder = k.title; hint.textContent = `${k.hint} Até ${LIMITS.cardLines} linhas de ${LIMITS.cardLine} letras.`; };
  kind.addEventListener('change', sync); sync();
  ui.dialog(c ? `Cartão · ${c.title}` : `Novo cartão · ${o.name}`, el('div', { class: 'pf-grid' },
    ui.f('Tipo', kind), ui.f('Título', title, 'Vazio: o título do modelo.'), el('label', { class: 'pf-f' }, el('span', { text: 'Linhas' }), lines, hint),
    ui.f('Dia da semana', weekday, 'Com o dia marcado, o cartão só vai à tela naquele dia (o cardápio de cada dia).'),
    el('div', { class: 'pf-grid two' }, ui.f('Vale de (opcional)', from), ui.f('até (opcional)', to)),
    el('div', { class: 'pf-grid two' }, ui.f('Segundos na tela', seconds), ui.f('Ordem', sort)),
    ui.f('Classificação', cls, 'Institucional: fica retido no período eleitoral.')), {
    save: async () => {
      const body = { kind: kind.value, title: title.value, lines: lines.value.split('\n').map((s) => s.trim()).filter(Boolean), weekday: weekday.value === '' ? null : Number(weekday.value), dateFrom: from.value || null, dateTo: to.value || null, seconds: Number(seconds.value), sort: Number(sort.value) || 0, class: cls.value };
      if (c) await api(`/api/prefeitura/offices/${o.id}/cards/${c.id}`, { method: 'PATCH', body }); else await api(`/api/prefeitura/offices/${o.id}/cards`, { method: 'POST', body });
      toast('Cartão salvo. As telas trocam em até 10 segundos.');
      await done();
    },
  });
}
export async function paintCartoes(box, ui) {
  const d = ui.data();
  if (!d.offices.some((o) => String(o.id) === F.cardOffice)) F.cardOffice = d.offices[0] ? String(d.offices[0].id) : '';
  const listBox = el('div', { class: 'pf-sub' });
  const paintList = async () => {
    const o = d.offices.find((x) => String(x.id) === F.cardOffice);
    if (!o) { put(listBox); return; }
    const r = await api(`/api/prefeitura/offices/${o.id}/cards`);
    const kinds = officeCardKinds(o.modules);
    const today = new Date().getDay();
    const rows = r.cards.map((c) => el('tr', {},
      el('td', {}, el('span', { class: 'pf-chip', text: CARD_KIND[c.kind]?.label || c.kind }), !kinds.includes(c.kind) ? el('div', { class: 'dim small', text: 'módulo desligado: não vai à tela' }) : null),
      el('td', {}, el('b', { text: c.title }), el('div', { class: 'dim small', text: c.lines.join(' · ').slice(0, 160) })),
      el('td', { text: c.weekday == null ? 'todos os dias' : `${WEEKDAYS[c.weekday]}${c.weekday === today ? ' (hoje)' : ''}` }),
      el('td', { text: c.dateFrom || c.dateTo ? `${brDay(c.dateFrom) || '…'} a ${brDay(c.dateTo) || '…'}` : '—' }),
      el('td', { text: classLabel(c.class) }),
      el('td', { class: 'pf-actions' },
        el('button', { class: 'btn small', type: 'button', onclick: () => editCard(ui, o, kinds, c, paintList) }, 'Editar'),
        el('button', { class: 'btn small danger', type: 'button', onclick: guard(async () => { if (!confirm(`Excluir o cartão "${c.title}"?`)) return; await api(`/api/prefeitura/offices/${o.id}/cards/${c.id}`, { method: 'DELETE' }); await paintList(); }) }, 'Excluir'))));
    put(listBox, 
      el('div', { class: 'pf-btns left' }, el('button', { class: 'btn primary', type: 'button', onclick: () => editCard(ui, o, kinds, null, paintList) }, '+ Novo cartão'),
        el('span', { class: 'dim small', text: `Tipos desta repartição (${OFFICE_TYPE[o.type]?.short || o.type}): ${kinds.map((k) => CARD_KIND[k].label).join(', ')}. Os outros ligam pelos módulos, em Repartições → Editar.` })),
      rows.length ? ui.table(['Tipo', 'Cartão', 'Dia', 'Período', 'Classificação', ''], rows) : el('p', { class: 'dim', text: 'Nenhum cartão nesta repartição.' }));
  };
  put(box, 
    el('p', { class: 'dim small', text: `Os cartões de informação se revezam na coluna lateral da tela (layouts com lateral) e abaixo das senhas (layout de senha). Cada tela recebe até ${LIMITS.cardsSent} cartões da repartição dela; a própria repartição também os edita pelo link de controle.` }),
    d.offices.length ? el('div', { class: 'pf-bar' }, el('span', { class: 'label', text: 'Repartição' }), el('select', { 'aria-label': 'Repartição', onchange: guard(async (e) => { F.cardOffice = e.target.value; await paintList(); }) }, ...d.offices.map((o) => ui.opt(o.id, `${o.name} · ${typeShort(o.type)}`, String(o.id) === F.cardOffice))))
      : el('p', { class: 'dim', text: 'Cadastre uma repartição primeiro.' }),
    listBox);
  await paintList();
}

/* ================================================================== Sem internet: vídeos guardados e a imagem de reserva */
export async function paintVideos(box, ui) {
  const d = ui.data();
  const r = await api('/api/prefeitura/offline');
  const scopeId = () => (F.scope === 'default' ? 0 : Number(F.scopeId) || 0);
  const mine = () => r.items.filter((x) => x.scope === F.scope && x.scopeId === scopeId());
  const HASH = { ok: 'pronto para as telas', pending: 'calculando a conferência (SHA-256)…', error: 'falhou a leitura do arquivo' };
  const listBox = el('div', { class: 'pf-sub' });
  const imgBox = el('div', { class: 'pf-sub pf-offimg' });
  /* a imagem sem internet do nível escolhido (server/telas-imagem-offline.js): miniatura, Enviar imagem e Remover */
  const paintImage = () => {
    while (thumbUrls.length) URL.revokeObjectURL(thumbUrls.pop());
    if (F.scope !== 'default' && !scopeId()) return put(imgBox);
    const cur = (r.images || []).find((x) => x.scope === F.scope && x.scopeId === scopeId());
    const url = `/api/prefeitura/offline-image/${F.scope}/${scopeId()}`;
    const thumb = el('img', { class: 'pf-offimg-pic', alt: 'Imagem que as telas mostram sem internet', hidden: true });
    const note = el('p', { class: 'dim small', text: cur ? `Imagem de ${new Date(cur.createdAt).toLocaleString('pt-BR')}${cur.createdBy ? ` · enviada por ${cur.createdBy}` : ''} · ${bytes(cur.bytes)}` : F.scope === 'default' ? 'Sem imagem: sem vídeo guardado, a tela fica preta quando a internet cai.' : 'Sem imagem neste nível: vale a do grupo ou a do padrão da prefeitura, se houver.' });
    if (cur) {
      fetch(url, { headers: { 'x-admin-token': state.token || '' }, cache: 'no-store' }).then((res) => (res.ok ? res.blob() : null)).then((b) => {
        if (!b) return; const u = URL.createObjectURL(b); thumbUrls.push(u); thumb.src = u; thumb.hidden = false;
      }).catch(() => {});
    }
    const file = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true, 'aria-label': 'Escolher a imagem' });
    file.addEventListener('change', guard(async () => {
      const f = file.files?.[0]; if (!f) return;
      if (f.size > 15 * 1024 * 1024) { file.value = ''; throw new Error('A imagem passa de 15 MB. Escolha outra.'); }
      await api(url, { method: 'PUT', form: f, headers: { 'content-type': f.type || 'application/octet-stream' } });
      toast('Imagem enviada. As telas baixam e guardam em segundos.');
      await paintVideos(box, ui);
    }));
    put(imgBox,
      el('h3', { text: 'Imagem sem internet' }),
      el('p', { class: 'dim small', text: 'Quando a internet cai e não há vídeo guardado, a tela mostra esta imagem em vez de ficar preta. JPEG, PNG ou WebP até 15 MB: o servidor ajusta para 1920×1080, cobrindo a tela sem distorcer (corta as sobras). A tela usa a do nível mais específico: a da repartição, depois a do grupo, depois a do padrão da prefeitura.' }),
      thumb, note, file,
      el('div', { class: 'pf-btns left' },
        el('button', { class: 'btn primary', type: 'button', onclick: () => file.click() }, cur ? 'Trocar a imagem' : 'Enviar imagem'),
        cur ? el('button', { class: 'btn danger', type: 'button', onclick: guard(async () => {
          if (!confirm('Remover a imagem sem internet deste nível?')) return;
          await api(url, { method: 'DELETE' });
          toast('Imagem removida.');
          await paintVideos(box, ui);
        }) }, 'Remover') : null));
  };
  const paintList = () => {
    paintImage();
    const picked = new Map(mine().map((x) => [x.mediaId, x]));
    const sel = new Map([...picked].map(([id, x]) => [id, x.class]));
    const need = F.scope !== 'default' && !scopeId();
    const rows = r.media.map((m) => {
      const on = el('input', { type: 'checkbox', checked: sel.has(m.id), 'aria-label': `Guardar ${m.title}` });
      const cls = classSelect(sel.get(m.id)); cls.disabled = !sel.has(m.id);
      on.addEventListener('change', () => { if (on.checked) sel.set(m.id, cls.value); else sel.delete(m.id); cls.disabled = !on.checked; });
      cls.addEventListener('change', () => { if (sel.has(m.id)) sel.set(m.id, cls.value); });
      const st = picked.get(m.id);
      return el('tr', {}, el('td', {}, on), el('td', {}, el('b', { text: m.title })), el('td', { text: bytes(m.bytes) }), el('td', {}, cls),
        el('td', { class: st?.hash === 'error' ? 'pf-err' : '', text: st ? `${HASH[st.hash]}${st.error ? `: ${st.error}` : ''}` : '—' }));
    });
    put(listBox, 
      need ? el('p', { class: 'dim', text: 'Escolha o grupo ou a repartição.' }) : null,
      !need && rows.length ? ui.table(['Guardar', 'Vídeo da biblioteca', 'Tamanho', 'Classificação', 'Situação'], rows) : null,
      !r.media.length ? el('p', { class: 'dim', text: 'Nenhum vídeo pronto na biblioteca (Mídia).' }) : null,
      need ? null : el('div', { class: 'pf-btns left' }, el('button', { class: 'btn primary', type: 'button', onclick: guard(async () => {
        if (sel.size > r.limits.perScope) return toast(`No máximo ${r.limits.perScope} vídeos por nível.`, true);
        await api('/api/prefeitura/offline', { method: 'PUT', body: { scope: F.scope, scopeId: scopeId(), items: [...sel].map(([mediaId, c]) => ({ mediaId, class: c })) } });
        toast('Vídeos guardados salvos. Cada vídeo vai às telas depois da conferência (SHA-256), calculada em segundo plano.');
        await paintVideos(box, ui);
      }) }, 'Salvar a lista'), el('button', { class: 'btn', type: 'button', onclick: guard(() => paintVideos(box, ui)) }, 'Atualizar a situação')));
  };
  const which = el('select', { 'aria-label': 'Grupo ou repartição', hidden: F.scope === 'default', onchange: (e) => { F.scopeId = e.target.value; paintList(); } });
  const fill = () => {
    const list = F.scope === 'group' ? d.groups : d.offices;
    which.hidden = F.scope === 'default';
    put(which, ui.opt('', 'Escolha…', !F.scopeId), ...list.map((x) => ui.opt(x.id, x.name, String(x.id) === String(F.scopeId))));
    if (!list.some((x) => String(x.id) === String(F.scopeId))) F.scopeId = '';
  };
  const scope = el('select', { 'aria-label': 'Nível', onchange: (e) => { F.scope = e.target.value; F.scopeId = ''; fill(); paintList(); } },
    ui.opt('default', 'Padrão da prefeitura (todas as telas)', F.scope === 'default'), ui.opt('group', 'Um grupo de telas', F.scope === 'group'), ui.opt('office', 'Uma repartição', F.scope === 'office'));
  fill();
  const n = (s) => r.items.filter((x) => x.scope === s).length;
  put(box,
    el('h3', { text: 'Sem internet: vídeos e imagem' }),
    el('p', { class: 'dim small', text: `Vídeos da biblioteca que cada TV box baixa e guarda para tocar quando a internet cai. Cada tela recebe os do padrão da prefeitura, os dos grupos dela e os da repartição dela (até ${r.limits.sent} no total, ${r.limits.perScope} por nível). O vídeo só vai às telas depois de o servidor calcular a conferência dele (SHA-256), uma vez, em segundo plano e sem atrapalhar o canal no ar.` }),
    el('p', { class: 'dim small', text: `Hoje: ${n('default')} no padrão, ${n('group')} em grupos, ${n('office')} em repartições.` }),
    el('div', { class: 'pf-bar' }, el('span', { class: 'label', text: 'Nível' }), scope, which),
    imgBox,
    el('h3', { text: 'Vídeos guardados' }),
    listBox);
  paintList();
}
const thumbUrls = []; // as miniaturas da imagem sem internet (blob:), soltas a cada pintura

/* ================================================================== Aprovações */
const KIND = { avisos: 'Avisos', card: 'Cartão', alert: 'Alerta' };
const STATUS = { pending: 'aguardando', approved: 'aprovado', rejected: 'recusado', auto: 'saiu sem aprovação (Defesa Civil)' };
function payloadNode(a) {
  const p = a.payload || {};
  if (a.kind === 'avisos') return el('ul', { class: 'pf-plain' }, ...(p.items || []).map((x) => el('li', { text: x })));
  if (a.kind === 'card') return el('div', {}, el('b', { text: `${CARD_KIND[p.kind]?.label || p.kind}: ${p.title}` }), el('ul', { class: 'pf-plain' }, ...(p.lines || []).map((x) => el('li', { text: x }))),
    el('div', { class: 'dim small', text: `${p.weekday != null ? WEEKDAYS[p.weekday] : 'todos os dias'}${a.refId ? ' · alteração de um cartão que já existe' : ' · cartão novo'}` }));
  if (a.kind === 'alert') return el('div', {}, el('b', { text: p.title }), el('div', { class: 'pf-pre', text: p.body || '' }), el('div', { class: 'dim small', text: `nível ${p.level}${p.sound ? ' · com som' : ''} · ${Math.round((p.until - p.startsAt) / 60000)} min a partir da aprovação` }));
  return el('span', { text: a.summary });
}
export async function paintAprovacoes(box, ui) {
  const r = await api('/api/prefeitura/approvals');
  const again = () => paintAprovacoes(box, ui);
  const decide = (a, what) => guard(async () => {
    let note = '';
    if (what === 'reject') { note = prompt(`Recusar o pedido de "${a.office || 'repartição'}"? Escreva o motivo (a repartição vê):`, ''); if (note === null) return; }
    await api(`/api/prefeitura/approvals/${a.id}/${what}`, { method: 'POST', body: { note } });
    toast(what === 'approve' ? 'Aprovado: vai às telas em até 10 segundos.' : 'Recusado.');
    await ui.refreshBadge?.();
    await again();
  });
  const row = (a, live) => el('tr', {},
    el('td', {}, el('b', { text: a.office || `repartição #${a.officeId}` }), el('div', { class: 'dim small', text: `${a.requestedBy} · ${ui.when(a.requestedAt)}` })),
    el('td', {}, el('span', { class: 'pf-chip', text: KIND[a.kind] || a.kind })),
    el('td', {}, payloadNode(a)),
    el('td', {}, el('span', { class: `pf-level${a.class === 'institucional' ? ' warn' : ''}`, text: classLabel(a.class) }), a.class === 'institucional' && r.electoral.on ? el('div', { class: 'pf-err small', text: 'retido no período eleitoral' }) : null),
    live ? el('td', { class: 'pf-actions' }, el('button', { class: 'btn small primary', type: 'button', onclick: decide(a, 'approve') }, 'Aprovar'), el('button', { class: 'btn small danger', type: 'button', onclick: decide(a, 'reject') }, 'Recusar'))
      : el('td', {}, STATUS[a.status] || a.status, a.decidedBy ? el('div', { class: 'dim small', text: `${a.decidedBy} · ${ui.when(a.decidedAt)}${a.note ? ` · "${a.note}"` : ''}` }) : null));
  put(box, 
    el('p', { class: r.enabled ? 'dim small' : 'pf-banner', text: r.enabled
      ? 'Aprovação da SECOM ligada: os avisos, os cartões e os alertas que as repartições escrevem pelo link de controle esperam aqui. O que é escrito neste painel vale na hora. Os alertas da Defesa Civil saem na hora e ficam marcados no histórico.'
      : 'A aprovação da SECOM está desligada: o que as repartições escrevem pelo link de controle vai direto às telas. Para ligar: Repartições → Padrão da prefeitura.' }),
    el('p', { class: 'pf-note', role: 'note', text: ART37 }),
    el('div', { class: 'label', text: `Aguardando aprovação (${r.pending.length})` }),
    r.pending.length ? ui.table(['Repartição', 'Tipo', 'Conteúdo', 'Classificação', ''], r.pending.map((a) => row(a, true))) : el('p', { class: 'dim small', text: 'Nada esperando.' }),
    el('div', { class: 'label', text: 'Histórico (quem pediu, quem decidiu e quando)' }),
    r.history.length ? ui.table(['Repartição', 'Tipo', 'Conteúdo', 'Classificação', 'Decisão'], r.history.map((a) => row(a, false))) : el('p', { class: 'dim small', text: 'Nenhum pedido ainda.' }));
}

/* ================================================================== Padrão da prefeitura: os campos das fases 3 e 4 */
/** Devolve { node, read() }: o que entra no PUT /api/prefeitura/defaults junto com o resto. */
export function settingsFields(ui, def) {
  const uf = el('select', {}, ui.opt('', 'Sem clima', !def.cidade), ...Object.entries(UFS).map(([k, v]) => ui.opt(k, `${k} · ${v}`, def.cidade?.uf === k)));
  const city = el('input', { type: 'text', maxlength: '80', placeholder: 'Nome do município', value: def.cidade?.city || '' });
  const from = el('input', { type: 'date', value: def.electoral?.from || '' }); const to = el('input', { type: 'date', value: def.electoral?.to || '' });
  const chk = (v) => el('input', { type: 'checkbox', checked: v });
  const approval = chk(def.approval); const eas = chk(def.eas); const off = chk(def.notify?.offline);
  const after = el('input', { type: 'number', min: '5', max: '1440', step: '1', value: String(def.notify?.afterMin ?? 10) });
  const node = el('div', {},
    el('div', { class: 'label', text: 'Clima nas telas (bloco "Clima" da lateral)' }),
    el('div', { class: 'pf-grid two' }, ui.f('Estado', uf), ui.f('Município', city, def.weatherReady === false ? 'Este servidor não tem fonte de clima configurada.' : 'A fonte é a do servidor (a mesma dos aplicativos de TV). A tela renova o clima no máximo a cada 30 minutos.')),
    el('div', { class: 'label', text: 'Modo eleitoral' }),
    el('div', { class: 'pf-grid two' }, ui.f('Primeiro dia do período', from), ui.f('Último dia', to)),
    el('p', { class: 'dim small', text: 'No período, o conteúdo classificado como institucional (avisos, cartões, alertas e vídeos guardados) fica retido e não vai às telas; nada é apagado. Utilidade pública e emergência seguem. Vazio = desligado. Os dias valem inteiros, no horário de Brasília.' }),
    el('div', { class: 'label', text: 'Aprovação, emergência e avisos' }),
    el('div', { class: 'pf-grid' },
      el('label', { class: 'pf-check' }, approval, el('span', { text: 'Aprovação da SECOM: os avisos, os cartões e os alertas escritos pelo link de controle das repartições esperam a aprovação (aba Aprovações). Os alertas da Defesa Civil saem na hora, marcados.' })),
      // DIGITAL ISP: sem canal no ar (o alerta de emergência do canal) e sem envio de e-mail (o aviso de tela desligada):
      // os dois campos ficam fora; o que já estava guardado segue como está
    ));
  return {
    node,
    read() {
      if (uf.value && !city.value.trim()) throw new Error('Clima: escreva o município.');
      if ((from.value && !to.value) || (!from.value && to.value)) throw new Error('Modo eleitoral: informe o primeiro e o último dia.');
      return {
        cidade: uf.value ? { uf: uf.value, city: city.value.trim() } : null, electoral: from.value ? { from: from.value, to: to.value } : null,
        approval: approval.checked, eas: eas.checked, notify: { offline: off.checked, afterMin: Number(after.value) || 10 },
      };
    },
  };
}
