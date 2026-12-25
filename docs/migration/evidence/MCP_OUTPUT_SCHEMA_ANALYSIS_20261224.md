# Análise de contratos de saída no MCP

O `mission_start_analyze` agora verifica `output_schema` usando o mesmo validador do início nativo da missão. Uma definição inválida produz `invalid_output_schema:<id>` e `contract_valid: false`. A análise permanece somente leitura e nunca inicia uma missão.

EVIDENCE: `npm test -- --maxWorkers=1 src/mcp/mission-start-analysis.test.ts src/main/dz23-original-mission-start.test.ts src/main/dz23-mission-output-schema.test.ts` | PASS | exit 0 | 54/54.

EVIDENCE: `npm run typecheck` e `npm run lint` | PASS | exit 0.

O teste verifica uma definição inválida e uma válida no analisador. A validação cobre o subconjunto de JSON Schema aceito pelo runtime local. A execução real de um provedor não foi testada neste bloco. Nenhum requisito canônico foi promovido.
