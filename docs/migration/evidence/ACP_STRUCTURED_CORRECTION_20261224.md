# Correção local de saída estruturada ACP

O executor recebe o schema validado do DAG. Em caso de resposta inválida sem mudanças staged, solicita uma correção na mesma sessão isolada, bloqueando escritas durante a correção. O prazo original continua em vigor. Uma segunda resposta inválida encerra a operação. Alterações staged impedem a correção automática.

EVIDENCE: `node --test test/acp-mission-executor.test.js test/acp-runtime-composition.test.js` em integrations/agents-runtime | 38/38 PASS | exit 0. Testes usam agente local controlado.

LIMITAÇÃO: a escalada automática após duas saídas inválidas ainda não foi implementada. O estado do ledger atual só autoriza fallback após falha pré-efeito; a extensão precisa de evidência durável de ausência de efeitos, consentimento, custo cumulativo e testes de recuperação. ROUTE-01 permanece NOT_VERIFIED.

Atualização do bloco de orçamento ACP. O DAG persiste uma reserva por envio de prompt, incluindo a correção. A correção bloqueia leitura e escrita pelo broker e revalida cancelamento e prazo após a reserva. A reserva não comprova custo cobrado pelo provedor.

EVIDENCE: `node --test integrations/agents-runtime/test/acp-mission-executor.test.js integrations/agents-runtime/test/acp-runtime-composition.test.js integrations/agents-runtime/test/provider-attempt-ledger.test.js` | 73/73 PASS | exit 0 | agentes controlados e testes de ledger locais. `git diff --check` | exit 0 | avisos de conversão CRLF/LF. Integração com provedor real e escalada após saída inválida continuam NOT_VERIFIED.

O prazo do executor DAG agora é compartilhado com o fallback. O tempo consumido no preflight e no registro de rota reduz o prazo restante. EVIDENCE: testes ACP e composição | 46/46 PASS | exit 0 | inclui fallback após expiração sem lançamento. O primeiro teste deste ajuste falhou por incompatibilidade entre orçamento e prazo restante, corrigida antes do reteste.
