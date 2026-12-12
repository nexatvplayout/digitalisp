// TV Corporativa · aba "Som e spots" (11/12): tudo o que toca de áudio nas telas, num lugar só.
//   - Meus áudios: as músicas, locuções e vinhetas da empresa (MP3, M4A, OGG ou WAV até 30 MB).
//   - Listas de músicas: vários áudios em sequência, repetindo, como o som de fundo dos layouts sem vídeo (como a rádio).
//   - Spots: os áudios que INTERROMPEM a programação a cada N minutos ou em horários fixos, por tela, grupo, unidade ou
//     layout. Na hora, a TV cala a rádio, a música, o vídeo e o YouTube, toca o spot e depois devolve o som.
// Rotas: /api/audios, /api/audio-listas, /api/spots (server/radios.js e server/spots.js), /api/tvcorp/layouts/:id/radio.
import { el, guard, toast, tapi, tupload, put, f, opt, table, label, note, empty, btn, btns, chip, dialog, D, scopePicker, scopeText } from './tvcorp-base.js';
import { textoDoSpot, proximasVezes, regraDoSpot, limparSpot, minHm, SPOT_LIMITS } from '../../shared/spots.js';
import { WEEK_SHORT } from './tvcorp-catalogo.js';

const ORDEM = [1, 2, 3, 4, 5, 6, 0];
const AUDIO_MAX = 30 * 1024 * 1024;
/** Os layouts que aceitam som de fundo (sem o vídeo ao vivo e sem a entrada HDMI). */
const layoutsDeSom = () => (D().layouts || []).filter((l) => !(l.zones || []).some((z) => z.kind === 'video' || z.kind === 'hdmi'));

/** A hora agora no fuso da empresa (Configurações): { dow, minuto }. */
function agoraLocal() {
  const tz = D()?.settings?.tz || 'America/Sao_Paulo';
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', weekday: 'short', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return { dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), minuto: Number(p.hour) * 60 + Number(p.minute) };
  } catch { const d = new Date(); return { dow: d.getDay(), minuto: d.getHours() * 60 + d.getMinutes() }; }
}

/** Toca os áudios um depois do outro no navegador (o "Ouvir" do spot e da lista). */
let tocando = null;
function ouvir(urls) {
  if (tocando) { tocando.pause(); tocando = null; }
  const fila = urls.filter(Boolean);
  if (!fila.length) { toast('Nada para tocar.', true); return; }
  let i = 0;
  const a = new Audio(); tocando = a;
  const prox = () => { if (tocando !== a || i >= fila.length) { if (tocando === a) tocando = null; return; } a.src = fila[i++]; a.play().catch(() => toast('O navegador não tocou o áudio.', true)); };
  a.addEventListener('ended', prox); prox();
}
const parar = () => { if (tocando) { tocando.pause(); tocando = null; } };

/** A escolha de áudios com a ordem: marcar põe no fim; as setas mudam a ordem. Devolve { node, read() }. */
function escolhaDeAudios(audios, marcados = []) {
  const ordem = marcados.filter((id) => audios.some((a) => a.id === id));
  const box = el('div', { class: 'tc-som-esc' });
  const pinta = () => {
    const nomeDe = (id) => audios.find((a) => a.id === id)?.nome || `#${id}`;
    put(box,
      ordem.length ? el('ol', { class: 'tc-som-ordem' }, ...ordem.map((id, i) => el('li', {}, el('span', { text: nomeDe(id) }),
        btn('↑', () => { if (i > 0) { [ordem[i - 1], ordem[i]] = [ordem[i], ordem[i - 1]]; pinta(); } }, 'small'),
        btn('↓', () => { if (i < ordem.length - 1) { [ordem[i + 1], ordem[i]] = [ordem[i], ordem[i + 1]]; pinta(); } }, 'small'),
        btn('Tirar', () => { ordem.splice(i, 1); pinta(); }, 'small danger')))) : note('Nenhum áudio escolhido ainda.'),
      audios.length ? el('div', { class: 'pf-checks tall' }, ...audios.filter((a) => !ordem.includes(a.id)).map((a) => el('button', { type: 'button', class: 'btn small', onclick: () => { ordem.push(a.id); pinta(); } }, `+ ${a.nome}`)))
        : note('Envie os áudios primeiro (em "Meus áudios", logo acima).'));
  };
  pinta();
  return { node: box, read: () => [...ordem] };
}

