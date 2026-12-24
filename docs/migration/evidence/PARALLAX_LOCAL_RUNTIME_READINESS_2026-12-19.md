# Parallax V4.1 — workspace temporário e gate de prontidão (2026-12-19)

## Ambiente e execução

- Renderer aberto: `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html`.
- Branch/SHA: `codex/v41-parallax-integration` / `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Electron iniciado pelo `node_modules/.bin/electron/cli.js .` do checkout; `PARALLAX_USER_DATA` apontava para `%TEMP%\parallax-v41-interactive-390c33356fbe446e8ff0de41bc7fc9fd\userdata` e `DZ23_ALLOW_PAID=false`.
- Workspace descartável: `%TEMP%\parallax-v41-project-fixture-03ffbd12ed724d479b88c52090460488`, contendo apenas `README.md` de fixture. Foi autorizado somente nesse perfil temporário. Nenhum caminho de origem foi removido/modificado; nenhuma missão ou chamada a CLI/provedor foi enviada.

## Evidência observada

1. `Missões do projeto` aceitou a pasta descartável, exibiu sua identidade local e depois “Nenhuma missão encontrada”. Os controles de resposta API/OAuth estavam visíveis; o botão iniciar permaneceu desabilitado sem dados/credenciais, e ACP informou que exige dois perfis distintos.
2. `Agentes` abriu `Projeto e missões`; após selecionar a mesma pasta como workspace autorizado, mostrou “Nenhuma missão registrada neste runtime para este workspace”.
3. A prontidão local produziu `Execução bloqueada até resolver os pré-requisitos`. O único item verificado foi `workspace`. Permaneceram pendentes:
   - `acp_executor_injection`: Electron não injeta callback ACP confiável na composição;
   - `acp_executor`: nenhum perfil ACP real verificado associado ao executor;
   - `process_isolation`: isolamento filesystem/rede de processo ACP real não comprovado;
   - `cost_bound`: falta limite finito de custo ligado à execução;
   - `dispatch_permission`: `mission_start`/`mission_resume` continuam bloqueadas.
4. A rota do runtime exibiu ferramentas locais de descoberta/estado/workspace. Não iniciou tarefa. Texto da própria UI informa que readiness não inicia CLIs nem chama provedores.

## Conclusão

- PASS: autorização e apresentação da pasta descartável; seleção do workspace no host; estado vazio de histórico; o painel comunica os gates e mantém execução bloqueada sem pré-requisitos.
- PARTIAL/NOT_VERIFIED: a rota de missões e o readiness não demonstram execução/revisão ACP, isolamento real, OAuth/API conectado, persistência após reinício, aplicação de staged changes ou auditoria independente.
- Isto é execução da build local com Electron, não da instalação distribuída. Não promove IDs da matriz V4.1; 131 permanecem `NOT_VERIFIED`.

## Revalidação posterior de controles de missão (2026-12-21)

Este relatório é uma captura de 2026-12-19. Depois dela, a superfície MCP passou a aceitar `job_id` para pausa, retomada e cancelamento. Jobs de sessões provider/ACP do Parallax são mapeados pelo ID exato para uma missão cuja pasta registrada corresponde ao workspace atualmente selecionado; pausa/cancelamento pedem confirmação nativa, e retomada preserva a confirmação e o aviso de custo da função de sessão existente. O host de runtime continua sem liberar `mission_start` na allowlist comum; retomada avulsa usa um método de uma chamada após consentimento.

A revalidação local mais recente: typecheck PASS, 42 testes focados PASS (5 arquivos), suite completa 555 PASS / 1 skipped, build do plugin PASS e build Electron/renderer PASS. Ainda não há teste de diálogo Electron nativo com job real, nem custo máximo finito comprovado. Portanto `ready` continua falso; esta implementação local não promove requisitos da matriz nem comprova operação instalada.
