# G00 — reconciliação funcional do delta ativo de missão DZ23

Data: 2026-12-23. Escopo: comparar seis divergências por bytes do worktree ativo do proprietário com a integração Parallax. Esta nota é evidência local de reconciliação funcional, não aprovação de requisito V4.1.

## Proveniência

- Worktree de origem DZ23: `C:\Users\lmpra\.codex\worktrees\goal-dz23\dz23-subagents-universal-mcp`, branch `codex/goal-v3.1-g03`, base `2a2c8085b7e41a52154f54d48647158780845191`.
- Destino: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`, branch `codex/v41-parallax-integration`, base da comparação `6b68343856007b3b08ad3a166423cbedeb216657`.
- SHA-256 do `src/mission-manager.js` ativo: `23DC63BF514425BEB3E961DCB5B866522A00ED2DB4DD05E6167A27F7E8F95531`.
- SHA-256 do `integrations/agents-runtime/src/mission-manager.js`: `B20FD54FB5E4B04CBE1B76E373860C5AA2D2D5658293DBCA0ED4702E26A00E54`.
- SHA-256 do `test/mission-manager-acp-executor.test.js` ativo: `476C4CCAE5C258B37299FC134E60CA97ED9605336A3CFB5C5A3A4139BC4CEFCA`.
- SHA-256 do teste integrado: `70B2C2986DAAE366FE259E1B14A9E4C29B727273B29A14B60EE728875097E387`.
- SHA-256 de `src/cli-providers.js` ativo/integrado: `25E9B8ACC39500CFCABA1FD9159B6F23B32C8D7577406A2CFAF5F3119817881F` / `2EB5C8E90936E83B50E0EBDD02B98EEFB22981E4142F5B687E408F011194B239`.
- SHA-256 de `test/cli-process.test.js` ativo/integrado: `46AF90EA818B35D6FFD0D9573705D5E01BD3E43DA17E76D9E71B086593E66D46` / `BD8A8DB4039A2D8F483E599EEE27136F66A3A6288C5B521400B16A76E39C31EF`.
- SHA-256 de `src/mission-dag.js` ativo/integrado: `09C5DB9B7FF5D548B2B832041DA297C8BA795777C53B4B450671F99FD313072F` / `A7C18853BF0C0D0D54331DE1B3C871724DCD2CA48C337942F2225B6DE92713B8`.
- SHA-256 de `test/mission-acp-dispatch.test.js` ativo/integrado: `DBFB2C8859D3BA6C171FB4115C6DC7034BAD292DF9D684DE91ECDAE4A3F32281` / `4C4D1F04C4B684485CB9A61952EBB717BECE79A1711C909DEC5E32D93589C984`.

## Reconciliação

| Caminho divergente | Mudança observada no worktree ativo | Correspondência no Parallax | Estado e limite |
|---|---|---|---|
| `src/mission-manager.js` | Passa o `acpExecutor` ao DAG, preserva `failed_nodes` e o estado do DAG após resultado incerto. | `integrations/agents-runtime/src/mission-manager.js` passa executor ACP e CLI, persiste/resume estado do DAG e conserva nós incertos; `mission-cancellation.js` e os checkpoints do DAG dão suporte ao ciclo. | `FUNCTIONALLY_COVERED_LOCALLY` para essas mudanças observadas. O arquivo integrado tem desenho mais amplo; a comparação não afirma equivalência de todo o runtime. |
| `test/mission-manager-acp-executor.test.js` | Tem quatro casos: despacho ACP, fail-closed sem executor, preservação de dispatch normal e cancelamento aguardando limpeza ACP. | Os quatro nomes/casos também existem no teste integrado, que contém 15 casos no total e acrescenta prova de fallback durável, recuperação sem redrive inseguro, CLI reviewer e shutdown/liquidação. | `COVERED_BY_TARGET_TESTS` para os quatro casos observados. O teste adicional do alvo não substitui chamadas a contas CLI ou provedores reais. |
| `src/cli-providers.js` | Limita stdout por bytes, cancela via finalizador de árvore de processos e preserva a pasta temporária quando a limpeza não pode ser confirmada. | `integrations/agents-runtime/src/cli-providers.js` e `process-tree.js` aplicam limite de saída, resultado explícito de limpeza, espera pelo encerramento e erro sem alegar limpeza quando a árvore continua incerta. | `FUNCTIONALLY_COVERED_LOCALLY` para esses comportamentos observados; não comprova que cada CLI de fornecedor aceita a mesma semântica de cancelamento. |
| `test/cli-process.test.js` | Tem três casos de limite de stdout, cancelamento com limpeza confirmada e limpeza não confirmada. | Os três casos aparecem no teste integrado; o alvo ainda contém a verificação Windows de falha fechada sem addon de contenção. | `COVERED_BY_TARGET_TESTS` para os três casos encontrados na origem. São processos Node locais em fixtures, não execuções autenticadas de CLIs de IA. |
| `src/mission-dag.js` | Roteia um nó `executor: 'acp'` somente ao executor ACP injetado, falha fechado quando ausente/erro, e registra resultado incerto sem chamar delegate como fallback. | O runtime integrado mantém esses mesmos ramos ACP e também suporta executor CLI separado; dispatch normal continua em `router.delegate`. | `FUNCTIONALLY_COVERED_LOCALLY` para os contratos ACP observados. O suporte CLI adicional é independente e não amplia o que foi comprovado sobre fornecedor real. |
| `test/mission-acp-dispatch.test.js` | Tem quatro casos: executor ACP explícito, erro sem fallback, resultado incerto sem retry em delegate, e nó default usando delegate. | Os quatro casos estão presentes no teste integrado, que tem 19 casos e acrescenta dispatch/revisão CLI, consentimento de evidência, proposta staged e auditoria de inferência. | `COVERED_BY_TARGET_TESTS` para os quatro casos observados; restante da suite cobre funcionalidades adicionais do alvo. |

Esses seis caminhos continuam `DIVERGED` no inventário de hashes. A classificação acima é semântica e restrita às mudanças listadas; não altera a matriz. Nenhum estado `NOT_VERIFIED` foi promovido.

## Evidência executada

- `git diff -- src/mission-manager.js` no worktree ativo — mostra a passagem do executor ACP e a persistência/retorno do estado de falha do DAG; exit 0.
- Comparação dos nomes de `test(...)` entre origem ativa e alvo — os quatro casos ACP/cancelamento e os quatro casos ACP dispatch/default da origem estão presentes nos testes integrados; os alvos têm 15 e 19 casos, respectivamente.
- `node --test integrations/agents-runtime/test/mission-manager-acp-executor.test.js` no destino — 15 pass, 0 fail, 0 skipped; exit 0; sem chamadas a provedores.
- `node --test integrations/agents-runtime/test/cli-process.test.js` no destino — 4 pass, 0 fail, 0 skipped; exit 0. Os processos utilizados são fixtures locais via Node.
- `node --test integrations/agents-runtime/test/mission-acp-dispatch.test.js` no destino — 19 pass, 0 fail, 0 skipped; exit 0; sem chamadas a provedores.
- `gh run view 51356092061 --repo LMPrado-DZ23/parallax --json status,conclusion,jobs` — `completed/success`; quatro jobs verdes para `c942f9f506edd44e0621094a4e5d5ecdd5b9e538`, incluindo Windows Job Object.
- `gh run view 51358251639 --repo LMPrado-DZ23/parallax --json status,conclusion,jobs` — `completed/success`; quatro jobs verdes para `dde70202be7815585335d1d41e35f30098326945`, incluindo Windows Job Object.
- Não foram executados CLIs autenticados nem OAuth/inferência real. A evidência é de código e testes locais/CI.

## Próximo estado de reconciliação

Do inventário de 16 divergências, seis receberam esta reconciliação funcional localizada. As outras 10 continuam pendentes. A matriz externa V4.1 segue com 132 IDs únicos e 132 estados `NOT_VERIFIED`; o denominador atômico de progresso funcional não está aprovado, portanto esta evidência não produz percentual funcional.
