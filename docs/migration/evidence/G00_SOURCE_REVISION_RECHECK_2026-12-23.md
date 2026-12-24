# G00 — revalidação dos SHAs de origem e regressão local — 2026-12-23

## Checkouts e refs observados

Comandos de leitura executados para cada origem: `git remote get-url origin`, `git branch --show-current`, `git rev-parse HEAD`, `git status --porcelain=v1` e `git ls-remote <origin> refs/heads/main`.

| Repositório | Checkout de referência | Estado | HEAD local | `main` remoto | Resultado |
|---|---|---|---|---|---|
| Parallax (destino de origem) | `source-parallax-main-clean` | limpo e detached | `531cbf335d30c52bcfa5a916e218dae119d68a97` | `531cbf335d30c52bcfa5a916e218dae119d68a97` | coincidem |
| DZ23 Subagents | `source-dz23-current` | limpo, `main` | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | coincidem |
| AI Bridge | `source-ai-bridge-current` | limpo, `main` | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | coincidem |

Destino de trabalho Parallax: branch `codex/v41-parallax-integration`, HEAD `3640cb79279ed3df5d8c4b283dec8e8bee0d0b19`. A árvore de destino continua dirty e não foi limpa, resetada, atualizada por fetch ou substituída. Nenhum checkout, fetch, commit ou push foi feito nesta revalidação.

## Regressão local no destino

- `npm test -- --maxWorkers=4` — **PASS**, 82 arquivos, 714 testes aprovados, 2 ignorados, exit 0 (230,32 s).
- `npm run build` — **PASS**, exit 0; typecheck, Vite e bundles Electron/CLI concluídos. Um aviso não fatal de `import.meta` vazio no formato CommonJS permanece em `integrations/agents-runtime/src/native-workspace.js:27`.
- `npm run typecheck` — **PASS**, exit 0.
- `npm run lint` — **PASS**, exit 0.
- `git diff --check` — **PASS**, exit 0; aviso de conversão CRLF em `src/main/index.ts`.

## Limites e pendências G00

Esta revalidação confirma somente identidade e revisão Git das três origens. Não fecha o inventário função→equivalência→teste, a baseline limpa reproduzível do Parallax, a reconciliação atômica do denominador, a instalação real, nem a revisão externa de DeepSeek/Qwen. A matriz de 132 IDs continua sendo índice; progresso canônico e ETA permanecem `NOT_VERIFIED`. Os resultados de regressão/build pertencem ao worktree de destino e não equivalem a CI remoto ou homologação de pacote instalado. Nenhum provedor foi chamado e nenhum gasto adicional foi feito.
