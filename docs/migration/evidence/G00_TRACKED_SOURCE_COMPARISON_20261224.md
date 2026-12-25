# Comparação local de fontes G00

O script `scripts/compare-migration-source.py` compara os caminhos rastreados do checkout de origem com os caminhos correspondentes no destino. Inclui hashes SHA-256 por arquivo na saída JSON e identifica diferenças de finais de linha separadamente. Arquivos não rastreados e alterações locais de conteúdo são relevantes para a reconciliação funcional e precisam de inventário próprio.

EVIDENCE: comparação local dos checkouts `source-ai-bridge-current` (HEAD `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`, limpo) e `source-dz23-current` (HEAD `57233db61b4317b9678e217c326d8f7db9fbdb5f`, limpo) com `integrations/provider-bridge` e `integrations/agents-runtime` | PASS | 0 | 84 caminhos AI Bridge, 58 idênticos e 26 diferentes. 150 caminhos DZ23, 60 idênticos e 90 diferentes. Nenhum caminho ausente nesta comparação.

EVIDENCE: `python -m unittest discover -s scripts -p test_compare_migration_source.py` | PASS | 0 | teste de hashes e finais de linha. `git diff --check` | PASS | 0.

O destino está no HEAD base `8cc94e6f148bff9c317721c68c1e2db1af08c0b5` com alterações locais. Diferença de bytes exige análise de contrato e comportamento. Identidade de bytes tampouco comprova integração funcional. O checkout ativo do proprietário deve ser reconciliado separadamente. G00 permanece NOT_VERIFIED.

## Rechecagem do checkout ativo

O comparador agora aceita `--include-untracked`, incluindo arquivos não rastreados e não ignorados. A execução contra o worktree ativo DZ23, HEAD `2a2c8085b7e41a52154f54d48647158780845191`, comparou 377 caminhos com o runtime integrado. Foram 279 idênticos e 98 diferentes, sem ausências ou não rastreados observados. O conteúdo do worktree foi usado, incluindo alterações preparadas e não preparadas. O relatório JSON local está em `dist/dz23-active-parity-recheck.json`. Dois testes do comparador passaram com exit 0. O resultado não comprova paridade funcional dos 98 caminhos diferentes.
