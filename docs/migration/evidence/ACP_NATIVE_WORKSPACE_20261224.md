# Verificação local do workspace nativo ACP

O addon Windows x64 existente foi carregado nos testes de leitura e staging ACP. Os testes agora usam a mesma resolução de caminho do runtime e ainda ignoram a integração quando o backend não está habilitado ou o arquivo não existe.

EVIDENCE: `npm run check:agents-runtime-native` | exit 0 | smoke de workspace, corrida, árvore de processos, instalação e Electron 44.5.1 PASS.

EVIDENCE: `DZ23_WORKSPACE_BACKEND=native` (variável do processo PowerShell), sem override de addon, `node --test integrations/agents-runtime/test/acp-staged-filesystem.test.js integrations/agents-runtime/test/acp-readonly-filesystem.test.js` | 16/16 PASS, 0 SKIP | exit 0. A execução anterior sem override ignorou dois testes por condição de teste que não reconhecia descoberta automática; a condição foi corrigida.

LIMITAÇÃO: evidência local Windows x64. Não comprova a execução completa com uma CLI externa ou outros sistemas operacionais.