/* ------------------------------------------------------------------ listas de músicas */
async function editarLista(l, audios, onde, reload) {
  const nome = el('input', { type: 'text', maxlength: '80', value: l?.nome || '', placeholder: 'Ex.: Músicas da loja' });
  const esc = escolhaDeAudios(audios, l?.itens || []);
  const aleatorio = el('input', { type: 'checkbox', checked: Boolean(l?.aleatorio) });
  const lays = layoutsDeSom();
  const marcados = new Set(l ? lays.filter((x) => onde.get(x.id) === l.station).map((x) => x.id) : []);
  dialog(l ? `Lista de músicas · ${l.nome}` : 'Nova lista de músicas', el('div', {},
    f('Nome', nome),
    label('Músicas, na ordem em que tocam'), esc.node,
    el('label', { class: 'pf-check' }, aleatorio, el('span', { text: 'Tocar em ordem aleatória' })),
    label('Tocar como som de fundo nestes layouts'),
    lays.length ? el('div', { class: 'pf-checks tall' }, ...lays.map((x) => el('label', { class: 'pf-check' },
      el('input', { type: 'checkbox', checked: marcados.has(x.id), onchange: (e) => { if (e.target.checked) marcados.add(x.id); else marcados.delete(x.id); } }),
      el('span', { text: `${x.name}${onde.get(x.id) && onde.get(x.id) !== l?.station ? ' (troca o som de agora)' : ''}` }))))
      : note('Nenhum layout sem vídeo ainda. O som de fundo é para os layouts sem o vídeo ao vivo e sem a entrada HDMI.'),
    note('Vale para todas as telas que mostram esses layouts. Os spots continuam interrompendo a música na hora deles.', 'dim small')), {
    wide: true,
    save: async () => {
      const body = { nome: nome.value.trim(), itens: esc.read(), aleatorio: aleatorio.checked };
      if (!body.itens.length) throw new Error('Escolha pelo menos uma música.');
      const salva = l ? await tapi(`/api/audio-listas/${l.id}`, { method: 'PUT', body }) : await tapi('/api/audio-listas', { method: 'POST', body });
      for (const x of lays) {
        const agora = onde.get(x.id);
        if (marcados.has(x.id) && agora !== salva.station) await tapi(`/api/tvcorp/layouts/${x.id}/radio`, { method: 'PUT', body: { station: salva.station } });
        if (!marcados.has(x.id) && agora && agora === salva.station) await tapi(`/api/tvcorp/layouts/${x.id}/radio`, { method: 'PUT', body: { station: null } });
      }
      toast('Lista salva. As telas trocam o som em segundos.');
      await reload();
    },
  });
}

