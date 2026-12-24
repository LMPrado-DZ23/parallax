# Avaliação local de consenso

O conjunto `integrations/agents-runtime/evaluation/consensus-v1.json` contém dois casos de desenvolvimento e três casos reservados por convenção. O relatório reproduzível inclui a versão e SHA-256 do conjunto. Os casos são sintéticos e foram escritos durante esta implementação. Não houve revisão humana independente nem holdout cego. U14, G07 e PLAN10-15 permanecem NOT_VERIFIED.

O caso de negação revelou que a sobreposição lexical podia indicar acordo alto apesar de contradição detectada. A síntese agora limita esse nível a médio quando detecta contradições.

EVIDENCE: `node integrations/agents-runtime/scripts/evaluate-consensus.mjs` | PASS | 0 | relatório JSON local com resultados por caso.

EVIDENCE: `node --test integrations/agents-runtime/test/consensus-evaluation.test.js integrations/agents-runtime/test/hardening-audit.test.js integrations/agents-runtime/test/hardening-runtime.test.js integrations/agents-runtime/test/routing.test.js` | PASS | 0 | 43 testes.
