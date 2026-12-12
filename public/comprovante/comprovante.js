// O comprovante de exibição pelo link: lê /api/comprovante/<token> e desenha o total, as peças, dia a dia e tela a tela.
// Tudo como texto (textContent): nada do servidor vira HTML.
const token = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');
const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'text') n.textContent = v; else if (v != null) n.setAttribute(k, v); }
  n.append(...kids.filter((x) => x != null));
  return n;
};
const num = (v) => Number(v || 0).toLocaleString('pt-BR');
const dia = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');
const horas = (sec) => { const s = Math.max(0, Math.round(Number(sec) || 0)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`; };
const tabela = (cab, linhas, numericas = []) => el('table', {},
  el('thead', {}, el('tr', {}, ...cab.map((c, i) => el('th', { text: c, class: numericas.includes(i) ? 'n' : null })))),
  el('tbody', {}, ...linhas.map((l) => el('tr', {}, ...l.map((c, i) => el('td', { text: String(c), class: numericas.includes(i) ? 'n' : null }))))));

$('imprimir').addEventListener('click', () => window.print());

async function abrir() {
  let r; let j = {};
  try { r = await fetch(`/api/comprovante/${encodeURIComponent(token)}`, { cache: 'no-store', credentials: 'omit' }); j = await r.json().catch(() => ({})); } catch { r = null; }
  if (!r?.ok) {
    $('quem').textContent = '';
    $('conteudo').replaceChildren(el('p', { class: 'cp-erro', text: j.error || 'Sem conexão. Tente de novo em instantes.' }));
    $('imprimir').hidden = true;
    return;
  }
  const marca = j.marca || {};
  $('marca').replaceChildren(marca.logo ? el('img', { src: marca.logo, alt: marca.nome || '' }) : marca.nome ? el('b', { text: marca.nome }) : '');
  document.title = `Comprovante de exibição${j.advertiser ? ` · ${j.advertiser}` : ''}`;
  $('quem').textContent = [j.advertiser ? `Anunciante: ${j.advertiser}` : '', `Período: ${dia(j.from)} a ${dia(j.to)}${j.aberto ? ' (atualizado até hoje)' : ''}`, marca.nome ? `Emitido por ${marca.nome}` : ''].filter(Boolean).join(' · ');
  const t = j.totals || {};
  const stat = (v, k) => el('div', { class: 'cp-stat' }, el('b', { text: v }), el('span', { class: 'cp-dim', text: k }));
  $('conteudo').replaceChildren(
    el('div', { class: 'cp-stats' }, stat(num(t.plays), 'exibições'), stat(horas(t.seconds), 'tempo na tela'), stat(num(t.devices), t.devices === 1 ? 'tela' : 'telas'), stat(num(t.days), t.days === 1 ? 'dia com exibição' : 'dias com exibição')),
    el('h2', { text: 'Peças' }),
    tabela(['Peça', 'Exibições', 'Tempo na tela', 'Telas'], (j.items || []).map((x) => [x.name || x.ref, num(x.plays), horas(x.seconds), num(x.devices)]), [1, 2, 3]),
    el('h2', { text: 'Dia a dia' }),
    (j.days || []).length ? tabela(['Dia', 'Exibições', 'Tempo na tela'], j.days.map((x) => [dia(x.day), num(x.plays), horas(x.seconds)]), [1, 2]) : el('p', { class: 'cp-dim', text: 'Nenhuma exibição destas peças no período ainda.' }),
    el('h2', { text: 'Tela a tela' }),
    (j.screens || []).length ? tabela(['Tela', 'Local', 'Exibições', 'Tempo na tela', 'Dias'], j.screens.map((x) => [x.name, [x.office, x.address].filter(Boolean).join(' · ') || '—', num(x.plays), horas(x.seconds), num(x.days)]), [2, 3, 4]) : el('p', { class: 'cp-dim', text: 'Nenhuma tela exibiu estas peças no período ainda.' }),
  );
  const ate = j.expiresAt ? new Date(j.expiresAt).toLocaleDateString('pt-BR') : null;
  $('nota').textContent = `Contagem feita pela própria tela a cada exibição, guardada mesmo sem internet e enviada ao voltar a conexão. Consultado em ${new Date(j.agora || Date.now()).toLocaleString('pt-BR')}.${ate ? ` Este link vale até ${ate}.` : ''}`;
}
abrir();
