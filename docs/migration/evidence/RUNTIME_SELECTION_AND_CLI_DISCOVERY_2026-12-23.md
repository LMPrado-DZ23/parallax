# Evidência parcial — seleção de runtime e descoberta CLI — 2026-12-23

## Estado e escopo

- Projeto: Parallax, checkout `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- HEAD local e remoto observado: `9fabf32181c6bdeb49c3f3c8abb6279790c69267`.
- Esta evidência cobre três fatias pequenas de runtime. Não homologa a unificação dos três repositórios, execução real de CLI, inferência por API/OAuth ou release.
- Sem chamadas a provedores, autenticação interativa ou consumo de créditos.

## Mudanças e evidências

### Revisão de saída CLI

- Commit `5ad09fc1ab6033b53b7d2a05e27a0c3f5680791c` atualiza a descrição pública de `mission_start` para refletir papéis CLI `worker` e `reviewer`, limita a evidência de revisão ao patch bruto vindo de tarefas CLI dependentes e recusa contexto maior que 60.000 caracteres sem truncamento.
- Testes focados antes do commit: `node --test test/mission-cli-review-evidence.test.js` — 4/4; contrato/prompt em `mission-acp-dispatch.test.js` — 1 teste selecionado. `npm run check` — 284 arquivos JavaScript, 0 problemas.
- CI `51403830407` para esse SHA: **4/4 jobs success** (Agents runtime, Agents runtime Windows Job Object, Desktop application, Provider bridge).
- Limite: impedir o mesmo `cli_id` em dependência direta é uma proteção parcial. IDs distintos não comprovam contas, provedores ou modelos distintos. Missão CLI real autenticada e efeito no workspace continuam `NOT_VERIFIED`.

### Descoberta de binários homônimos

- Commit `4326a21cffa9a1c4e5d41219a54e9a5dbdf7958e` faz a descoberta preservar, por alias, cada executável em caminhos PATH distintos, com deduplicação de caminho que respeita caixa no Windows e ordem original do PATH.
- Teste: `node --test integrations/agents-runtime/test/cli-discovery.test.js` — 4/4. `git diff --check` — 0 erros. `npm run check:agents-runtime-bundle` — PASS, smoke: verifier fail-closed, 40 tools MCP listadas, `mission_start` descobrível; nenhuma missão despachada.
- Revisão independente do commit: sem achado bloqueador no escopo; classificou cobertura INT-04/U02 como parcial e anotou riscos de deduplicação entre aliases, caixa em caminhos do ramo `spec.locate` e volume de resultados.
- CI `51406322419` para esse SHA: **4/4 jobs success**.
- Limite: descoberta enumera instalações; não prova versão, autenticação, capacidade de tarefa, execução ou identidade independente. O resumo MCP não deve ser interpretado como autorização.

### IDs duplicados no roteamento

- Commit `9fabf32181c6bdeb49c3f3c8abb6279790c69267` exclui candidatos de roteamento com o mesmo ID (`duplicate_id`), evitando seleção ambígua conforme a ordem de descoberta.
- `node --test integrations/agents-runtime/test/routing-complexity.test.js` — 11/11; `npm run check --prefix integrations/agents-runtime` — 284 arquivos JavaScript, 0 problemas; `npm run check:agents-runtime-bundle` — PASS.
- Revisão independente: **CONFIRMAR** para a mudança estreita; o teste prova duas ordens de candidatos duplicados e fallback estável.
- CI `51408376258` para esse SHA: **4/4 jobs success** (Agents runtime, Agents runtime Windows Job Object, Desktop application, Provider bridge).
- Limite: não prova diversidade real de identidades executor/auditor, preços/capacidades de operações externas ou integração real entre CLI/API/OAuth.

## Disposição de um achado MCP divergente

Uma auditoria auxiliar alegou que `/v1/runtime/inspect` não permitia `mission_resume`. O checkout contém `mission_resume` na allowlist e validação de job/lease em `src/main/dz23-mcp-runtime-bridge.ts`; `src/main/dz23-mcp-runtime-bridge.test.ts` exercita a operação na mesma rota. Verificação local: `npx --no-install vitest run src/main/dz23-mcp-runtime-bridge.test.ts` — **17/17 pass**. O achado foi classificado como falso positivo, sem alteração de código. Isso não prova equivalência completa de todas as ferramentas MCP e UI.

## Matriz V4.1 e progresso

- Arquivo canônico em `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`: SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- Contagem: 132 IDs únicos; 132 `NOT_VERIFIED`; zero vínculos em `ID atômico vinculado`.
- Portanto, a contagem bruta é 0 de 132 linhas marcadas como verificadas, mas o progresso oficial permanece **NOT_VERIFIED**: o GOAL V4.1 §§150/498 exige reconciliação e aprovação do denominador atômico antes de calcular percentual. ETA em dias também permanece `NOT_VERIFIED`.
- Nenhum requisito da matriz foi promovido por estes testes focados.

## Próximos passos

1. Aguardar e registrar a conclusão dos quatro jobs do CI `51408376258`; corrigir e repetir se houver falha.
2. Reconciliar as funções MCP/CLI dos três repositórios com os IDs atômicos aprovados, sem alterar o conjunto dos 132 IDs.
3. Provar por teste real autorizado, ou manter `NOT_VERIFIED`, autenticação/identidade por instalação CLI, revisão independente, API/OAuth e execução segura em workspace descartável.
4. Continuar implementação em fatias verticais e preservar CI, diffs e trabalho local preexistente.
