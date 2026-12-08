// Minha conta → SUAS TELAS (07/12): a conta direta no plano por tela vê quantas telas contratou e quantas usa, e compra mais
// sozinha. A compra gera a fatura no Asaas (as telas novas × o preço da tela); o Pix aparece primeiro, aqui mesmo (o QR Code e
// o copia e cola); boleto e cartão na página do Asaas. Quando o pagamento é confirmado, as telas novas entram sozinhas e a
// mensalidade passa a ser pelo total (server/compra-telas.js). As outras contas não veem o quadro.
import { el, api, toast, guard } from '../lib.js';

const reais = (c) => `R$ ${(Number(c || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** O Pix primeiro: o QR Code, o copia e cola e o botão de copiar; o link do Asaas para boleto e cartão. */
export function caixaPagamento(j) {
  const out = [];
  if (j.pix?.copiaECola) {
    out.push(el('h4', { text: 'Pague com Pix' }));
    if (j.pix.qrCode) out.push(el('img', { class: 'mt-qr', src: j.pix.qrCode, alt: 'QR Code do Pix' }));
    const cc = el('textarea', { class: 'mt-pix', readonly: true, rows: 3 }); cc.value = j.pix.copiaECola;
    const bt = el('button', { type: 'button', class: 'primary', text: 'Copiar o código do Pix' });
    bt.addEventListener('click', () => navigator.clipboard?.writeText(j.pix.copiaECola).then(() => toast('Código do Pix copiado.'), () => { cc.select(); document.execCommand('copy'); toast('Código do Pix copiado.'); }));
    out.push(cc, bt, el('p', { class: 'dim', text: 'No app do seu banco: Pix → copia e cola (ou leia o QR Code). A confirmação é na hora.' }));
  }
  if (j.pagarEm) out.push(el('p', {}, el('a', { href: j.pagarEm, target: '_blank', rel: 'noopener', text: j.pix?.copiaECola ? 'Outras formas de pagamento (boleto ou cartão)' : 'Pagar a fatura (Pix, boleto ou cartão)' })));
  return out;
}

// confere a cada 5 s, enquanto houver compra aguardando o pagamento e o quadro estiver na tela: paga, o quadro se refaz
function vigiar(box, telasAntes) {
  clearTimeout(box._vigia);
  box._vigia = setTimeout(async () => {
    if (!box.isConnected) return;
    let s; try { s = await api('/api/minhas-telas'); } catch { vigiar(box, telasAntes); return; }
    if (s?.pode && !s.pendente && s.telas > telasAntes) { toast(`Pagamento confirmado: agora são ${s.telas} telas.`); await paintMinhasTelas(box); return; }
    vigiar(box, telasAntes);
  }, 5000);
}

export async function paintMinhasTelas(box) {
  let s;
  try { s = await api('/api/minhas-telas'); } catch { return; }
  if (!s?.pode) { box.replaceChildren(); return; }
  const qtd = el('input', { type: 'number', min: 1, max: Math.max(1, (s.maximo || 100) - s.telas), value: 1, inputmode: 'numeric', 'aria-label': 'Quantas telas a mais' });
  const total = el('p', { class: 'mt-total' });
  const conta = () => { const n = Math.max(1, Math.round(Number(qtd.value) || 1)); total.textContent = `${n} tela${n > 1 ? 's' : ''} a mais × ${reais(s.precoCents)} = ${reais(s.precoCents * n)} (o 1º mês). Depois, a mensalidade passa para ${reais(s.precoCents * (s.telas + n))}.`; return n; };
  qtd.addEventListener('input', conta);
  const pagar = el('div', { class: 'mt-pagar' });
  const comprar = el('button', { type: 'button', class: 'primary', text: 'Comprar mais telas' });
  comprar.addEventListener('click', guard(async () => {
    const n = conta();
    comprar.disabled = true;
    try {
      const r = await api('/api/minhas-telas/comprar', { method: 'POST', body: { telas: n } });
      toast(`Compra de ${n} tela${n > 1 ? 's' : ''} gerada. Assim que o pagamento for confirmado, elas entram sozinhas.`);
      pagar.replaceChildren(el('h4', { text: `Mais ${n} tela${n > 1 ? 's' : ''}: ${reais(r.valorCents)}` }), ...caixaPagamento(r),
        el('p', { class: 'dim', text: 'Aguardando a confirmação do pagamento… este quadro avisa sozinho.' }));
      vigiar(box, s.telas);
    } finally { comprar.disabled = false; }
  }));
  const pend = s.pendente ? el('div', { class: 'mt-pend' }, el('p', {}, el('b', { text: `Compra de ${s.pendente.telas} tela${s.pendente.telas > 1 ? 's' : ''} aguardando o pagamento.` }), ' Assim que for paga, as telas entram sozinhas.'),
    s.pendente.link ? el('p', {}, el('a', { href: s.pendente.link, target: '_blank', rel: 'noopener', text: 'Pagar a fatura (Pix, boleto ou cartão)' })) : null) : null;
  box.replaceChildren(el('div', { class: 'card ct-card mt-card' },
    el('h3', { text: 'Suas telas' }),
    el('p', {}, 'Telas contratadas: ', el('b', { text: String(s.telas) }), ` · em uso: ${s.usadas}`),
    el('p', { class: 'dim', text: `Mensalidade: ${reais(s.mensalCents)} (${reais(s.precoCents)} por tela).` }),
    pend,
    !s.pendente && s.podeComprar && s.telas < (s.maximo || 100) ? el('div', { class: 'mt-compra' },
      el('label', {}, 'Quantas telas a mais?', qtd), total, comprar, pagar) : null,
    !s.podeComprar ? el('p', { class: 'dim', text: 'Só o administrador da conta pode comprar mais telas.' }) : null));
  conta();
  if (s.pendente) vigiar(box, s.telas);
}
