# Seleção ACP de fallback viável

O roteador agora procura na lista elegível de fallback uma combinação que preserve um auditor distinto e caiba no teto total. Antes, a escolha do fallback mais barato podia ocupar o único auditor disponível e eliminar uma alternativa viável.

EVIDENCE: `npm exec vitest run -- src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-acp-profile-routing.test.ts src/main/acp-routing-binding.test.ts` | 32/32 PASS | exit 0. Inclui ordem inversa dos candidatos.

EVIDENCE: `npm run typecheck; npm run lint` | PASS | exit 0.

Auditoria independente identificou lacuna de correção de saída estruturada inválida em ACP. A escalada atual cobre falhas pré-efeito. O cenário de correção local seguida de escalada permanece NOT_VERIFIED e bloqueia a homologação integral de ROUTE-01. Nenhuma chamada externa ou publicação.
