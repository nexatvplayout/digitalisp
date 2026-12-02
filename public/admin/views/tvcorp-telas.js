// TV Corporativa · aba Telas (docs/TV-CORPORATIVA.md §6): a lista e o mapa das unidades; cada tela com a situação, a
// captura, "o que está passando agora", os comandos, o horário liga/desliga, o volume e o layout de reserva. "+ TV box" gera
// a chave de acesso (uso único, 24 h). A rede pelas rotas /api/tvcorp/rede/*; o "agora" por /api/tvcorp/devices/:id/now.
import {
  el, guard, toast, tapi, tblob, put, f, opt, table, label, note, empty, btn, btns, chip, dialog, D, T,
  active, officeOf, groupsOf, statusOf, sinceText, counters, dot, when, ago, now, pct, STATUS, avisoWhatsapp,
} from './tvcorp-base.js';
import { copyText, api, state } from '../lib.js';
import { botaoDemonstracao } from './tvcorp-demo-rodizio.js';
import { nomeCanal, opcaoYoutube, OPCAO_YT, novoCanalYoutube } from './tvcorp-youtube.js'; // o YouTube ao vivo no lugar do canal // o rodízio de DEMONSTRAÇÃO (só nas contas ligadas)
import { createMap } from '../telas-mapa.js';
import { officeStatus, OFFICE_STATUS_LABEL } from '../../shared/telas-geo.js';
import { LAYOUTS, LAYOUT_KEYS, COMMANDS, typeLabel } from '../../shared/telas-tipos.js';
import { WEEK_SHORT } from './tvcorp-catalogo.js';
import { TVC_PLAYLIST_ZONES } from '../../shared/tvcorp-tipos.js';

/**
 * "O que passa nesta tela": o layout e a playlist de cada zona SÓ desta tela (a grade de alcance "Telas escolhidas", com
 * esta tela só, o dia todo, todos os dias). A grade com tela escolhida vence as de unidade, grupo e empresa.
 */
