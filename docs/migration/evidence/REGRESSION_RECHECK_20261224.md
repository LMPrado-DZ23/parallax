# Rechecagem local da regressão

Base Git `6c655cd97482f9b528b810910eab778e948a3cd3`, branch `codex/v41-parallax-integration`, com alterações locais descritas abaixo.

- `npm test -- --run` terminou com exit 1, 822 aprovados, 3 ignorados e 6 falhas. Houve timeouts em CLI, contexto, MCP e no hook de empacotamento.
- `npm test -- --maxWorkers=1 src/main/cli-agents.test.ts src/main/context-handoff.test.ts` terminou com exit 0, 105 aprovados e 1 ignorado.
- `npm test -- --maxWorkers=1 src/main/dz23-mcp.test.ts src/mcp/packaging.test.ts` terminou com exit 0, 24 aprovados.
- O resultado isolado indica sensibilidade à carga como hipótese. A causa de todos os timeouts sob concorrência ainda não foi demonstrada.
- A validação de IDs de modelo foi reescrita sem expressão regular de caracteres de controle para remover o aviso de lint, com teste de regressão. O teste focado terminou com exit 0, 8 aprovados.
- Typecheck e lint passaram antes da última alteração, com um aviso de lint. A rechecagem posterior deve ser registrada separadamente.

## Rechecagem e roteamento

- `npm run build` terminou com exit 0 antes da correção posterior do hash de rota.
- A rechecagem de lint e typecheck após a correção de caracteres terminou com exit 0, sem aviso de lint.
- O hash de decisão ACP passou a ordenar os candidatos antes da serialização. Antes, a ordem de descoberta poderia invalidar uma decisão equivalente na recuperação. O hash continua incluindo as declarações e a rota.
- `npm test -- --maxWorkers=1 src/main/acp-routing-binding.test.ts src/main/dz23-acp-adaptive-route.test.ts` terminou com exit 0, 17 aprovados. Lint, typecheck e `git diff --check` terminaram com exit 0 após a correção do hash.
- A suíte completa e o build devem ser repetidos após o último conjunto de alterações. Nenhum resultado local substitui os gates de integração e homologação.

Não houve chamada a provedor externo. Nenhum requisito da matriz foi promovido por estes resultados. REV-01 e a homologação integral permanecem pendentes.
