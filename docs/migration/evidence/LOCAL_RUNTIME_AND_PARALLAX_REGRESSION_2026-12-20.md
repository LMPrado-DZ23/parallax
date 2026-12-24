# Regressão local integrada Parallax + runtime — 2026-12-20

## Checkout e escopo

- Repositório de destino: `work/parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- HEAD antes das verificações: `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Worktree já continha mudanças staged, unstaged e untracked; todas foram preservadas.
- Variáveis de ambiente com nomes relacionados a chaves, tokens, segredos, senhas, bearer ou credenciais foram removidas somente nos processos de teste e restauradas ao final. Nenhum provedor foi chamado.

## Runtime de missões

- Comando: `node --test --test-reporter=tap` (cwd `integrations/agents-runtime`).
- Resultado: exit 0; 1.060 testes; 1.030 pass; 0 fail; 30 skipped; duração reportada pelo runner 595.178,7247 ms.
- Artefato TAP fora do repositório: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\artifacts\agents-runtime-full-20261220.tap`.
- SHA-256 do TAP: `4610A41A34F4CA881E11A91DCB70DF6E59EFFB59CC18C15FE60B0374B0D1880C`.

## Aplicação Parallax

- Comando: `npm test -- --maxWorkers=4`.
- O Vitest confirmou como root `C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification`.
- Resultado: exit 0; 64 arquivos; 551 pass; 1 skipped; 552 testes totais; 93,41 s.
- Aviso observado: Node informa que `localStorage` experimental não está disponível sem `--localstorage-file`; não causou falha.

## Build e runtime empacotado

- `npm run build`: exit 0; typecheck, Vite (2.640 módulos) e bundles main/server/preload concluídos.
- `npm run check:agents-runtime-bundle`: exit 0; bundle produzido; smoke test reportou verifier fail-closed, 39 ferramentas MCP listadas e `mission_start` descobrível; nenhuma missão foi despachada.
- Após atualizar `integrations/agents-runtime/PUBLIC_FILES.json`, `npm --prefix integrations/agents-runtime run check:public` → PASS (411 tracked, 410 listados); `check:release` → PASS (410 arquivos; nenhum padrão de segredo encontrado); `check:package` → PASS (270 arquivos no pacote, clean install e CLI shim `help`). O manifesto lista arquivos rastreados da distribuição; o pacote npm inclui apenas os 270 selecionados pela configuração de publicação.
- `npm run check:agents-runtime-native` → FAIL/indisponível: addon Windows nativo ausente ou inválido. Rust e targets MSVC/GNU estão instalados; MSVC/linker (`cl`, `vswhere`, `vcvars64.bat`) não foi encontrado. Uma compilação GNU offline de sondagem (`cargo build --locked --offline ... --target x86_64-pc-windows-gnu`) falhou nos build scripts porque o `napi-build` exige `libnode.dll`, ausente no Node/Electron já instalado. Nenhum addon foi compilado ou copiado para prebuilds; não foram instaladas ferramentas nem baixadas dependências.
- Esses resultados comprovam regressão local da worktree neste ambiente, não cliente MCP real, instalação final, provedor/CLI real, compatibilidade de todos os destinos, G00 ou paridade funcional completa.

## Revisão e estado da matriz

- Os dois agentes delegados para revisão independente do bloco OAuth recusaram sem analisar o código; não houve revisão independente técnica.
- A matriz canônica permanece sem promoção: 0/132 requisitos verificados (0%); 132 pendentes. O gate G00 e homologação completa seguem `NOT_VERIFIED`.
- Não foram feitos commit, push, publicação, instalação ou deploy.