function programacaoDaTela(d, reload) {
  const data = D();
  const nomeGrade = `Tela ${d.name}`;
  // a programação própria desta tela: a mais recente; as cópias antigas (de cliques repetidos) saem ao salvar
  const proprias = (data.schedules || []).filter((g) => g.scope?.kind === 'devices' && (g.scope.devices || []).length === 1 && Number(g.scope.devices[0]) === d.id && g.name === nomeGrade).sort((a, b) => b.id - a.id);
  const minha = proprias[0] || null;
  const copias = proprias.slice(1);
  const layout = el('select', {}, opt('', 'Escolha o layout', !minha), ...(data.layouts || []).map((l) => opt(l.id, l.name, minha?.layoutId === l.id)));
  const zonasBox = el('div', { class: 'pf-grid' });
  const escolhas = { ...(minha?.zonePlaylists || {}) };
  // o canal ao vivo da zona de vídeo, só desta tela (Ao vivo (HLS)); vazio = o canal da unidade, se ela tiver
  let canais = []; let canalTela = null;
  const canal = el('select', { onchange: async (e) => {
    if (e.target.value === OPCAO_YT) { // cadastra o link do YouTube como canal e já escolhe
      const c = await novoCanalYoutube().catch((x) => { toast(x.message, true); return null; });
      if (c) { canais.push(c); canalTela = c.id; }
      desenharCanal(); return;
    }
    canalTela = e.target.value ? Number(e.target.value) : null;
  } });
  const desenharCanal = () => put(canal, opt('', canais.length ? 'O canal da unidade (ou nenhum)' : 'Nenhum canal cadastrado (aba Ao vivo)', canalTela == null),
    ...canais.filter((c) => c.ativo).map((c) => opt(c.id, nomeCanal(c), canalTela === c.id)), opcaoYoutube());
  Promise.all([api('/api/hls').catch(() => []), api('/api/hls/telas').catch(() => ({}))]).then(([l, m]) => {
    canais = Array.isArray(l) ? l : []; canalTela = m?.[d.id] ?? null; desenharCanal();
  });
  desenharCanal();
  const desenhar = () => {
    const l = (data.layouts || []).find((x) => x.id === Number(layout.value));
    const zonas = (l?.zones || []).filter((z) => TVC_PLAYLIST_ZONES.includes(z.kind));
    const temVideo = (l?.zones || []).some((z) => z.kind === 'video');
    const zh = (l?.zones || []).find((z) => z.kind === 'hdmi');
    put(zonasBox, ...(zh ? [note(zh.input ? `Entrada HDMI ${zh.input} (escolhida no layout). Para trocar, edite o layout na aba Layouts.` : 'Entrada HDMI: a escolhida no menu do app da TV. Para fixar uma (HDMI 1 a 4), escolha no layout, na aba Layouts.', 'small')] : []), ...(temVideo ? [f('Canal ao vivo (ou vídeo do YouTube) da zona de vídeo', canal)] : []), ...(l ? (zonas.length ? zonas.map((z) => {
      const sel = el('select', { onchange: (e) => { escolhas[z.id] = e.target.value ? Number(e.target.value) : null; } },
        opt('', 'Nenhuma', !escolhas[z.id]), ...(data.playlists || []).map((p) => opt(p.id, p.name, Number(escolhas[z.id]) === p.id)));
      return f(`Playlist da zona "${z.name || z.id}"`, sel);
    }) : [note('Este layout não tem zona de playlist (ex.: só o ao vivo). Pode salvar assim.')]) : []));
  };
  layout.addEventListener('change', desenhar); desenhar();
  let atualId = minha?.id ?? null; // depois do primeiro salvar, os seguintes atualizam a mesma programação
  let ocupado = false;
  const salvar = guard(async (e) => {
    if (ocupado) return;
    if (!layout.value) { toast('Escolha o layout.', true); return; }
    ocupado = true; const b = e?.currentTarget; if (b) b.disabled = true;
    try {
    const l = (data.layouts || []).find((x) => x.id === Number(layout.value));
    const zp = Object.fromEntries((l?.zones || []).filter((z) => TVC_PLAYLIST_ZONES.includes(z.kind) && escolhas[z.id]).map((z) => [z.id, escolhas[z.id]]));
    const body = { name: nomeGrade, layoutId: Number(layout.value), zonePlaylists: zp, scope: { kind: 'devices', devices: [d.id] }, days: [], timeFrom: 0, timeTo: 1440, priority: 0 };
    if ((l?.zones || []).some((z) => z.kind === 'video')) await api(`/api/hls/tela/${d.id}`, { method: 'PUT', body: { hlsId: canalTela } });
    if (atualId) await tapi(`/api/tvcorp/schedules/${atualId}`, { method: 'PATCH', body });
    else { const r = await tapi('/api/tvcorp/schedules', { method: 'POST', body }); atualId = r?.id ?? null; }
    for (const c of copias.splice(0)) await tapi(`/api/tvcorp/schedules/${c.id}`, { method: 'DELETE' }).catch(() => {});
    toast(`Programação da tela "${d.name}" salva: ela troca em até 30 s.`);
    await reload?.();
    } finally { ocupado = false; if (b) b.disabled = false; }
  });
  return el('div', { class: 'tc-prog' },
    label('O que passa nesta tela'),
    note(minha ? 'Esta tela tem a programação própria abaixo (vale o dia todo, todos os dias, por cima da grade geral).' : 'Escolha o layout e a playlist de cada zona só para esta tela. Para horários e dias diferentes, use a aba Grade.'),
    el('div', { class: 'pf-grid' }, f('Layout', layout)), zonasBox,
    btns(btn(minha ? 'Salvar a programação da tela' : 'Pôr esta programação na tela', salvar, 'primary'),
      minha ? btn('Tirar a programação própria', guard(async () => { await tapi(`/api/tvcorp/schedules/${atualId || minha.id}`, { method: 'DELETE' }); toast('A tela volta a seguir a grade geral.'); await reload?.(); }), 'small') : null));
}

