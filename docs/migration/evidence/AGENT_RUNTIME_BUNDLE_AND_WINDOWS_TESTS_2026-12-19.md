# Runtime integrado DZ23 — bundle e verificação Windows — 2026-12-19

## Escopo e proveniência

- Checkout: `work/parallax-unification`, branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Artefatos compilados somente dentro do checkout (`dist/`) e diretórios temporários do sistema. O Parallax instalado não foi usado nem alterado.
- Sem chamada a provedores, credenciais reais, custo, commit, push, CI remoto ou publicação.

## Bundle do runtime

- `npm run check:agents-runtime-bundle` — **PASS**, exit 0.
- Bundle construído a partir de `integrations/agents-runtime`; smoke confirma verificador fail-closed, 39 ferramentas MCP e descoberta de `mission_start`; não despachou missão.
- Isso prova empacotamento e smoke limitado, não equivalência funcional do runtime completo nem execução real de missão.

## Suíte e falhas focadas

- A primeira execução `npm test --prefix integrations/agents-runtime` usou `node --test` sem limitar concorrência. Node criou muitos subprocessos de teste e os testes Docker chegaram a demorar mais de dois minutos; a execução foi interrompida para evitar tratar resultados sob sobrecarga como conclusivos. Ela não é PASS.
- Repetição `node --test --test-concurrency=4` percorreu a suíte e continuou mostrando falhas concentradas em testes que executam CLI no Windows sem o addon nativo. A saída completa não foi preservada com contagem global; não alegar PASS nem citar total.
- Reexecução focada `node --test --test-concurrency=1 --test-reporter=spec test/account-providers-430.test.js test/cli-process.test.js` — **FAIL**, exit 1: 20 casos, 11 passaram, 8 falharam e 1 foi ignorado.
- Os oito casos falhos tentam executar subprocessos para validar isolamento Gemini por API key, respostas de subscription CLI, rejeição de login API key, leitura da saída Codex, validação de modelo e três contratos de limite/cancelamento/limpeza de `spawnCli`. O runtime retorna `windows_process_containment_unavailable`/`no subprocess was started`; os testes então falham antes de verificar esses contratos.
- A recusa de iniciar quando o addon está ausente passou no teste específico. Logo, o comportamento fail-closed foi observado; a execução positiva do CLI no Windows permanece não verificada.

## Addon nativo e ambiente

- `integrations/agents-runtime/native/prebuilds` não contém binários.
- `cargo build --offline --locked --manifest-path integrations/agents-runtime/native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc` — **FAIL** antes de compilar o crate: `link.exe` não encontrado; não há Visual Studio C++ linker localizado.
- `cargo build --offline --locked --manifest-path integrations/agents-runtime/native/workspace-napi/Cargo.toml --target x86_64-pc-windows-gnu` — **FAIL** no build script `napi`: `libnode.dll` não encontrado. MinGW existe, mas não resolve a dependência de link do Node.
- Nenhum toolchain/dependência foi instalado nem baixado. Execução CLI Windows segura requer um addon Job Object compilado e carregável; não substituir por spawn sem contenção.

## Próximo passo e status

1. Obter um ambiente autorizado com MSVC Build Tools e dependências locais completas ou o prebuild Windows x64 correspondente ao Node ABI suportado; buildar e verificar o addon.
2. Reexecutar os dois arquivos focados, depois a suíte inteira com `--test-concurrency=4`, preservando saída completa e exit code.
3. Até lá, a missão CLI local no Windows é `NOT_VERIFIED`; o gate não pode ser promovido.

A matriz canônica continua 131/131 `NOT_VERIFIED`; este bloco não altera o progresso funcional nem comprova a integração integral.

## AI Bridge integrado — suíte completa — 2026-12-19

- Checkout Parallax `work/parallax-unification`, branch `codex/v41-parallax-integration`, SHA `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Comando: `python -m pytest --basetemp=<TEMP isolado desta execução> integrations/provider-bridge/tests -q`.
- Resultado: **PASS**, 278 passed em 29.45s, exit 0. A execução exclusiva evitou colisão no diretório `pytest-current` compartilhado do Windows observada na primeira tentativa.
- Warning não bloqueante: `pytest_asyncio` ainda não define `asyncio_default_fixture_loop_scope`; o pytest informa mudança de default em versão futura.
- Escopo: regressão automatizada do sidecar AI Bridge integrado; testes não representam OAuth/live provider com credenciais e não homologam o fluxo completo de interface/instalador.
- Sem chamadas pagas, provedor externo, credenciais reais ou alteração ao Parallax instalado.
A consolidação desta suíte extensa consta abaixo, separando execução no checkout de qualquer aplicativo instalado.

## Integração Parallax — suíte runtime completa em Windows — 2026-12-19

- Checkout de trabalho: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch/SHA: `codex/v41-parallax-integration` / `8d431417d46bc350cce8addaf9552b6593a90d49` (HEAD no início da execução; alterações locais permanecem sem commit).
- Comando executado a partir do checkout: `node --test --test-concurrency=4 --test-reporter=spec`.
- Addon nativo: build GNU local/offline e carregado do diretório temporário `...\parallax-v41-node-import-probe-2b3d716e39d14073bda20cb2233a1180\load\dz23_workspace_napi.node`; gerado a partir do código-fonte atual, sem instalar/baixar ferramentas ou dependências. `DZ23_WORKSPACE_BACKEND` ficou unset nesta execução completa.
- Log integral: `%TEMP%\parallax-v41-runtime-full-6c61c38b9d13494492f31353b6c9e4a9.log`.
- Resultado do Node test runner: **995 testes, 981 pass, 0 fail, 14 skipped, exit 0**, duração 673585 ms.
- Os skips são reportados pelo runner e não foram promovidos a PASS. A verificação não abre nem homologa o Parallax instalado, o pacote final de distribuição ou todos os fluxos de UI; também não substitui verificação contra os 131 IDs atômicos da matriz V4.1.
- Não houve chamadas pagas, publicação, deploy, push ou modificação no aplicativo instalado.
- Conclusão limitada: regressão da suíte do runtime integrado no checkout local PASS; homologação integral permanece NOT_VERIFIED.

## Validação do aplicativo Parallax no checkout local — 2026-12-19

- `npm run typecheck` — PASS, exit 0; três projetos TypeScript (`tsconfig.json`, `tsconfig.node.json`, `tsconfig.mcp.json`).
- `npm run lint` — PASS, exit 0 (`oxlint src scripts`).
- `npm test` — PASS, 57 arquivos, 477 testes aprovados, 1 ignorado, 0 falhas, exit 0; Vitest 5.0.3, duração 78.08s.
- `npm run build` — PASS, exit 0; typecheck, Vite 8.3.2 (2639 módulos), bundles main/preload/server CLI. Artefatos locais em `dist`; nenhum instalador foi aberto nem substituído.
- `npm run check:agents-runtime-bundle` — PASS, exit 0; rebuild do runtime, bundle smoke confirmou verifier fail-closed, 39 ferramentas MCP e descoberta de `mission_start`, sem despachar missão.
- `git diff --check` — PASS, exit 0; Git exibiu apenas avisos de normalização de fim de linha CRLF/LF.
- Evidência limitada ao build/teste do checkout local. Inspeção visual E2E, comportamento com autenticações oficiais e instalação/distribuição continuam pendentes; matriz V4.1 segue sem reconciliação atômica.
