// NEXA Telas · a página do guichê (server/telas-senha.js, docs/TELAS.md §10). Aberta pelo endereço /reparticao/<token>/guiche
// que o gestor da repartição (ou a prefeitura) gera, como o do totem. O token do guichê SÓ chama a próxima senha, repete,
// marca "não compareceu", finaliza e encaminha: não emite senha, não vê nomes além do da senha em atendimento, não abre a
// página de controle. Sem login: quem tem o endereço atende; gerar outro derruba o anterior.
import { mostrarPanicos } from '/reparticao/alerta-panico.js';
const $ = (id) => document.getElementById(id);
const token = location.pathname.split('/').filter(Boolean)[1] || '';
const KEY = `nexa.guiche.${token.slice(0, 12)}`;
let G = null; let okTimer = null;

async function api(path, body) {
  const res = await fetch(`/api/guiche${path}`, {
    method: body ? 'POST' : 'GET', cache: 'no-store', referrerPolicy: 'no-referrer',
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}
const show = (id, msg) => { $(id).textContent = msg || ''; $(id).hidden = !msg; };
const ok = (msg) => { show('err', ''); show('ok', msg); clearTimeout(okTimer); okTimer = setTimeout(() => show('ok', ''), 5000); };
const err = (msg) => { show('ok', ''); show('err', msg); };
const option = (v, t, sel) => { const o = document.createElement('option'); o.value = String(v); o.textContent = t; o.selected = Boolean(sel); return o; };
const desk = () => $('deskName').value.trim();
// a senha deste guichê é a chamada por último nele (as anteriores seguem em atendimento até serem finalizadas)
const mine = () => (desk() ? [...G.serving].filter((t) => t.desk === desk()).sort((a, b) => (b.calledAt || 0) - (a.calledAt || 0))[0] || null : null);
const waited = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

function paint() {
  $('office').textContent = G.office; $('title').textContent = G.title;
  // o pânico de alguma sala: a faixa piscando com o bipe, até alguém encerrar
  mostrarPanicos(G.panic, { fechar: async (id) => { await api(`/panic/${id}/close`, {}); await load(); } });
  $('waiting').textContent = `${G.waiting} esperando`;
  const from = $('from').value;
  $('from').replaceChildren(option('', 'Todas as filas', !from), ...G.services.map((s) => option(s.id, s.name, String(s.id) === from)));
  const t = mine();
  $('code').textContent = t ? t.code : '—';
  // a senha na cor da classificação de risco (a mesma da TV)
  $('code').className = `r-now-code${t && t.risk ? ` rkt-${t.risk}` : ''}`;
  $('info').textContent = t ? `${t.service}${t.priority === 2 ? ' · 80 anos ou mais' : t.priority ? ' · preferencial' : ' · normal'}${t.name ? ` · ${t.name}` : ''} · chamada há ${waited(G.serverTime - t.calledAt)}` : (desk() ? 'Nenhuma senha em atendimento aqui. Toque em Chamar próxima.' : 'Escreva o nome deste guichê.');
  for (const id of ['repeat', 'requeue', 'noshow', 'finish']) $(id).disabled = !t;
  const keep = $('forwardTo').value;
  $('forwardTo').replaceChildren(...G.services.filter((s) => !t || s.id !== t.serviceId).map((s) => option(s.id, s.name, String(s.id) === keep)));
  $('forward').disabled = !t || !$('forwardTo').options.length;
  $('call').disabled = !G.services.length;
  // as salas e consultórios cadastrados viram sugestões para o nome do guichê
  $('rooms').replaceChildren(...(G.rooms || []).map((n) => option(n, n)));
  paintRisk(t);
  paintQueue();
}
const RISKS = ['vermelho', 'laranja', 'amarelo', 'verde', 'azul'];
/** A cor da senha em atendimento (só quando a repartição usa a classificação de risco). */
function paintRisk(t) {
  $('riskRow').hidden = false;
  if (!G.risk) { $('riskBtns').replaceChildren(Object.assign(document.createElement('span'), { className: 'r-dim', textContent: 'Desligada nesta unidade. Para usar, o responsável liga "Classificação de risco por cor" no painel: Unidades e grupos → Chamada de senha → 4.' })); return; }
  if (!t) { $('riskBtns').replaceChildren(Object.assign(document.createElement('span'), { className: 'r-dim', textContent: 'Chame uma senha para classificar (ou escolha a cor de cada senha na fila, abaixo).' })); return; }
  $('riskBtns').replaceChildren(...RISKS.map((k) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = `r-btn small g-rk${t.risk === k ? ' on' : ''}`;
    const dot = document.createElement('span'); dot.className = `r-risk rk-${k}`; dot.setAttribute('aria-hidden', 'true');
    b.append(dot, RISK_WORD[k]); b.setAttribute('aria-pressed', t.risk === k ? 'true' : 'false');
    b.addEventListener('click', run(() => api(`/tickets/${t.id}/risk`, { risk: t.risk === k ? null : k }), `Classificação: ${RISK_WORD[k]}.`));
    return b;
  }));
}
const RISK_WORD = { vermelho: 'Vermelho', laranja: 'Laranja', amarelo: 'Amarelo', verde: 'Verde', azul: 'Azul' };
/** Quem espera, na ordem de chamada, com o motivo de cada posição e o "Chamar esta" (sem nomes). */
function paintQueue() {
  const list = G.queue || [];
  $('queueBox').hidden = false; $('queueEmpty').hidden = list.length > 0;
  $('queue').replaceChildren(...list.map((t) => {
    const li = document.createElement('li');
    const tag = document.createElement('span'); tag.className = `r-tag${t.priority ? ' live' : ''}${t.risk ? ` rkb-${t.risk}` : ''}`; tag.textContent = t.code;
    const mid = document.createElement('span');
    const b = document.createElement('b');
    if (t.risk) { const dot = document.createElement('span'); dot.className = `r-risk rk-${t.risk}`; dot.setAttribute('role', 'img'); dot.setAttribute('aria-label', RISK_WORD[t.risk] || t.risk); b.append(dot); }
    b.append(`${t.service}${t.priority === 2 ? ' · 80 anos ou mais' : t.priority ? ' · preferencial' : ''}`);
    const sm = document.createElement('small'); sm.textContent = `espera ${waited(G.serverTime - t.queuedAt)}`;
    const why = document.createElement('small'); why.className = 'r-why'; why.textContent = `Por quê: ${t.reason || ''}`;
    mid.append(b, sm, why);
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'r-btn small'; btn.textContent = 'Chamar esta';
    btn.title = 'Chama esta senha para este guichê, fora da ordem (fica registrado no log da repartição)';
    btn.setAttribute('aria-label', `Chamar a senha ${t.code} agora`);
    btn.addEventListener('click', run(async () => {
      if (!desk()) { $('deskName').focus(); throw new Error('Escreva o nome deste guichê antes de chamar.'); }
      return api('/call', { desk: desk(), ticketId: t.id });
    }, (r) => `Chamando ${r.ticket.code} para ${r.call.desk} (fora da ordem, registrado).`));
    li.append(tag, mid);
    if (G.risk) {
      const sel = document.createElement('select'); sel.className = 'g-rk-sel'; sel.setAttribute('aria-label', `Classificação de risco da senha ${t.code}`);
      sel.append(option('', 'Sem cor', !t.risk), ...RISKS.map((k) => option(k, RISK_WORD[k], t.risk === k)));
      sel.addEventListener('change', run(() => api(`/tickets/${t.id}/risk`, { risk: sel.value || null }), `Senha ${t.code} classificada.`));
      li.append(sel);
    }
    li.append(btn);
    return li;
  }));
}
async function load() { G = await api(''); $('desk').hidden = false; paint(); }
const run = (fn, msg) => async () => { try { const r = await fn(); if (msg) ok(typeof msg === 'function' ? msg(r) : msg); await load(); } catch (x) { err(x.message); } };
const onMine = (path, body, msg) => run(async () => { const t = mine(); if (!t) throw new Error('Nenhuma senha em atendimento neste guichê.'); return api(`/tickets/${t.id}/${path}`, body ? body() : {}); }, msg);

// o nome do guichê fica guardado neste aparelho (antes só na aba aberta: fechou, tinha de digitar de novo)
const guardar = () => { try { localStorage.setItem(KEY, desk()); } catch { /* sem armazenamento */ } };
$('deskName').addEventListener('input', guardar);
$('deskName').addEventListener('change', () => { guardar(); if (G) paint(); });
$('call').addEventListener('click', run(async () => {
  if (!desk()) { $('deskName').focus(); throw new Error('Escreva o nome deste guichê (ex.: Guichê 3).'); }
  return api('/call', { desk: desk(), serviceId: $('from').value ? Number($('from').value) : null });
}, (r) => `Chamando ${r.ticket.code} para ${r.call.desk}.`));
$('repeat').addEventListener('click', onMine('repeat', null, 'Chamada mostrada de novo na tela.'));
$('noshow').addEventListener('click', onMine('noshow', null, 'Marcada como não compareceu.'));
$('requeue').addEventListener('click', onMine('requeue', null, 'A senha voltou para a fila, no lugar de antes.'));
$('finish').addEventListener('click', onMine('finish', null, 'Atendimento finalizado.'));
$('forward').addEventListener('click', onMine('forward', () => ({ serviceId: Number($('forwardTo').value) }), 'Senha encaminhada.'));

/* ------------------------------------------------------------------ DIGITAL ISP: os pedidos (preparando -> pronto -> entregue) */
// GET/POST /api/guiche/orders e /orders/:id/ready|done|back. Sem o modo pedidos no servidor, a seção fica escondida.
let ordersOn = null; let ordersAbertos = false;
const hora = (ms) => (ms ? new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
const botao = (text, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = `r-btn small${cls ? ` ${cls}` : ''}`; b.textContent = text; b.addEventListener('click', fn); return b; };
const orderRun = (fn, msg) => async () => { try { const r = await fn(); ok(typeof msg === 'function' ? msg(r) : msg); await loadOrders(); } catch (x) { err(x.message); } };
function orderItem(x, quando, ...botoes) {
  const li = document.createElement('li');
  const tag = document.createElement('span'); tag.className = 'r-tag live'; tag.textContent = x.code;
  const mid = document.createElement('span'); const sm = document.createElement('small'); sm.textContent = quando; mid.append(sm);
  li.append(tag, mid, ...botoes);
  return li;
}
function paintOrders(r) {
  const prep = r.preparing || []; const ready = r.ready || [];
  $('ordersBox').hidden = false;
  // abre sozinho na primeira vez que houver pedido (depois, fica como o atendente deixou)
  if ((prep.length || ready.length) && !ordersAbertos) { $('ordersDet').open = true; ordersAbertos = true; }
  $('ordersCount').textContent = `${prep.length} preparando · ${ready.length} pronto(s)`;
  $('ordersPrep').replaceChildren(...prep.map((x) => orderItem(x, `desde ${hora(x.at)}`,
    botao('Pronto', 'primary', orderRun(() => api(`/orders/${x.id}/ready`, {}), `Pedido ${x.code} pronto: aparece na TV.`)))));
  $('ordersReady').replaceChildren(...ready.map((x) => orderItem(x, `pronto às ${hora(x.readyAt)}`,
    botao('Entregue', 'primary', orderRun(() => api(`/orders/${x.id}/done`, {}), `Pedido ${x.code} entregue.`)),
    botao('Voltar', '', orderRun(() => api(`/orders/${x.id}/back`, {}), `Pedido ${x.code} voltou para preparando.`)))));
  $('ordersPrepEmpty').hidden = prep.length > 0; $('ordersReadyEmpty').hidden = ready.length > 0;
}
async function loadOrders() {
  if (ordersOn === false) return;
  try { const r = await api('/orders'); ordersOn = true; paintOrders(r); } catch { if (ordersOn === null) { ordersOn = false; $('ordersBox').hidden = true; } }
}
$('orderNew').addEventListener('click', orderRun(() => api('/orders', {}), (r) => `Pedido ${r.order.code} em preparo.`));
const lancar = orderRun(async () => {
  const c = $('orderCode').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,6}$/.test(c)) { $('orderCode').focus(); throw new Error('O número do pedido tem de 1 a 6 letras ou números.'); }
  const r = await api('/orders', { code: c });
  $('orderCode').value = '';
  return r;
}, (r) => `Pedido ${r.order.code} em preparo.`);
$('orderAdd').addEventListener('click', lancar);
$('orderCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lancar(); } });

const clock = () => { $('clock').textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
clock(); setInterval(clock, 20000);
try { $('deskName').value = localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || ''; } catch { /* sem armazenamento */ }
if (!/^[A-Za-z0-9_-]{32,64}$/.test(token)) err('Endereço incompleto. Peça o endereço do guichê ao responsável da repartição.');
else {
  load().catch((x) => err(x.message));
  loadOrders();
  setInterval(() => { if (!document.hidden) { load().catch(() => {}); loadOrders(); } }, 4000);
}