const V = { mode: 'lista', avail: new Map(), map: null };
const counterRow = (n, total) => el('div', { class: 'pf-counters' },
  el('div', { class: 'pf-count on' }, el('b', { text: String(n.on) }), el('span', { text: 'no ar' })),
  el('div', { class: 'pf-count warn' }, el('b', { text: String(n.warn) }), el('span', { text: 'ligadas sem imagem' })),
  el('div', { class: 'pf-count off' }, el('b', { text: String(n.off + n.never) }), el('span', { text: n.never ? `desligadas (${n.never} nunca ligaram)` : 'desligadas' })),
  el('div', { class: 'pf-count' }, el('b', { text: String(total) }), el('span', { text: 'telas' })));

/** A chave de uma TV box nova, já ligada à unidade. */
/** O último erro da TV em português: o 502/503/504 do servidor (reiniciando numa atualização) vira uma frase, e não o JSON técnico. */
function erroLegivel(e) {
  const t = String(e || '');
  if (/\b50[234]\b|bad gateway|origin web server|service unavailable|gateway time-?out/i.test(t)) return 'O servidor estava reiniciando (atualização do sistema) quando a TV tentou falar com ele. Ela tenta de novo sozinha; não precisa fazer nada.';
  if (/timeout|tempo esgotado|ETIMEDOUT|failed to fetch|network/i.test(t)) return 'A TV ficou sem resposta da internet por um momento. Ela tenta de novo sozinha; se repetir, confira a rede da TV.';
  return t.length > 160 ? `${t.slice(0, 160)}…` : t;
}

