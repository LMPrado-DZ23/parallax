# Contratos MCP e síntese local

O bridge HTTP agora preserva `unconfirmed` quando a gravação de um perfil de destino pode ter ocorrido sem confirmação. Isso permite ao cliente reconciliar o estado antes de repetir a ação. O teste cobre também o caminho MCP em memória → HTTP autenticado, sem expor porta ou credenciais.

A revisão independente do renderer identificou associação indevida de síntese à missão selecionada. A síntese usa agora identidade própria, e a entrada fica desabilitada durante processamento e armazenamento. Editar os pareceres invalida a síntese anterior. A confirmação nativa de armazenamento existente permanece em vigor.

`node ./node_modules/vitest/vitest.mjs run src/main/dz23-mcp-runtime-bridge.test.ts src/main/dz23-mcp-desktop-target.test.ts --reporter=dot` passou 31 testes. O conjunto `src/mcp/runtime-bridge.integration.test.ts`, `src/renderer/src/lib/save-provider-result.test.ts` e `src/renderer/src/components/AgentRuntimePanel.test.ts` passou 19 testes. `npm run typecheck` passou. Exit 0 em todos.

Os testes de síntese usam callbacks simulados. Persistência após reiniciar o Electron e alterações reais nos perfis de terceiros continuam sem comprovação neste bloco. Sem chamadas pagas ou push. A suíte completa anterior a estas últimas alterações passou 867 testes e ignorou 2; a regressão completa deve ser repetida no conteúdo final.

`npm run build` passou, incluindo typecheck e bundles Electron e renderer. O lint inicialmente apontou uma expressão regular de controle em `staged-proposal-path.ts`. A validação equivalente passou a examinar os pontos de código explicitamente. `npm run lint` passou sem avisos e os testes focados de exportação e propostas passaram 20/20. O bundle do renderer permanece com cerca de 1,39 MB antes de gzip.
