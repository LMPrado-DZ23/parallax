# Parallax — continuidade entre agentes

## Destino e estado
Repositório: https://github.com/LMPrado-DZ23/parallax
Branch de trabalho: codex/v41-parallax-integration

O produto alvo é um único Parallax com as funções do Parallax, do runtime de agentes e do AI Bridge integradas à interface Parallax. Preservar funções e contratos dos três projetos. Inferência por API/OAuth e execução de agentes CLI são contratos distintos.

## Fontes de verdade
Leia docs/migration/specs/v4.1/README.md e os arquivos GOAL, PLANO, MATRIZ, PARECERES, CHANGELOG, VALIDACAO_DOCUMENTAL e adendo de roteamento da mesma pasta. Consulte docs/migration/CONTINUIDADE_OUTRO_AGENTE.md, HANDOFF.md, inventário e evidências em docs/migration/evidence/. Os arquivos canônicos possuem SHA256SUMS.txt.

## Retomada
1. Verifique git status, branch, SHA, diff e instruções AGENTS.md aplicáveis. Preserve alterações existentes.
2. Compare a matriz canônica com evidências executáveis. Há 132 famílias e o denominador atômico ainda não foi aprovado. Progresso global e previsão permanecem NOT_VERIFIED.
3. Execute os testes afetados antes de ampliar a regressão. Não declare release pronta a partir de testes focados.
4. Revisões independentes DeepSeek e Qwen do Plano e GOAL permanecem pendentes. Não simule aprovações nem faça chamadas pagas sem autorização.
5. Verifique as alterações locais e as evidências antes de qualquer migração. Não faça merge, deploy ou release sem autorização específica.

## Riscos abertos
A guarda SQLite do protocolo de locks foi testada entre participantes novos. A coexistência com escritores legados ainda exige validação e corte controlado. O suporte a versões mínimas de Node sem node:sqlite ainda exige resolução. A validação de metadados de snapshots e os testes de exclusão de memória precisam de regressão após as últimas alterações.

## Operação
O checkpoint registra trabalho em andamento. Consulte o resultado mais recente de cada teste nos registros de continuidade. Não inclua credenciais, caches, builds ou dados privados em commits. O proprietário autorizou enviar o material de continuidade à branch de trabalho. Esta autorização não inclui gastos, publicação de releases ou deploy.