export function newKey(reload, officeId = null) {
  const d = D();
  if (!d.offices.length) { toast('Cadastre a unidade antes (aba Unidades e grupos).', true); return; }
  const office = el('select', {}, ...d.offices.map((o) => opt(o.id, `${o.name} · ${typeLabel(o.type)}`, o.id === officeId)));
  const name = el('input', { type: 'text', maxlength: '80', placeholder: 'Ex.: Recepção, hall do 2º andar' });
  const out = el('div', { class: 'pf-keybox', hidden: true });
  dialog('+ TV box: gerar a chave de acesso', el('div', { class: 'pf-grid' }, f('Unidade', office), f('Nome da tela (opcional)', name, 'Sem nome, a tela leva o nome da unidade.'), out), {
    saveLabel: 'Gerar chave',
    save: async () => {
      const k = await tapi('/api/tvcorp/rede/keys', { method: 'POST', body: { officeId: Number(office.value), name: name.value } });
      out.hidden = false;
      put(out, note('Digite esta chave na TV box, no aplicativo NEXA Telas. Ela aparece só agora, vale para UMA tela e vence em 24 horas.'),
        el('div', { class: 'pf-key', text: k.key }), note(`Vence em ${when(k.expiresAt)}.`), btn('Copiar a chave', () => copyText(k.key), 'small'));
      await reload();
      return false;
    },
  });
}
async function sendCommand(d, type) {
  if (type === 'reboot' && !confirm(`Reiniciar o aparelho "${d.name}"? A tela fica sem imagem por 1 a 2 minutos.`)) return;
  await tapi(`/api/tvcorp/rede/devices/${d.id}/commands`, { method: 'POST', body: { type } });
  toast(`${COMMANDS.find((c) => c.key === type)?.label || type}: a tela "${d.name}" recebe no próximo sinal de vida (até 10 s).`);
}
/** "O que está passando agora": a grade, o layout e o item de cada zona, pelo último sinal de vida. */
async function nowText(d) {
  // GET /api/tvcorp/devices/:id/now: { block: { name, fallback }, zones: { zona: [itens] }, lastPlays: { at, items: [{ name }] } }
  const r = await tapi(`/api/tvcorp/devices/${d.id}/now`);
  if (!r?.block) return 'O layout de sempre (nenhuma grade vale agora).';
  const lay = D().layouts.find((l) => l.id === r.block.layoutId);
  const parts = [r.block.fallback ? `Grade padrão "${r.block.name}"` : `Grade "${r.block.name}"`, lay ? `layout "${lay.name}"` : ''].filter(Boolean);
  const zones = Object.entries(r.zones || {}).map(([z, items]) => `${z}: ${items.length} item(ns)`);
  const shown = (r.lastPlays?.items || []).slice(0, 4).map((x) => x.name);
  return `${parts.join(' · ')}${zones.length ? ` · ${zones.join(', ')}` : ''}${shown.length ? ` · mostrou há pouco: ${shown.join(', ')}${r.lastPlays.at ? ` (${when(r.lastPlays.at)})` : ''}` : ''}`;
}
/** Como a tela está agora, em tamanho grande: a grade que vale, o layout, as playlists dela e o canal dela, ao vivo. */
/** O endereço que abre, em outra aba, a tela ao vivo (o que ela está passando agora, em tamanho grande). */
const linkAoVivo = (d) => `${location.pathname}?agora=${d.id}#tvcorp/telas`;
const verAgora = (d, { cheia = false } = {}) => guard(async () => {
  const r = await tapi(`/api/tvcorp/devices/${d.id}/now?full=1`);
  const lay = r?.block ? D().layouts.find((l) => l.id === r.block.layoutId) : null;
  if (!lay) { toast('Esta tela está no formato de sempre (nenhuma grade vale agora): não há layout para mostrar.', true); return; }
  const grade = D().schedules.find((x) => x.id === r.block.id);
  const porTela = await tapi('/api/hls/telas').catch(() => ({}));
  const canais = await tapi('/api/hls').catch(() => []);
  // a mesma ordem da TV: o canal da tela, depois o da zona de vídeo do layout, depois o da unidade
  const hid = porTela?.[d.id] ?? (lay.zones || []).find((z) => z.kind === 'video' && z.channel != null)?.channel ?? officeOf(d.officeId)?.channelId ?? null;
  const canalUrl = (Array.isArray(canais) ? canais : []).find((c) => c.id === Number(hid))?.url || null;
  const { abrirPreviaViva } = await import('./tvcorp-previa-viva.js');
  const { dlg } = await abrirPreviaViva(lay, { zonePlaylists: grade?.zonePlaylists || null, zoneItems: r.zones || null, canalUrl, titulo: `Agora na tela · ${d.name}`, cheia });
  if (!cheia) return;
  // a aba "ao vivo": confere a cada minuto; se a tela passou a outra grade ou a outros itens, monta de novo
  const marca = JSON.stringify([r.block?.id, r.zones]);
  const t = setInterval(async () => {
    if (!dlg.isConnected || !dlg.open) { clearInterval(t); return; }
    const n = await tapi(`/api/tvcorp/devices/${d.id}/now?full=1`).catch(() => null);
    if (n && JSON.stringify([n.block?.id, n.zones]) !== marca) { clearInterval(t); dlg.close(); verAgora(d, { cheia: true })(); }
  }, 60000);
});
/** Captura, agora e comandos de uma tela. */
function deviceDialog(d, ctx = null) {
  const st = statusOf(d);
  const img = el('img', { class: 'pf-shot tc-shot', alt: `Captura da tela ${d.name}`, hidden: true });
  const semCaptura = /tizen|webos|samsung|lg/i.test(`${d.model || ''} ${d.android || ''}`);
  const shotNote = note(d.shotAt ? 'Carregando a captura…' : semCaptura ? 'Esta TV (Samsung/LG) não deixa o app tirar foto da tela. Use "▶ Ver a tela agora": o painel monta, em tamanho grande, o que está passando nela, com o vídeo ao vivo e as playlists.' : 'Sem captura ainda. Peça uma em "Captura da tela" ou use "▶ Ver a tela agora".');
  if (d.shotAt) tblob(`/api/tvcorp/rede/devices/${d.id}/screenshot`).then((u) => { if (u) { img.src = u; img.hidden = false; shotNote.textContent = `Captura de ${when(d.shotAt)}`; } else shotNote.textContent = 'Captura indisponível no exemplo.'; }, () => { shotNote.textContent = 'Não foi possível abrir a captura.'; });
  const nowBox = note('Carregando o que está passando…');
  nowText(d).then((t) => { nowBox.textContent = t; }, () => { nowBox.textContent = 'Ainda sem a informação do que está passando.'; });
  const dead = st === 'off' || st === 'never';
  dialog(`Tela · ${d.name}`, el('div', {},
    el('dl', { class: 'pf-dl' },
      el('dt', { text: 'Unidade' }), el('dd', { text: officeOf(d.officeId)?.name || '—' }),
      el('dt', { text: 'Situação' }), el('dd', { text: sinceText(d) }),
      el('dt', { text: 'Passando agora' }), el('dd', {}, nowBox, btns(btn('▶ Ver a tela agora', verAgora(d), 'small primary'), el('a', { class: 'btn small', href: linkAoVivo(d), target: '_blank', rel: 'noopener', text: '↗ Abrir ao vivo em outra aba' }))),
      el('dt', { text: 'App' }), el('dd', { text: [d.appVersion || '—', d.model, d.android ? `Android ${d.android}` : '', d.net ? `rede ${d.net}` : ''].filter(Boolean).join(' · ') }),
      d.lastError ? el('dt', { text: 'Último erro' }) : null, d.lastError ? el('dd', { class: 'pf-err', text: erroLegivel(d.lastError) }) : null),
    programacaoDaTela(d, () => ctx?.reload?.()),
    img, shotNote,
    label('Comandos'),
    dead ? note('A tela está desligada: o comando só chega quando ela ligar.') : null,
    dead ? btns(avisoWhatsapp({ tela: d.name, officeId: d.officeId, desde: st === 'off' ? d.lastSeen : null })) : null,
    btns(...COMMANDS.map((c) => btn(c.label, guard(() => sendCommand(d, c.key)), 'small')))), { wide: true });
}
function editDevice(d, reload) {
  const data = D(); const cfg = d.config || {};
  const name = el('input', { type: 'text', maxlength: '80', value: d.name });
  const office = el('select', {}, ...data.offices.map((o) => opt(o.id, o.name, o.id === d.officeId)));
  const picks = new Set(d.groups || []);
  const manual = data.groups.filter((g) => !g.officeType);
  const vol = el('input', { type: 'number', min: '0', max: '100', step: '5', value: cfg.volume ?? '', placeholder: 'o do aparelho' });
  const muted = el('input', { type: 'checkbox', checked: Boolean(cfg.muted) });
  const sch = cfg.schedule;
  const on = el('input', { type: 'time', value: sch?.tvOn || '' }); const offT = el('input', { type: 'time', value: sch?.tvOff || '' });
  const days = new Set(sch ? sch.days : [1, 2, 3, 4, 5]);
  // a tela interna (só funcionários): recebe os códigos de emergência e os avisos internos da unidade
  const interna = el('input', { type: 'checkbox', checked: Boolean(d.internal) });
  const layout = el('select', {}, opt('', 'Não define (segue a unidade e o padrão)', !cfg.layout), ...LAYOUTS.filter((l) => LAYOUT_KEYS.includes(l.key)).map((l) => opt(l.key, `${l.label}: ${l.desc}`, cfg.layout === l.key)));
  dialog(`Editar a tela · ${d.name}`, el('div', {},
    el('div', { class: 'pf-grid' }, f('Nome da tela', name), f('Unidade', office)),
    label('Grupos desta tela'),
    manual.length ? el('div', { class: 'pf-checks' }, ...manual.map((g) => el('label', { class: 'pf-check' }, el('input', { type: 'checkbox', checked: picks.has(g.id), onchange: (e) => { if (e.target.checked) picks.add(g.id); else picks.delete(g.id); } }), el('span', { text: g.name }))))
      : note('Nenhum grupo manual ainda (aba Unidades e grupos).'),
    label('Som'),
    el('div', { class: 'pf-grid two' }, f('Volume (0 a 100)', vol, 'Vazio: o volume do próprio aparelho.'), el('label', { class: 'pf-check' }, muted, el('span', { text: 'Sem som nesta tela' }))),
    label('Horário liga e desliga (vazio = segue o padrão; sem padrão, fica sempre ligada)'),
    el('div', { class: 'pf-grid two' }, f('Ligar às', on), f('Desligar às', offT)),
    el('div', { class: 'pf-checks row' }, ...[1, 2, 3, 4, 5, 6, 0].map((n) => el('label', { class: 'pf-check' }, el('input', { type: 'checkbox', checked: days.has(n), onchange: (e) => { if (e.target.checked) days.add(n); else days.delete(n); } }), el('span', { text: WEEK_SHORT[n] })))),
    label('Comunicação interna'),
    el('label', { class: 'pf-check' }, interna, el('span', { text: 'Tela interna (só funcionários): mostra os códigos de emergência em tela cheia e os avisos internos da unidade. Precisa do módulo Comunicação interna ligado na unidade.' })),
    label('Layout de reserva'),
    f('Quando nenhuma grade vale', layout, 'A grade da TV Corporativa vence este layout. Sem grade no horário, a tela usa este formato.')), {
    wide: true,
    save: async () => {
      const config = { layout: layout.value || null, volume: vol.value === '' ? null : Number(vol.value), muted: muted.checked || null, schedule: on.value && offT.value ? { tvOn: on.value, tvOff: offT.value, days: [...days] } : null };
      await tapi(`/api/tvcorp/rede/devices/${d.id}`, { method: 'PATCH', body: { name: name.value, officeId: Number(office.value), groups: [...picks], config } });
      if (interna.checked !== Boolean(d.internal)) await tapi(`/api/tvcorp/rede/devices/${d.id}/internal`, { method: 'PATCH', body: { internal: interna.checked, sectorId: null } });
      toast('Tela salva. Ela troca em até 10 segundos.');
      await reload();
    },
  });
}

