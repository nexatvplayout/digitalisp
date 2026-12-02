// Painel · o botão do WhatsApp Web (avisos de tela fora do ar, cobrança e "Falar no WhatsApp" do cadastro do cliente).
// O link sai de public/shared/whatsapp.js (o único lugar com o endereço do WhatsApp). Com número: um link que abre noutra
// aba (target=_blank, rel=noopener) a conversa com a mensagem pronta. Sem número: o botão desabilitado, com a dica.
import { el } from './lib.js';
import { linkWhatsapp } from '../shared/whatsapp.js';

export { numeroWhatsapp, primeiroWhatsapp, linkWhatsapp, mensagemTelaFora, mensagemCobranca } from '../shared/whatsapp.js';

export const DICA_SEM_NUMERO = 'Cadastre o WhatsApp do cliente';

/**
 * O botão. numero: qualquer formato (normaliza aqui); texto: a mensagem pronta (vazia = a conversa em branco).
 * classe: a do botão do lugar (padrão 'btn small'); semNumero: a dica do botão desabilitado.
 */
export function botaoWhatsapp({ numero, texto = '', rotulo = 'Avisar no WhatsApp', semNumero = DICA_SEM_NUMERO, classe = 'btn small' } = {}) {
  const href = linkWhatsapp(numero, texto);
  if (!href) return el('button', { type: 'button', class: `${classe} wa-btn`, disabled: true, title: semNumero, 'aria-label': `${rotulo}: ${semNumero}`, text: rotulo });
  return el('a', { class: `${classe} wa-btn`, href, target: '_blank', rel: 'noopener', title: 'Abre o WhatsApp (o Web no computador, o app no celular) na conversa, com a mensagem pronta: é só enviar', text: rotulo });
}
