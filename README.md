# Fase 1 do Redesign do Painel (20/12/2026)

## O que foi feito

### 1. Reescrever `tokens.css` com dois temas (claro/escuro)
- **Tema claro** (`:root`): fundo `#F5F5F7`, texto `#1D1D1F`, cor de destaque Azul DIGITAL ISP `#0B6BDB` (claro) / `#3D9BFF` (escuro)
- **Tema escuro** (`[data-theme=dark]`): fundo `#1C1C1E`, texto `#F5F5F7`, cor de destaque Azul DIGITAL ISP `#3D9BFF` (claro) / `#0B6BDB` (escuro)
- **Fonte do sistema** (sem IBM Plex): `system-ui`, `SF Pro Text`, `SF Mono`
- **Escala de tamanhos de letra** (5 tamanhos: 10px → 18px)
- **Fim dos rótulos em mono maiúsculo**: `.status-tag` usa `font-sans` em vez de `font-mono` e não tem `text-transform: uppercase`

### 2. Ajustar `digitalisp.css` para respeitar os dois temas
- **Tema claro**: cor de destaque Azul DIGITAL ISP `#0B6BDB`
- **Tema escuro**: cor de destaque Azul DIGITAL ISP `#3D9BFF`
- **Mantém a marca** (azul-marinho, azul, ciano) conforme o design do kit

### 3. Como usar
- O painel agora tem suporte a dois temas: claro e escuro
- Para alternar, adicione `data-theme="light"` ou `data-theme="dark"` ao `<body>` (ou ao `:root` se usar JavaScript)
- Exemplo: `<body data-theme="dark">` → painel escuro
- O `tokens.css` já define todos os tokens antigos (`--bg`, `--panel`, `--line`, etc.) apontando para os novos `--c-*`

## Como testar
1. Inicie o painel localmente: `npm start`
2. Abra `http://localhost:3000/admin`
3. Para testar o tema claro: remova `data-theme` do `<body>` (padrão é claro)
4. Para testar o tema escuro: adicione `data-theme="dark"` ao `<body>`
5. Confira os testes: `npm test` (todos passaram)

## Próximos passos
- Fase 2: adicionar escolha de tema em "Minha conta"
- Fase 3: ajustar fontes e espaçamento conforme design system
- Fase 4: validar com o dono e publicar