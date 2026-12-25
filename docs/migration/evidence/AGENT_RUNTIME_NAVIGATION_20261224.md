# Navegação de agentes

O painel Ferramentas e auditoria distingue a revisão CLI por texto da execução ACP com propostas de arquivos. A orientação aponta para Projetos e missões, onde os perfis são configurados. A interface mantém os limites de escrita e autorização explícitos.

EVIDENCE: `npx vitest run src/renderer/src/components/AgentRuntimePanel.test.ts src/renderer/src/components/AgentWorkspace.test.ts` | 14/14 PASS | exit 0 | renderização estática. O primeiro reteste falhou por uma expectativa de texto existente, preservada na correção.

LIMITAÇÃO: navegação visual em navegador e execução real de CLI não foram verificadas neste bloco.

Atualização posterior — o smoke em Chromium identificou a barra lateral interceptando cliques em 390 px. A navegação para agentes e inferência fecha a barra em telas estreitas e a área de agentes oferece controle para reabri-la. `node scripts/smoke-agent-navigation.mjs` | PASS | exit 0 | desktop e 390×844, navegação e aria-current. Usado Playwright local existente. Execução real de CLI continua NOT_VERIFIED neste bloco.
