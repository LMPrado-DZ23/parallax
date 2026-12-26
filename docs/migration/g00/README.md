# G00 — reconciliação documental limitada aos canais de §05

## Escopo e identidade

A fonte é a linha 18 de `docs/migration/sources/v3/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`. O rascunho de decomposição §05 fornece as seis etiquetas de origem. O JSON registra os hashes dos três insumos, os critérios positivos e negativos propostos, a aplicabilidade, a prova exigida e as lacunas. Os IDs `G00-PROP-S05-01` a `06` são identificadores provisórios desta proposta. Cada etiqueta `DRAFT-S05-01` a `06` é um alias documental individual, na mesma ordem. Nenhum alias afirma equivalência entre obrigações de fontes diferentes.

| Proposta | Resultado | Pais relacionados | Limite da relação |
|---|---|---|---|
| 01 | Operações MCP | G01, G09 | Contrato e cliente MCP ainda exigem prova por operação |
| 02 | CLI DZ23 | G01, G09, INT-04 | Catálogo e compatibilidade não provam execução CLI |
| 03 | Plugin por host | G09, PX-05 | Instalação e suporte do host precisam de prova própria |
| 04 | Skill por host | G09 | Descoberta e invocação permanecem abertas |
| 05 | Agente nativo | G09 | Identidade e invocação permanecem abertas |
| 06 | Comandos por host | G09 | Sintaxe e disponibilidade dependem do host |

Os candidatos V3.2 referidos no rascunho são referências relacionadas. Os pais V4.1 são vínculos de busca `RELATED_NOT_EQUIVALENT`. Os resultados permanecem `NOT_VERIFIED` e a revisão `PENDING_REVIEW`. A matriz V4.1 e o ledger anterior permanecem inalterados. A separação proposta entre canais requer revisão de atomicidade e aplicabilidade antes de atribuir IDs canônicos.

## Contagem e pendências

A matriz local tem 132 linhas. Esta fatia contém 6 propostas e 6 aliases documentais, com 0 vínculos aprovados e 0 provas funcionais verificadas. O ledger unificado anterior registra 151 candidatos, que não constituem denominador. As demais 46 etiquetas do rascunho §05 e as demais seções e fontes não foram adjudicadas nesta rodada. Não há denominador canônico nem percentual de progresso calculável a partir desta fatia.

## Reprodução

Na raiz do checkout, execute `python -B scripts/g00_subset_reconcile.py --output <arquivo-temporario>` e compare o JSON com `S05_CHANNELS_PROPOSED.json`. Execute `python -B -m unittest discover -s scripts -p "test_*reconcil*.py"`. Os testes verificam referências, estabilidade e rejeição de alias ausente. Não exercitam os canais MCP, CLI ou hosts. Revisão independente e provas por host continuam pendentes.
