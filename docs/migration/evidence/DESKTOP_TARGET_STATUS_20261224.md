# Estado dos destinos desktop

O serviço agora transmite `restart_required` quando fornecido pelo adaptador. O painel apresenta o modo informado e a necessidade de reinício. O campo permanece opcional para destinos que não o fornecem.

EVIDENCE: `python -m pytest tests/test_parallax_service.py -q -p no:cacheprovider --basetemp <diretório temporário único>` | 51 passed | exit 0. A primeira execução terminou com PermissionError na limpeza do diretório temporário compartilhado; a repetição isolada passou.

EVIDENCE: `npm run typecheck` | PASS | exit 0.

STATIC: revisão independente apontou possível ausência de consumidor de `results_save`. Inspeção confirmou consumidor em `src/renderer/src/App.tsx` no fluxo de runtime de agentes e confirmação nativa em `src/main/index.ts`. A ausência no painel de configurações não prova ausência no produto.

EVIDENCE: `npm exec vitest run -- src/main/provider-bridge-host.integration.test.ts -t 'persists opt-in' --reporter=verbose` | PASS 1 teste | exit 0. Serviço Python real com diretório isolado comprovou recusa quando desativado, ativação, gravação, reinício, leitura e exclusão. A primeira execução excedeu 20 s; o teste mediu 24 s e foi ajustado para limite de 90 s. O diálogo nativo e a interação visual permanecem NOT_VERIFIED neste bloco.

EVIDENCE: `npm run lint; npm run typecheck; git diff --check` | PASS | exit 0, avisos de conversão de finais de linha.

Branch `codex/v41-parallax-integration`, HEAD `6c655cd97482f9b528b810910eab778e948a3cd3`, alterações locais. Não houve publicação ou chamada paga.
