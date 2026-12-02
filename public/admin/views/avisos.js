// DIGITAL ISP · o módulo Aviso geral (#avisos/<sub>, menu lateral): o alerta em tela cheia em todas as telas (ou num grupo,
// numa unidade, num raio no mapa), separado em Enviar aviso, Em vigor, Histórico e Modelos prontos. A tela é a de sempre
// (paintAlertas de views/tvcorp-rede.js, com as partes); os dados da rede vêm de carregarDados (views/tvcorp.js), sem
// desenhar a TV Corporativa. Cada sub-tela tem o endereço próprio; o modelo escolhido vai no endereço (#avisos/enviar/evacuacao),
// então o "Usar este modelo" também abre em outra aba.
import { $, el } from '../lib.js';
import { put, note, label, btns, closeDialogs } from './tvcorp-base.js';
import { carregarDados } from './tvcorp.js';
import { paintAlertas, preencherAlerta } from './tvcorp-rede.js';
import { tvPreview } from '../../shared/telas-previa.js';
import { severityOf } from '../../shared/telas-tipos.js';

/** As sub-telas, na ordem do menu (index.html: os links #avisos/<sub>). */
export const SUBS = Object.freeze(['enviar', 'ativos', 'historico', 'modelos']);
const PARTS = { enviar: ['form'], ativos: ['ativos'], historico: ['historico'] };
/** Os modelos prontos: preenchem o formulário (dá para mudar tudo antes de enviar). durationMin: uma das durações do formulário. */
export const MODELOS = Object.freeze([
  { key: 'evacuacao', label: 'Evacuação', title: 'EVACUAÇÃO: saia agora', text: 'Siga as setas da saída de emergência até o ponto de encontro. Não use os elevadores e ajude quem precisa.', level: 'critical', sound: true, durationMin: 60 },
  { key: 'simulado', label: 'Simulado de evacuação', title: 'SIMULADO de evacuação', text: 'Isto é um treinamento. Siga as rotas de fuga com calma até o ponto de encontro e aguarde a liberação da brigada.', level: 'warn', sound: true, durationMin: 30 },
  { key: 'energia', label: 'Falta de energia', title: 'Falta de energia', text: 'Parte do prédio está sem energia. Mantenha a calma, evite os elevadores e siga as orientações da equipe.', level: 'warn', sound: true, durationMin: 60 },
  { key: 'reuniao', label: 'Reunião geral (aviso a todos)', title: 'Reunião geral', text: 'Todos no auditório às 15h. A presença de cada um é importante.', level: 'info', sound: false, durationMin: 60 },
  { key: 'chuva', label: 'Chuva forte e tempo', title: 'Alerta de chuva forte', text: 'Previsão de temporal nas próximas horas. Evite as áreas que alagam e só saia se for preciso.', level: 'warn', sound: true, durationMin: 180 },
  { key: 'sistema', label: 'Sistema fora do ar', title: 'Sistema fora do ar', text: 'O sistema está indisponível no momento e a equipe já trabalha para normalizar. Obrigado pela paciência.', level: 'info', sound: false, durationMin: 60 },
].map((m) => Object.freeze(m)));
const MODELO = Object.fromEntries(MODELOS.map((m) => [m.key, m]));

const A = { sub: 'enviar', seq: 0 };
const ctx = { reload: async () => { await carregarDados(); await paint(); }, repaint: () => paint(), go: (tab) => { location.hash = `#tvcorp/${tab}`; }, refreshBadge: () => {} };

function paintModelos(box) {
  put(box,
    note('Modelos prontos para o que é urgente. Escolha um: o formulário abre preenchido e você ainda escolhe para onde vai, ajusta o texto e confere a prévia antes de enviar.'),
    el('div', { class: 'sn-galeria av-modelos' }, ...MODELOS.map((m) => el('div', { class: 'card sn-lay' },
      tvPreview({ alert: { level: m.level, head: severityOf(m.level).word, title: m.title, text: m.text } }),
      el('b', { text: m.label }),
      el('p', { class: 'dim small', text: `${severityOf(m.level).label} · ${m.sound ? 'com som' : 'sem som'} · fica ${m.durationMin >= 60 ? `${m.durationMin / 60} h` : `${m.durationMin} min`}` }),
      btns(el('a', { class: 'btn small primary', href: `#avisos/enviar/${m.key}`, text: 'Usar este modelo' }))))));
  return Promise.resolve();
}

async function paint() {
  const root = $('#avPanel');
  if (!root) return;
  const seq = ++A.seq;
  const out = el('div', { class: 'pf-box tc-box av-box' });
  try {
    if (A.sub === 'modelos') await paintModelos(out);
    else await paintAlertas(out, ctx, { parts: PARTS[A.sub], afterSend: async () => { location.hash = '#avisos/ativos'; } });
    if (seq === A.seq) put(root, out);
  } catch (e) {
    if (seq === A.seq) put(root, el('div', { class: 'pf-banner', role: 'alert' }, el('b', { text: 'Não deu para abrir esta tela. ' }), el('span', { text: e.message || String(e) })));
  }
}

export default {
  id: 'avisos',
  /** sub: a sub-tela; extra: o modelo escolhido (#avisos/enviar/<modelo>). */
  async load(sub, extra = null) {
    closeDialogs(); clearInterval(paintAlertas.tick);
    A.sub = SUBS.includes(sub) ? sub : 'enviar';
    if (A.sub === 'enviar' && MODELO[extra]) { const m = MODELO[extra]; preencherAlerta({ title: m.title, text: m.text, level: m.level, sound: m.sound, durationMin: m.durationMin }); }
    const root = $('#avPanel');
    if (root) put(root, note('Carregando…'));
    try { await carregarDados(); } catch (e) {
      if (root) put(root, el('div', { class: 'card pf-empty' }, label('O aviso geral ainda não está disponível'),
        note(e?.code === 'feature_unavailable' ? 'O alerta em tela cheia vem com as telas e a rede, que não estão no plano desta conta.' : `O servidor não respondeu pela rede de telas: ${e.message || e}`)));
      return;
    }
    await paint();
  },
  leave() { closeDialogs(); clearInterval(paintAlertas.tick); }, // a contagem "Mostraram" para de andar fora da tela
};
