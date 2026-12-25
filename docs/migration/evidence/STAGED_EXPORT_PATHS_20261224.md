# Integridade dos caminhos na exportação de propostas

O pacote de revisão recusa caminhos absolutos, streams alternativos, nomes reservados do Windows e segmentos ambíguos. Propostas de tarefas diferentes para o mesmo caminho normalizado são recusadas para exigir resolução do conflito antes da exportação. Nenhuma escrita no workspace é feita pelo exportador.

EVIDENCE: `npx vitest run src/main/dz23-proposal-export.test.ts` | 11/11 PASS | exit 0 | inclui duplicação sem distinção de caixa e caminhos inválidos. A normalização usa NFC e minúsculas para portabilidade conservadora.

O manifesto MCP agora usa a mesma validação portátil do exportador e detecta colisões entre tarefas, inclusive após normalização Unicode. EVIDENCE: `npx vitest run src/main/dz23-mcp-staged-proposals.test.ts src/main/dz23-proposal-export.test.ts` | 20/20 PASS | exit 0.
