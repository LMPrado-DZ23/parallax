# Continuidade do Parallax V4.1

Destino: LMPrado-DZ23/parallax
Branch de trabalho: codex/v41-parallax-integration
Base anterior ao checkpoint: 8cc94e6f148bff9c317721c68c1e2db1af08c0b5

## Referência canônica
Consulte docs/migration/specs/v4.1/README.md, GOAL, PLANO, MATRIZ, PARECERES, CHANGELOG, validação documental e adendo de roteamento na mesma pasta. Preserve os IDs e critérios. Evidências em docs/migration/evidence/. Inventário em docs/migration/V41_FEATURE_INVENTORY_DRAFT.md.

## Objetivo
Parallax é um único produto com interface e identidade próprias, integrando as funções dos três projetos de origem. Preservar paridade funcional, contratos, autorização, testes e rollback. Inferência por API/OAuth e execução de agentes CLI têm contratos distintos.

## Estado e retomada
Este checkpoint contém implementação parcial de roteamento ACP, missões, consentimento, MCP e provider bridge. Não declarar release pronta. Consultar a matriz e os arquivos de evidência para status por requisito. Revisões externas e integrações reais só contam quando comprovadas. Não executar chamadas pagas sem autorização aplicável.
Ao retomar, verificar git status, branch e SHA, ler instruções locais, specs e evidências. Instalar dependências apenas conforme manifests e instruções do projeto. Consultar package.json e configuração Python para comandos atuais. Executar testes afetados e depois a suíte completa e build. Revalidar paridade requisito por requisito e registrar evidências novas com SHA. Manter executor e auditor independentes. Não fazer merge, release ou deploy sem autorização específica.

## Limitações
Resultados locais anteriores incluem suíte Python com 479 aprovados e 2 ignorados. Testes direcionados de MCP e consentimento passaram em verificações posteriores. A suíte completa TypeScript deve ser repetida para este checkpoint. CI remoto deve ser consultado após o push. Arquivos temporários e caches locais foram excluídos do checkpoint.
