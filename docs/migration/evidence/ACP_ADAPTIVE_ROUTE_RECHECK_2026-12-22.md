# Revalidação local do roteamento adaptativo ACP — 2026-12-22

## Estado observado

- Repositório de destino: Parallax, branch `codex/v41-parallax-integration`.
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`; a árvore de trabalho permanece dirty.
- A matriz canônica V4.1 tem 132 registros; `Estado V4=NOT_VERIFIED` em 132/132. Esta evidência não altera a matriz nem fecha G00.
- Nenhuma chamada de provedor, inferência, login, missão ACP real, publicação ou push foi feita neste bloco.

## Verificações executadas

- `node --preserve-symlinks node_modules/vitest/vitest.mjs run src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-acp-profile-routing.test.ts src/main/dz23-acp-mission-request.test.ts src/main/dz23-acp-mission-bindings.test.ts src/main/dz23-runtime.test.ts` — **PASS**, 5 arquivos/55 testes, exit code 0.
- `node --test test/acp-runtime-composition.test.js test/mission-acp-dispatch.test.js test/mission-manager-acp-executor.test.js` em `integrations/agents-runtime` — **PASS**, 25 testes, 0 falhas, 0 ignorados, exit code 0.
- `rtk git diff --check` — **PASS**, exit code 0 na revalidação do checkout.

## O que os testes cobrem

- Seleção de perfil ACP elegível por complexidade classificada, capacidade declarada, disponibilidade, identidade declarada e custo declarado com evidência ainda válida.
- Exclusões fail-closed para custo ausente/expirado, identidade inadequada, perfil indisponível e falta de revisor distinto declarado.
- Seleção de um fallback de maior capacidade quando o teto declarado da missão comporta executor, fallback e revisor; omissão do fallback quando não comporta.
- Binding persistente do perfil de escalada e fingerprint da decisão de roteamento.
- Composição MCP vinculada ao mapeamento de perfis do processo principal; execução apenas da tentativa autorizada de fallback com evidência compatível.
- Resultado ACP incerto ou cancelado não aciona delegação de inferência como fallback; o auditor recebe evidência staged sem a resposta do executor.

## Limites e pendências

- Os testes são locais e usam fixtures; não provam identidade do modelo que a CLI ACP realmente carregou, preço faturado, autenticidade do publicador da imagem, execução de uma missão ACP real ou experiência visual instalada.
- A distinção executor/auditor é sustentada pelo binding de perfis e pelos testes do runtime, mas a independência real de provedor/modelo permanece **NOT_VERIFIED** quando se baseia apenas em declarações do perfil.
- Revisão independente separada não concluída: o subagente consultado reportou não conseguir acessar o caminho do worktree nesta sessão e não leu os arquivos nem executou testes. Isso não é aprovação.
- Nenhum ID é promovido na matriz; progresso formal permanece **0/132 (0%)**.

## Próxima ação

Continuar G00: reconciliar função e contrato de cada origem com símbolo, autorização, teste executado e artefato do destino; em seguida, vincular as provas aos IDs atômicos da matriz. Para ACP, obter uma revisão independente com acesso ao checkout e validar instalação/launcher real antes de reivindicar execução ou independência verificadas.
