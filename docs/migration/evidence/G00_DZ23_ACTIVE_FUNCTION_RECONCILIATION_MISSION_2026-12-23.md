# G00 — reconciliação funcional do delta ativo de missão DZ23

Data: 2026-12-23. Escopo: comparar duas divergências por bytes do worktree ativo do proprietário com a integração Parallax. Esta nota é evidência local de reconciliação funcional, não aprovação de requisito V4.1.

## Proveniência

- Worktree de origem DZ23: `C:\Users\lmpra\.codex\worktrees\goal-dz23\dz23-subagents-universal-mcp`, branch `codex/goal-v3.1-g03`, base `2a2c8085b7e41a52154f54d48647158780845191`.
- Destino: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`, branch `codex/v41-parallax-integration`, base da comparação `6b68343856007b3b08ad3a166423cbedeb216657`.
- SHA-256 do `src/mission-manager.js` ativo: `23DC63BF514425BEB3E961DCB5B866522A00ED2DB4DD05E6167A27F7E8F95531`.
- SHA-256 do `integrations/agents-runtime/src/mission-manager.js`: `B20FD54FB5E4B04CBE1B76E373860C5AA2D2D5658293DBCA0ED4702E26A00E54`.
- SHA-256 do `test/mission-manager-acp-executor.test.js` ativo: `476C4CCAE5C258B37299FC134E60CA97ED9605336A3CFB5C5A3A4139BC4CEFCA`.
- SHA-256 do teste integrado: `70B2C2986DAAE366FE259E1B14A9E4C29B727273B29A14B60EE728875097E387`.

## Reconciliação

| Caminho divergente | Mudança observada no worktree ativo | Correspondência no Parallax | Estado e limite |
|---|---|---|---|
| `src/mission-manager.js` | Passa o `acpExecutor` ao DAG, preserva `failed_nodes` e o estado do DAG após resultado incerto. | `integrations/agents-runtime/src/mission-manager.js` passa executor ACP e CLI, persiste/resume estado do DAG e conserva nós incertos; `mission-cancellation.js` e os checkpoints do DAG dão suporte ao ciclo. | `FUNCTIONALLY_COVERED_LOCALLY` para essas mudanças observadas. O arquivo integrado tem desenho mais amplo; a comparação não afirma equivalência de todo o runtime. |
| `test/mission-manager-acp-executor.test.js` | Tem quatro casos: despacho ACP, fail-closed sem executor, preservação de dispatch normal e cancelamento aguardando limpeza ACP. | Os quatro nomes/casos também existem no teste integrado, que contém 15 casos no total e acrescenta prova de fallback durável, recuperação sem redrive inseguro, CLI reviewer e shutdown/liquidação. | `COVERED_BY_TARGET_TESTS` para os quatro casos observados. O teste adicional do alvo não substitui chamadas a contas CLI ou provedores reais. |

Esses dois caminhos continuam `DIVERGED` no inventário de hashes. A classificação acima é semântica e restrita às mudanças listadas; não altera a matriz. Nenhum estado `NOT_VERIFIED` foi promovido.

## Evidência executada

- `git diff -- src/mission-manager.js` no worktree ativo — mostra a passagem do executor ACP e a persistência/retorno do estado de falha do DAG; exit 0.
- Comparação dos nomes de `test(...)` entre origem ativa e alvo — os quatro casos ACP/cancelamento da origem estão presentes no teste integrado; alvo tem 15 casos.
- `node --test integrations/agents-runtime/test/mission-manager-acp-executor.test.js` no destino — 15 pass, 0 fail, 0 skipped; exit 0; sem chamadas a provedores.
- `gh run view 51356092061 --repo LMPrado-DZ23/parallax --json status,conclusion,jobs` — `completed/success`; quatro jobs verdes para `c942f9f506edd44e0621094a4e5d5ecdd5b9e538`, incluindo Windows Job Object.
- Não foram executados CLIs autenticados nem OAuth/inferência real. A evidência é de código e testes locais/CI.

## Próximo estado de reconciliação

Do inventário de 16 divergências, duas receberam esta reconciliação funcional localizada. As outras 14 continuam pendentes. A matriz externa V4.1 segue com 132 IDs únicos e 132 estados `NOT_VERIFIED`; o denominador atômico de progresso funcional não está aprovado, portanto esta evidência não produz percentual funcional.