/* ------------------------------------------------------------------ spots */
function editarSpot(sp, audios, reload) {
  const nome = el('input', { type: 'text', maxlength: String(SPOT_LIMITS.nome), value: sp?.nome || '', placeholder: 'Ex.: Ofertas do dia' });
  const esc = escolhaDeAudios(audios, sp?.itens || []);
  const modo = el('select', {}, opt('intervalo', 'A cada tantos minutos', (sp?.modo || 'intervalo') === 'intervalo'), opt('horarios', 'Em horários marcados', sp?.modo === 'horarios'));
  const intervalo = el('input', { type: 'number', min: String(SPOT_LIMITS.everyMin), max: String(SPOT_LIMITS.everyMax), value: String(sp?.intervalo || 15) });
  const de = el('input', { type: 'time', value: sp && !(sp.de === 0 && sp.ate === 1440) ? minHm(sp.de) : '' });
  const ate = el('input', { type: 'time', value: sp && !(sp.de === 0 && sp.ate === 1440) ? minHm(sp.ate % 1440) : '' });
  const horarios = el('input', { type: 'text', value: (sp?.horarios || []).map(minHm).join(', '), placeholder: 'Ex.: 09:00, 12:00, 18:30' });
  const dias = new Set(sp?.dias?.length ? sp.dias : [0, 1, 2, 3, 4, 5, 6]);
  const vol = el('input', { type: 'range', min: '10', max: '100', step: '5', value: String(sp?.volume || 100), 'aria-label': 'Volume do spot' });
  const volTxt = el('span', { class: 'dim small', text: `${vol.value}%` });
  vol.addEventListener('input', () => { volTxt.textContent = `${vol.value}%`; });
  const ativo = el('input', { type: 'checkbox', checked: sp ? sp.ativo !== false : true });
  const sk = sp?.scope?.kind;
  const scope = scopePicker(sk && sk !== 'all' ? { scope: sk, scopeData: { [sk]: sp.scope[sk] || [] } } : { scope: 'all' });
  const lays = new Set(sp?.layouts || []);
  const blocoIntervalo = el('div', { class: 'pf-grid two' }, f('A cada (minutos)', intervalo, `De ${SPOT_LIMITS.everyMin} a ${SPOT_LIMITS.everyMax}.`), el('div', {}), f('Das', de, 'Vazio nos dois: o dia todo.'), f('Até', ate));
  const blocoHorarios = f('Horários', horarios, 'Separe por vírgula. Até 48 horários.');
  const proximas = el('p', { class: 'small', 'aria-live': 'polite' });
  const lerRegra = () => ({ nome: nome.value.trim(), itens: esc.read(), modo: modo.value, intervalo: Number(intervalo.value), horarios: horarios.value, de: de.value || null, ate: ate.value || null,
    dias: [...dias], layouts: [...lays], volume: Number(vol.value), ativo: ativo.checked });
  const ler = () => {
    const sc = scope.read();
    return { ...lerRegra(), scope: sc.scope === 'all' ? { kind: 'all' } : { kind: sc.scope, [sc.scope]: sc.scopeData[sc.scope] } };
  };
  const pintaModo = () => {
    blocoIntervalo.hidden = modo.value !== 'intervalo'; blocoHorarios.hidden = modo.value !== 'horarios';
    try {
      const b = lerRegra();
      const r = regraDoSpot(limparSpot({ ...b, nome: b.nome || 'x', itens: [1] }));
      const pv = proximasVezes(r, agoraLocal(), 3);
      proximas.textContent = pv.length ? `Próximas vezes: ${pv.map((p) => `${WEEK_SHORT[p.dia]} ${minHm(p.minuto)}`).join(' · ')}` : 'Com essa regra, o spot não toca nunca.';
    } catch (e) { proximas.textContent = e.message || ''; }
  };
  for (const x of [modo, intervalo, de, ate, horarios]) x.addEventListener('input', pintaModo);
  modo.addEventListener('change', pintaModo);
  const diasBox = el('div', { class: 'pf-checks row' }, ...ORDEM.map((n) => el('label', { class: 'pf-check' },
    el('input', { type: 'checkbox', checked: dias.has(n), onchange: (e) => { if (e.target.checked) dias.add(n); else dias.delete(n); pintaModo(); } }), el('span', { text: WEEK_SHORT[n] }))));
  const todosLays = D().layouts || [];
  dialog(sp ? `Spot · ${sp.nome}` : 'Novo spot', el('div', {},
    f('Nome', nome),
    label('Áudios do spot (tocam um depois do outro)'), esc.node,
    label('Quando toca'), f('Como', modo), blocoIntervalo, blocoHorarios,
    label('Dias'), diasBox, proximas,
    scope.node,
    label('Só nestes layouts (opcional)'),
    todosLays.length ? el('div', { class: 'pf-checks tall' }, ...todosLays.map((x) => el('label', { class: 'pf-check' },
      el('input', { type: 'checkbox', checked: lays.has(x.id), onchange: (e) => { if (e.target.checked) lays.add(x.id); else lays.delete(x.id); } }), el('span', { text: x.name })))) : null,
    note('Nenhum layout marcado: o spot toca em qualquer layout das telas escolhidas.', 'dim small'),
    f('Volume do spot', el('div', {}, vol, volTxt)),
    el('label', { class: 'pf-check' }, ativo, el('span', { text: 'Ligado (desmarque para pausar sem apagar)' })),
    note('Na hora do spot, a TV cala a rádio, a música de fundo, o som dos vídeos e o YouTube; toca os áudios do spot e depois devolve o som. Apps: Android 0.3.22 ou mais novo, Samsung e LG 1.0.47 ou mais novo.', 'dim small')), {
    wide: true,
    save: async () => {
      const b = ler();
      if (!b.dias.length) throw new Error('Marque pelo menos um dia.');
      if (sp) await tapi(`/api/spots/${sp.id}`, { method: 'PUT', body: b }); else await tapi('/api/spots', { method: 'POST', body: b });
      toast('Spot salvo. As telas recebem em segundos.');
      await reload();
    },
  });
  pintaModo();
}

