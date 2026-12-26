# Rechecagem de inventário MCP

Base de código `8c6e87d`. Comando `node scripts/verify-mcp-tool-parity.mjs --source ../dz23-source-v41`, exit 0. A saída local é um inventário, sem homologação de comportamento.

- Runtime integrado: 28 nomes de origem, 48 de destino. 18 schemas iguais, 10 diferenças para revisão e 20 nomes adicionais.
- MCP público: 28 nomes de origem, 68 de destino. 27 diferenças para revisão, 41 adicionais e `mission_start` sem nome idêntico.
- `mission_start_original` oferece uma rota explícita com política adicional e consentimento. A diferença de contrato impede tratá-la como alias equivalente sem verificar consumidores e efeitos.
- Próxima verificação é comparar entradas, políticas, estados, cancelamento e efeitos por operação. Igualdade de schema não comprova equivalência funcional.

Suíte desktop em `f426b86`: 1.037 aprovados, 2 ignorados, exit 0. Alterações posteriores possuem testes focados. O gate integral do runtime continua sem aprovação na revisão atual.