/* ------------------------------------------------------------------ mapa das unidades (sem a trava do município) */
function paintMap(mapBox, ctx) {
  V.map?.destroy?.(); V.map = null;
  const d = D();
  const byOffice = new Map();
  for (const x of active()) { if (!byOffice.has(x.officeId)) byOffice.set(x.officeId, []); byOffice.get(x.officeId).push(x); }
  const pins = d.offices.filter((o) => o.lat != null && o.lng != null).map((o) => {
    const devs = byOffice.get(o.id) || []; const st = officeStatus(devs.map(statusOf));
    return { id: o.id, lat: o.lat, lng: o.lng, status: st, label: (o.name || '?').slice(0, 3).toUpperCase(), count: devs.length, title: `${o.name} · ${devs.length} tela(s) · ${OFFICE_STATUS_LABEL[st]}` };
  });
  V.map = createMap(mapBox, { onPin: (id) => { const o = officeOf(id); if (o) toast(`${o.name}: ${(byOffice.get(id) || []).map((x) => `${x.name} (${STATUS[statusOf(x)]})`).join(', ') || 'sem telas'}`); } });
  V.map.setPins(pins);
  if (!V.map.fit(pins)) V.map.setView(-14.2, -51.9, 4);
  return pins.length;
}

export default async function paintTelas(box, ctx) {
  const d = D();
  // a aba aberta pelo link "Ao vivo" (?agora=<tela>): abre a tela ao vivo ocupando a janela, uma vez
  const ag = Number(new URLSearchParams(location.search).get('agora'));
  if (ag && !paintTelas.aberta) {
    paintTelas.aberta = true;
    const dev = d.devices.find((x) => x.id === ag);
    if (dev) setTimeout(() => verAgora(dev, { cheia: true })(), 0); else toast('Esta tela não está nesta conta.', true);
  }
  try { const r = await tapi('/api/tvcorp/rede/availability'); V.avail = new Map((r.devices || []).map((x) => [x.id, x])); } catch { /* fica a de antes */ }
  const reload = ctx.reload;
  // DIGITAL ISP · a PERMUTA (cliente final): as telas com a propaganda obrigatória do parceiro (só leitura aqui)
  const pm = T.demo ? null : (await api('/api/conta').catch(() => null))?.permuta || null;
  const naPermuta = (x) => Boolean(pm && !x.revokedAt && (pm.scope === 'all' || pm.devices.includes(x.id)));
  const rows = d.devices.map((x) => {
    const o = officeOf(x.officeId); const st = statusOf(x); const av = V.avail.get(x.id);
    const aoVivo = el('a', { class: 'btn small tc-aovivo', href: linkAoVivo(x), target: '_blank', rel: 'noopener', title: 'Abre em outra aba, em tamanho grande, exatamente o que esta tela está passando agora (vídeo ao vivo e playlists)', text: '↗ Ao vivo' });
    const nowCell = el('td', {}, el('div', { class: 'pf-btns left' }, btn('Ver', guard(async (e) => { const b = e.target; b.disabled = true; try { put(nowCell, el('span', { class: 'small', text: await nowText(x) }), ' ', aoVivo); } catch { put(nowCell, el('span', { class: 'dim small', text: 'sem informação' }), ' ', aoVivo); } }), 'small'), aoVivo));
    return el('tr', { class: x.revokedAt ? 'pf-gone' : '' },
      el('td', {}, dot(st), ' ', el('b', { text: x.name }), naPermuta(x) ? el('span', { class: 'tc-permuta', title: 'Propaganda obrigatória do parceiro: entra intercalada na playlist desta tela e não pode ser removida aqui.', text: 'Permuta' }) : null, el('div', { class: 'dim small', text: `#${x.id}${x.config?.volume != null ? ` · volume ${x.config.volume}` : ''}${x.config?.muted ? ' · sem som' : ''}` })),
      el('td', {}, STATUS[st] || st, el('div', { class: 'dim small', text: x.lastSeen ? ago(now() - x.lastSeen) : 'nunca' })),
      el('td', {}, o?.name || '—', el('div', { class: 'dim small', text: o ? typeLabel(o.type) : '' })),
      el('td', {}, ...groupsOf(x).map((g) => chip(g.name))),
      x.revokedAt ? el('td', { text: '—' }) : nowCell,
      el('td', { text: x.appVersion || '—' }),
      el('td', { title: 'Tempo no ar sobre o tempo acompanhado, nos últimos 7 e 30 dias' }, x.revokedAt ? '—' : `${pct(av?.d7)} · ${pct(av?.d30)}`),
      el('td', { class: 'pf-actions' },
        x.revokedAt ? null : btn('Captura, comandos e programação', () => deviceDialog(x, ctx), 'small'),
        !x.revokedAt && (st === 'off' || st === 'never') ? avisoWhatsapp({ tela: x.name, officeId: x.officeId, desde: st === 'off' ? x.lastSeen : null }) : null,
        x.revokedAt ? null : btn('Editar', () => editDevice(x, reload), 'small'),
        x.revokedAt
          ? btn('Excluir', guard(async () => { if (!confirm(`Excluir a tela revogada "${x.name}" da lista?`)) return; await tapi(`/api/tvcorp/rede/devices/${x.id}`, { method: 'DELETE' }); await reload(); }), 'small danger')
          : btn('Revogar', guard(async () => { if (!confirm(`Revogar a tela "${x.name}"? O aparelho perde o acesso e volta à tela da chave. Para religar, gere outra chave.`)) return; await tapi(`/api/tvcorp/rede/devices/${x.id}/revoke`, { method: 'POST' }); toast('Tela revogada.'); await reload(); }), 'small danger')));
  });
  const keys = (d.keys || []).map((k) => el('tr', {},
    el('td', { text: officeOf(k.officeId)?.name || '—' }), el('td', { text: k.deviceName || '—' }), el('td', { text: when(k.expiresAt) }), el('td', { text: k.createdBy || '—' }),
    el('td', { class: 'pf-actions' }, btn('Apagar', guard(async () => { await tapi(`/api/tvcorp/rede/keys/${k.id}`, { method: 'DELETE' }); await reload(); }), 'small danger'))));
  const mapBox = el('div', { class: 'pf-mapbox tc-mapbox' });
  const listBox = el('div', {}, rows.length ? table(['Tela', 'Situação', 'Unidade', 'Grupos', 'Passando agora', 'App', 'No ar (7 · 30 dias)', ''], rows) : empty('Nenhuma tela ainda. Clique em "+ TV box", gere a chave e digite-a no aplicativo da TV box.'));
  const mapNote = note('');
  const toggle = btn(V.mode === 'mapa' ? 'Ver a lista' : 'Ver no mapa', () => { V.mode = V.mode === 'mapa' ? 'lista' : 'mapa'; ctx.repaint(); }, 'small');
  put(box,
    counterRow(counters(active()), active().length),
    pm ? note(`Permuta com o seu parceiro: ${pm.scope === 'all' ? 'em todas as telas' : `nas telas marcadas com "Permuta" (${pm.devices.length})`} passa a propaganda obrigatória dele (${pm.itens} item(ns)), intercalada com a sua programação. Ela faz parte do acordo e não pode ser removida aqui; para mudar, fale com o parceiro.`, 'pf-banner') : null,
    d.rede ? null : note('A rede de telas ainda não respondeu (rotas /api/tvcorp/rede). A lista aparece quando o servidor for atualizado.', 'pf-banner'),
    btns(btn('+ TV box', () => newKey(reload), 'primary'), toggle, btn('Aplicativos', () => ctx.go('instalar'), 'small'),
      state.me?.demoLayouts && !T.demo ? botaoDemonstracao(ctx) : null,
      el('span', { class: 'dim small', text: 'Cada TV box entra com uma chave de uso único (24 h), já ligada à unidade.' })),
    keys.length ? el('div', {}, label('Chaves esperando uso (a chave em si só aparece ao gerar)'), table(['Unidade', 'Nome da tela', 'Vence', 'Gerada por', ''], keys)) : null,
    V.mode === 'mapa' ? el('div', {}, mapBox, mapNote, note('Cada pino é uma unidade. Verde: todas as telas no ar. Amarelo: alguma ligada sem imagem. Vermelho: alguma desligada. Cinza: sem tela. As filiais podem estar em cidades diferentes: o mapa abre mostrando todas.')) : listBox);
  // o mapa mede a caixa: só depois de a aba entrar na página
  if (V.mode === 'mapa') {
    setTimeout(() => { try { const n = paintMap(mapBox, ctx); mapNote.textContent = n < d.offices.length ? `${d.offices.length - n} unidade(s) sem ponto no mapa: localize o endereço em Unidades e grupos.` : ''; } catch { mapNote.textContent = 'O mapa não abriu neste navegador.'; } }, 0);
  }
  if (T.demo && V.mode !== 'mapa') box.append(note('No exemplo, "Ver" mostra o que a grade de exemplo põe em cada tela.'));
}