export default async function paintSom(box, ctx) {
  const again = async () => { await paintSom(box, ctx); };
  const [ra, rl, rs] = await Promise.all([tapi('/api/audios').catch(() => null), tapi('/api/audio-listas').catch(() => null), tapi('/api/spots').catch(() => null)]);
  const audios = ra?.audios || []; const listas = rl?.listas || []; const spots = rs?.spots || [];
  const urlDe = new Map(audios.map((a) => [a.id, a.url]));
  // o que cada layout de som toca agora (para mostrar onde cada lista está)
  const onde = new Map();
  await Promise.all(layoutsDeSom().map((l) => tapi(`/api/tvcorp/layouts/${l.id}/radio`).then((r) => { if (r?.station) onde.set(l.id, String(r.station.id)); }, () => {})));

  /* ---- meus áudios */
  const arq = el('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.ogg,.wav', multiple: true, hidden: true, 'aria-label': 'Escolher áudios' });
  arq.addEventListener('change', guard(async () => {
    const fl = [...(arq.files || [])]; arq.value = '';
    let n = 0;
    for (const file of fl) {
      if (file.size > AUDIO_MAX) { toast(`"${file.name}" passa de 30 MB.`, true); continue; }
      toast(`Enviando "${file.name}"…`);
      await tupload(`/api/audios?nome=${encodeURIComponent(file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80))}`, file, { type: file.type || 'application/octet-stream' });
      n++;
    }
    if (n) { toast(`${n} áudio(s) enviado(s).`); await again(); }
  }));
  const apagarAudio = (a) => guard(async () => {
    if (!confirm(`Apagar o áudio "${a.nome}"? Ele sai das listas de músicas e dos spots, e o layout que tocava ele fica sem som de fundo.`)) return;
    await tapi(`/api/audios/${a.id}`, { method: 'DELETE' }); toast('Áudio apagado.'); await again();
  });

  /* ---- listas */
  const lays = D().layouts || [];
  const ondeTxt = (l) => lays.filter((x) => onde.get(x.id) === l.station).map((x) => x.name);
  const linhasListas = listas.map((l) => el('tr', {},
    el('td', {}, el('b', { text: l.nome })),
    el('td', { text: `${l.itens.length} música(s)${l.aleatorio ? ' · aleatória' : ''}` }),
    el('td', {}, ...(ondeTxt(l).length ? ondeTxt(l).map((n) => chip(n)) : [el('span', { class: 'dim small', text: 'em nenhum layout' })])),
    el('td', { class: 'pf-actions' },
      btn('▶ Ouvir', () => ouvir(l.itens.map((id) => urlDe.get(id))), 'small'),
      btn('Editar', () => editarLista(l, audios, onde, again), 'small primary'),
      btn('Apagar', guard(async () => { if (!confirm(`Apagar a lista "${l.nome}"? Os layouts que tocam ela ficam sem som de fundo.`)) return; await tapi(`/api/audio-listas/${l.id}`, { method: 'DELETE' }); await again(); }), 'small danger'))));

  /* ---- spots */
  const agora = agoraLocal();
  const linhasSpots = spots.map((sp) => {
    const prox = sp.ativo ? proximasVezes(regraDoSpot(sp), agora, 1)[0] : null;
    const layNomes = (sp.layouts || []).map((id) => lays.find((x) => x.id === id)?.name || `#${id}`);
    return el('tr', {},
      el('td', {}, el('b', { text: sp.nome }), el('div', { class: 'dim small', text: sp.itens.map((id) => audios.find((a) => a.id === id)?.nome || '(apagado)').join(' → ') })),
      el('td', { text: textoDoSpot(sp) }),
      el('td', {}, el('div', { text: scopeText(sp.scope?.kind, sp.scope) }), layNomes.length ? el('div', { class: 'dim small', text: `só nos layouts: ${layNomes.join(', ')}` }) : null),
      el('td', { text: prox ? `${WEEK_SHORT[prox.dia]} ${minHm(prox.minuto)}` : '—' }),
      el('td', {}, chip(sp.ativo ? 'ligado' : 'pausado', sp.ativo ? 'tc-ok' : 'tc-pending')),
      el('td', { class: 'pf-actions' },
        btn('▶ Ouvir', () => ouvir(sp.itens.map((id) => urlDe.get(id))), 'small'),
        btn('Editar', () => editarSpot(sp, audios, again), 'small primary'),
        btn(sp.ativo ? 'Pausar' : 'Ligar', guard(async () => { await tapi(`/api/spots/${sp.id}`, { method: 'PUT', body: { ...sp, ativo: !sp.ativo } }); await again(); }), 'small'),
        btn('Apagar', guard(async () => { if (!confirm(`Apagar o spot "${sp.nome}"?`)) return; await tapi(`/api/spots/${sp.id}`, { method: 'DELETE' }); await again(); }), 'small danger')));
  });

  put(box,
    note('Tudo o que toca de som nas telas. O som de fundo (rádio, música ou lista de músicas) vale para os layouts sem o vídeo ao vivo; os spots interrompem qualquer programação, com ou sem vídeo.'),
    el('h3', { text: '📢 Spots: áudios que interrompem a programação' }),
    note('Ex.: a cada 15 minutos, "Ofertas do dia"; ou às 12:00 e às 18:00, o aviso de fechamento. Na hora, a TV cala a rádio, a música, o vídeo e o YouTube, toca o spot e depois volta o som normal.'),
    btns(btn('+ Novo spot', () => editarSpot(null, audios, again), 'primary'), btn('■ Parar de ouvir', parar, 'small'), el('span', { class: 'dim small', text: `${spots.length} de ${SPOT_LIMITS.porEmpresa}` })),
    linhasSpots.length ? table(['Spot', 'Quando', 'Para onde', 'Próxima vez', 'Situação', ''], linhasSpots) : empty('Nenhum spot ainda.'),
    el('h3', { text: '📻 Listas de músicas (som de fundo)' }),
    note('Várias músicas em sequência, repetindo, como o som de fundo dos layouts sem vídeo (no lugar da rádio). Para uma rádio ou um áudio só, use o "Na TV agora" do Início ou o editor do layout.'),
    btns(btn('+ Nova lista de músicas', () => editarLista(null, audios, onde, again), 'primary')),
    linhasListas.length ? table(['Lista', 'Músicas', 'Tocando nos layouts', ''], linhasListas) : empty('Nenhuma lista ainda.'),
    el('h3', { text: '🎵 Meus áudios' }),
    note('Músicas, locuções e vinhetas da empresa: MP3, M4A, OGG ou WAV até 30 MB cada (até 100 áudios). Use só áudios que a empresa tem o direito de tocar em público.'),
    btns(btn('⬆️ Enviar áudios', () => arq.click(), 'primary')), arq,
    audios.length ? table(['Áudio', ''], audios.map((a) => el('tr', {}, el('td', { text: a.nome }),
      el('td', { class: 'pf-actions' }, btn('▶ Ouvir', () => ouvir([a.url]), 'small'), btn('Apagar', apagarAudio(a), 'small danger')))))
      : empty('Nenhum áudio ainda.'));
}
