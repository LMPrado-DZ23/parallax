# Parallax V4.1 — inspeção interativa do checkout (2026-12-19)

## Proveniência e isolamento

- Checkout carregado pela janela: `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html`.
- Processo de lançamento: `node_modules/.bin/electron/cli.js .` localizado no checkout acima; Electron resolveu o binário para o caminho compartilhado de dependência `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules\electron\dist\electron.exe`. A URL do renderer confirma a origem do conteúdo atual.
- `PARALLAX_USER_DATA` foi configurado para `C:\Users\lmpra\AppData\Local\Temp\parallax-v41-interactive-390c33356fbe446e8ff0de41bc7fc9fd\userdata`; cache e preferências do processo apareceram apenas nessa pasta temporária.
- Sem provider calls, sem pasta de projeto autorizada, sem conexão CLI, sem OAuth e sem clique no comando de verificação que a UI anuncia como cobrando uma pergunta.

## Observações da interface acessível

- A rota/tela “Missões do projeto” abriu. Exibiu “Nenhuma pasta autorizada”, botão “Adicionar pasta” e atualização desabilitada. O fluxo após autorizar pasta e histórico de missão não foi exercitado.
- Em Configurações → Provedores → Google Gemini: URL base exibida para `generativelanguage.googleapis.com/v1beta/openai`, campo de chave vazio, busca de modelos desabilitada e Google Cloud (Gemini API) “Não conectado”, com ação “Conectar”. Isso confirma controles visíveis, não OAuth/API funcionando.
- Em Configurações → Provedores → IAs pelo terminal (CLI): catálogo detectou Gemini CLI 0.71.1, Qwen Code 0.29.1 e Codex CLI 0.172.0 como disponíveis; no cartão Gemini CLI, estado “Pronta”. Todas estavam com “Versão ainda não verificada”. A inspeção não acionou conexão nem verificação que consome cota. Disponibilidade/ajuda é evidência de descoberta local, não prova de autenticação nem execução de agente.
- Gemini CLI (CLI) mostrou texto de que executa isolada em pasta temporária, modo só leitura e sem ferramentas/MCP. Como não foi disparada tarefa e a mensagem é conteúdo da UI, comportamento real permanece NOT_VERIFIED.

## Resultado e limites

- PASS: processo Electron do checkout abriu; AX mostrou tela de missões vazia e Settings/Providers com rotas de API, OAuth e CLI presentes.
- NOT_VERIFIED: autorização/remoção de projeto, listagem e controle de missão, autenticação Gemini OAuth, chave Gemini API, autenticação/executor CLI, isolamento de execução, auditoria de executor/revisor e fluxos não vazios.
- A inspeção não satisfaz homologação H04/H11 nem promove IDs da matriz V4.1. Matriz canônica segue com 131 `NOT_VERIFIED`.
