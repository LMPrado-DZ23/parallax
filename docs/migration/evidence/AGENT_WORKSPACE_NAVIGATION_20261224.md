# Navegação integrada de agentes

Projetos e missões e ferramentas de auditoria agora ficam na área Agentes do Parallax. A seção de ferramentas só é montada na primeira visita. A troca entre as duas seções mantém os componentes montados e seus rascunhos locais enquanto a área Agentes estiver aberta.

EVIDENCE: `npm run typecheck` e `npm run lint` | PASS | exit 0 | checkout local.

EVIDENCE: `npm test -- --maxWorkers=1 src/renderer/src/components/AgentWorkspace.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts` | PASS | exit 0 | 13/13.

Limites: o teste novo verifica a renderização inicial. A navegação interativa e a acessibilidade visual ainda exigem teste no navegador. Sair da área Agentes desmonta os componentes. Nenhuma linha da matriz foi homologada por esta mudança isolada.
