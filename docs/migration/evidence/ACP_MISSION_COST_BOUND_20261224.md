# Limite declarado de custo ACP por missão

O seletor soma a exposição declarada de todos os executores e revisores do plano. Uma tarefa com schema estruturado pode consumir um segundo envio para correção. A estimativa de fallback inclui até dois envios por tarefa estruturada de execução. Rotas sem saldo suficiente são recusadas ou deixam de oferecer o fallback opcional.

EVIDENCE: `npx vitest run src/main/dz23-acp-adaptive-route.test.ts` | 17/17 PASS | exit 0 | inclui planos com múltiplas tarefas e correções estruturadas.

EVIDENCE: `npm run typecheck` | PASS | exit 0. `git diff --check` | PASS | exit 0 | avisos CRLF/LF.

LIMITAÇÃO: o valor é uma projeção com preços declarados por despacho. A cobrança efetiva do provedor e limites financeiros fora do processo continuam sem verificação real. Nenhum provedor pago foi chamado.
