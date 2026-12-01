// TV Corporativa · a prévia grande e ao vivo de um layout: ocupa a tela do computador, toca o canal ao vivo (HLS) na zona de
// vídeo e passa a playlist de cada zona item por item, no tempo de cada um, como a TV faz. Abre pelos Layouts (editor e
// cartões) e pela Grade (com as playlists da grade). Fechar para o vídeo e os relógios.
import { el, tapi, opt, note, btn, dialog, listOf } from './tvcorp-base.js';
import { montarPalco } from '../../shared/tvcorp-palco.js';
import { themeOf } from './tvcorp-midias.js';

/**
 * Abre a prévia. layout: { id?, orientation, zones, background, name }. Os itens de cada zona vêm do servidor, montados como
 * a TV recebe (POST /api/tvcorp/layouts/ao-vivo): a grade que usa o layout, ou as playlists escolhidas no próprio layout.
 * zonePlaylists: as da grade que está sendo editada. zoneItems: os itens que uma tela recebe agora (Ver a tela agora).
 */
export async function abrirPreviaViva(layout, { zonePlaylists = null, titulo = '', canalUrl = null, zoneItems = null, nota = null, cheia = false } = {}) {
  const paradas = [];
  const parar = () => { while (paradas.length) { try { paradas.pop()(); } catch { /* já parou */ } } };
  let somLigado = false;
  // passar os itens à mão: ‹ › (ou as setas do teclado) andam em todas as zonas; Pausar para o tempo de cada item
  let pausado = false; let zonas = [];
  const contador = el('span', { class: 'small dim tc-live-cont' });
  const salvo = Number.isInteger(layout.id) && layout.id > 0; // os modelos prontos não têm id
  const [canais, feeds, vivo] = await Promise.all([tapi('/api/hls').catch(() => []), tapi('/api/tvcorp/feeds').catch(() => null),
    zoneItems ? null : tapi('/api/tvcorp/layouts/ao-vivo', { method: 'POST', body: { ...(salvo ? { layoutId: layout.id } : {}), layout: { name: layout.name || 'Prévia', orientation: layout.orientation, zones: layout.zones, background: layout.background }, ...(zonePlaylists ? { zonePlaylists } : {}) } }).catch(() => null)]);
  const itensDaZona = zoneItems || vivo?.zones || {};
  // o clima de verdade (a fonte Clima da empresa), como a TV mostra
  const wf = listOf(feeds, 'feeds').find((f) => f.kind === 'weather' && f.enabled !== false && f.preview?.tempC != null)?.preview || null;
  const clima = wf ? { now: { temp: wf.tempC, cond: wf.cond, text: wf.text }, place: { city: wf.city } } : null;
  const listaCanais = (Array.isArray(canais) ? canais : []).filter((c) => c.ativo !== false);
  // fiel à TV: sem o canal da tela, vale o canal escolhido na zona de vídeo do próprio layout
  if (!canalUrl) { const ch = (layout.zones || []).find((z) => z.kind === 'video' && z.channel != null)?.channel; canalUrl = listaCanais.find((c) => Number(c.id) === Number(ch))?.url || null; }
  const canal = el('select', { 'aria-label': 'Canal ao vivo' }, ...listaCanais.map((c, i) => opt(c.url, c.name || `Canal ${i + 1}`, canalUrl ? c.url === canalUrl : i === 0)));
  const aviso = el('p', { class: 'small dim', 'aria-live': 'polite' });
  const palco = el('div', { class: `tc-live-palco${layout.orientation === 'port' ? ' port' : ''}` });
  let aplicaSom = () => {};

  // o núcleo (public/shared/tvcorp-palco.js) desenha e toca; aqui ficam o canal escolhido, as setas e o som
  async function montar() {
    parar();
    const p = await montarPalco(palco, layout, {
      itens: itensDaZona, audio: vivo?.audio || null, canalUrl: canal.value || listaCanais[0]?.url || null, theme: themeOf(), clima,
      ticker: ['Prévia ao vivo: o texto rolante da tela aparece aqui'], som: () => somLigado, pausado: () => pausado, aviso, aoMudar: () => contar(),
    });
    paradas.push(p.parar); aplicaSom = p.aplicaSom; zonas = p.zonas;
    contar();
    // as playlists escolhidas sem nada valendo agora: diz por que a zona está vazia
    if (zonePlaylists && !Object.values(itensDaZona).some((l) => Array.isArray(l) && l.length)) aviso.textContent = 'Nada para passar agora: a playlist está vazia ou os itens dela não valem neste dia e horário.';
  }
  canal.addEventListener('change', montar);
  // o contador da zona com mais itens (a principal quase sempre)
  function contar() { const z = zonas.reduce((a, b) => (!a || b.itens.length > a.itens.length ? b : a), null); contador.textContent = z ? `Item ${z.i + 1} de ${z.itens.length}${pausado ? ' · parado' : ''}` : ''; }
  const passar = (d) => { for (const z of zonas) if (z.itens.length > 1) z.ir(d); };
  const pausa = btn('⏸ Pausar', () => { pausado = !pausado; pausa.textContent = pausado ? '▶ Continuar' : '⏸ Pausar'; pausa.setAttribute('aria-pressed', String(pausado)); for (const z of zonas) z.mostrar(); }, 'small');
  pausa.setAttribute('aria-pressed', 'false');
  const setas = [btn('‹ Anterior', () => passar(-1), 'small'), btn('Próximo ›', () => passar(1), 'small'), pausa, contador];
  const tecla = (e) => { if (e.target?.closest?.('input, select, textarea')) return; if (e.key === 'ArrowRight') { e.preventDefault(); passar(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); passar(-1); } };
  document.addEventListener('keydown', tecla, true);
  const som = btn('🔇 Ligar o som', () => { somLigado = !somLigado; som.textContent = somLigado ? '🔊 Desligar o som' : '🔇 Ligar o som'; som.setAttribute('aria-pressed', String(somLigado)); aplicaSom(); }, 'small');
  som.setAttribute('aria-pressed', 'false');
  const origem = nota || (zoneItems ? null : vivo?.grade ? `Como as telas recebem agora: grade "${vivo.grade.name}".` : vivo ? 'Como as telas recebem: as playlists escolhidas no layout (nenhuma grade usa este layout ainda).' : null);
  const { dlg } = dialog(titulo || `Prévia ao vivo${layout.name ? ` · ${layout.name}` : ''}`, el('div', { class: 'tc-live' },
    el('div', { class: 'tc-live-bar' }, listaCanais.length && (layout.zones || []).some((z) => z.kind === 'video') ? el('label', { class: 'tc-live-sel' }, el('span', { class: 'small', text: 'Canal' }), canal) : null,
      ...setas, som, btn('Tela cheia', () => palco.requestFullscreen?.().catch(() => {}), 'small')),
    origem ? note(origem, 'small dim') : null, palco, aviso,
    note('Os itens passam no tempo de cada um, como na TV. Use ‹ › (ou as setas do teclado) para passar à mão e Pausar para parar o tempo. O som começa desligado (regra do navegador): use o botão para ouvir.', 'small dim')), { wide: true });
  dlg.classList.add('tc-live-dlg');
  if (cheia) dlg.classList.add('tc-live-cheia'); // a aba "ao vivo": ocupa a janela inteira
  dlg.addEventListener('close', () => { parar(); document.removeEventListener('keydown', tecla, true); });
  await montar();
  return { dlg };
}
