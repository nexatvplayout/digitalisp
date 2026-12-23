// O tema do painel (claro, escuro ou automático), posto no <html> antes das folhas de estilo: a página não pisca.
// Script comum (sem módulo) no <head>; a escolha fica neste navegador (disp.tema) e se troca em Ajustes → Minha conta.
(function () {
  var KEY = 'disp.tema';
  var sistema = window.matchMedia('(prefers-color-scheme: dark)');
  function escolha() {
    var t = null;
    try { t = localStorage.getItem(KEY); } catch (e) { /* sem armazenamento: o claro */ }
    return t === 'escuro' || t === 'auto' ? t : 'claro';
  }
  function aplicar() {
    var t = escolha();
    document.documentElement.dataset.theme = t === 'escuro' || (t === 'auto' && sistema.matches) ? 'dark' : 'light';
  }
  aplicar();
  sistema.addEventListener('change', aplicar);
  window.addEventListener('storage', function (e) { if (e.key === KEY) aplicar(); }); // trocado em outra aba
  window.dispTema = {
    escolha: escolha,
    trocar: function (t) { try { localStorage.setItem(KEY, t); } catch (e) { /* só nesta página */ } aplicar(); window.dispatchEvent(new Event('disp:tema')); },
  };
})();
