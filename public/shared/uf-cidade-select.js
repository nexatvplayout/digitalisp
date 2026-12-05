// UF e Cidade só por seleção (duas listas <select>, lista oficial do IBGE em municipios-ibge.json), para formulários simples
// que mandam o FormData direto: os campos saem com name="uf" e name="municipio" (o nome da cidade, como antes).
// Usado no cadastro de parceiros do superadmin e no formulário de indicar cliente do painel do parceiro (/revenda/).
//   const { uf, cidade } = ufCidadeSelects({ uf: 'RJ', municipio: 'Rio de Janeiro' });
// Uma cidade antiga que não está na lista (digitada antes de existir a lista) continua aparecendo como opção, para não sumir.
import { UFS } from './br-docs.js';
import { loadMunicipios } from './uf-city.js';

function opt(value, text, selected) {
  const o = document.createElement('option');
  o.value = value; o.textContent = text; o.selected = Boolean(selected);
  return o;
}

export function ufCidadeSelects({ uf = '', municipio = '', nomeUf = 'uf', nomeCidade = 'municipio' } = {}) {
  const ufAtual = String(uf || '').toUpperCase();
  const selUf = document.createElement('select');
  selUf.name = nomeUf; selUf.autocomplete = 'address-level1';
  selUf.append(opt('', 'Escolha o estado', !ufAtual),
    ...Object.entries(UFS).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')).map(([k, n]) => opt(k, `${n} (${k})`, k === ufAtual)));
  const selCidade = document.createElement('select');
  selCidade.name = nomeCidade; selCidade.autocomplete = 'address-level2';

  const preencher = async (cidade) => {
    const u = selUf.value;
    if (!u) { selCidade.replaceChildren(opt('', 'Escolha o estado primeiro', true)); selCidade.disabled = true; return; }
    selCidade.replaceChildren(opt('', 'Carregando…', true)); selCidade.disabled = true;
    let lista = [];
    try { lista = ((await loadMunicipios()).byUf.get(u) || []).map((m) => m.name); } catch { /* sem a lista: fica só a cidade já gravada */ }
    if (selUf.value !== u) return; // trocou de estado enquanto carregava
    const nomes = [...lista];
    if (cidade && !nomes.includes(cidade)) nomes.unshift(cidade);
    selCidade.replaceChildren(opt('', 'Escolha a cidade', !cidade), ...nomes.map((n) => opt(n, n, n === cidade)));
    selCidade.disabled = false;
  };
  selUf.addEventListener('change', () => preencher(''));
  const pronto = preencher(ufAtual && UFS[ufAtual] ? municipio : '');
  return { uf: selUf, cidade: selCidade, pronto };
}
