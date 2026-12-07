// DIGITAL ISP · as INSTRUÇÕES que vão no e-mail de acesso de cada cadastro (07/12): o passo a passo (o mesmo do "Primeiros passos"
// do painel, server/guia.js) e os links úteis de cada um. Usado com emailDeAcesso (server/email.js): { passos, links }.
//   revenda          o painel, os primeiros passos e a instalação do app nas TVs
//   cliente direto   o painel (usuário final cadastrado pelo superadmin), com o instalador para TV box
//   cliente revenda  a entrada com a marca da revenda (/c/<cliente>), assinado pela revenda (sem o nome DIGITAL ISP)
//   parceiro         o painel do parceiro, a demonstração e o controle no celular

const base = (link) => String(link || '').replace(/[#?].*$/, '').replace(/\/+$/, '');

/** A revenda: o painel (/admin/), com o guia e a instalação. */
export function instrucoesRevenda(link) {
  const p = base(link);
  return {
    passos: [
      'Entre com o login e a senha provisória abaixo. No primeiro acesso, crie uma senha só sua.',
      'Complete os dados da revenda (CNPJ, responsável, contato e endereço): eles aparecem nas cobranças dos seus clientes.',
      'Envie a sua logo em Telas e conteúdo → Configurações. Ela aparece na entrada do painel dos seus clientes e na abertura das telas.',
      'Monte os planos que você vende aos seus clientes: número de telas, módulos e preço.',
      'Cadastre o primeiro cliente final. Ele recebe por e-mail o link, o login e a senha dele.',
      'Instale o app nas TVs do cliente (TV box Android, Samsung, LG ou navegador) e digite a chave da tela gerada em Telas.',
      'Gere as mensalidades do mês em Cobranças, ou registre os pagamentos recebidos por fora.',
    ],
    links: [['Painel da revenda', `${p}/`], ['Primeiros passos (guia na tela)', `${p}/#guia`], ['Como instalar o app nas TVs', `${p}/#tvcorp/instalar`]],
  };
}

/**
 * O cliente final. comRevenda: cadastrado por uma revenda (a entrada /c/<cliente> com a marca dela; sem links da plataforma).
 * origem: o endereço do site (para o instalador da TV box, só no cliente direto).
 */
export function instrucoesCliente(link, { comRevenda = false, origem = '' } = {}) {
  const passos = [
    'Entre com o login e a senha provisória abaixo. No primeiro acesso, crie uma senha só sua.',
    'Cadastre a sua loja ou unidade: o nome e o endereço de onde ficam as telas.',
    'Em Telas, clique em "+ TV box", escolha a unidade e gere a chave da tela (vale 24 horas).',
    'Instale o app na TV box Android ou na TV Samsung/LG, abra e digite a chave. A tela aparece no painel quando ativar.',
    'Em Mídias, envie as suas imagens e vídeos ou crie slides prontos a partir dos modelos.',
    'Em Playlists, monte a sequência do que vai passar.',
    'Na tela, escolha o layout e a playlist (ou use a Grade para horários). Pronto: a TV já mostra o conteúdo.',
  ];
  if (comRevenda) return { passos, links: [['Entrar no painel', link]] };
  const p = base(link); const o = base(origem);
  return {
    passos,
    links: [['Entrar no painel', `${p}/`], ['Primeiros passos (guia na tela)', `${p}/#guia`], ['Como instalar o app nas TVs', `${p}/#tvcorp/instalar`],
      ...(o ? [['Instalador para TV box (pelo computador)', `${o}/instaladores/tv-box.zip`]] : [])],
  };
}

/** O parceiro comercial: o painel, a demonstração (para a TV do cliente) e o controle (no celular). */
export function instrucoesParceiro(painel, { demo = null, controle = null } = {}) {
  return {
    passos: [
      'Entre no painel do parceiro com o login e a senha provisória abaixo. No primeiro acesso, crie uma senha só sua.',
      'Abra o link da demonstração na TV do cliente (ou no notebook ligado na TV) e toque em "Tela cheia".',
      'Abra o link do controle no seu celular: dali você troca o tipo de negócio, o layout, a faixa rolante, o vídeo do YouTube e a rádio, e mostra o nome do cliente na tela.',
      'Cadastre no painel os clientes que você indicar e acompanhe as comissões de cada um.',
      'Depois de cadastrado, um cliente só pode ser cancelado ou alterado pela DIGITAL ISP: fale com a gente.',
    ],
    links: [['Painel do parceiro', painel], ...(demo ? [['Demonstração (abra na TV do cliente)', demo]] : []), ...(controle ? [['Controle da demonstração (abra no celular)', controle]] : [])],
  };
}
