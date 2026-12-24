# Busca de modelos do gateway

A interface integrada permite buscar modelos descobertos por nome e ID e combinar a busca com o filtro de gratuitos. Selecionar resultados visíveis preserva as seleções anteriores, inclusive as ocultas pelo filtro.

EVIDENCE: `npm test -- src/renderer/src/components/settings/bridge-model-filter.test.ts src/renderer/src/components/settings/ProviderBridgePanel.test.ts` | PASS | 0 | 5 testes locais.

EVIDENCE: `npm run typecheck`, `npm run lint`, `git diff --check` | PASS | 0 | Verificação local.

NOT_VERIFIED: interação visual no Electron e descoberta em provedores reais. A matriz permanece sem promoção de requisito por este teste isolado. Nenhuma chamada externa ou publicação.
