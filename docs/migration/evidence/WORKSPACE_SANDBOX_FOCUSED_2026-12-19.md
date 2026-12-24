# Verificação focal de workspace, ferramentas e egress — 2026-12-19

- Checkout: `work/parallax-unification`, branch `codex/v41-parallax-integration`, SHA `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Comando: `node --test --test-concurrency=4 --test-reporter=spec` com as suítes `workspace.test.js`, `sandbox-policy-boundaries.test.js`, `sandbox-process.test.js`, `adversarial-boundaries.test.js`, `acp-staged-filesystem.test.js`, `acp-readonly-filesystem.test.js`, `cli-egress-proxy.test.js`.
- Resultado: **PARTIAL**, 60 testes observados: 57 passaram, 0 falharam, 3 ignorados, exit 0, 9.23s. Ignorados: POSIX-only, containment de processo Windows/native e reader que exige addon native.
- Cobertura: paths absolutos/traversal/links, arquivos protegidos, bound de saída, staging in-memory sem mutar original, cancelamento/discard, comandos permitidos, egress allowlist/SNI/DNS e política Docker por testes locais.
- Limite: não é prova de execução em sandbox Windows real nem ensaio com instalação limpa, limites de disco/memória efetivos, processos filhos nativos sobreviventes, nem patch final aplicado à árvore do proprietário. G08 permanece `NOT_VERIFIED`.
- Sem tráfego externo não autorizado, provedor, alteração do app instalado, commit ou push.
