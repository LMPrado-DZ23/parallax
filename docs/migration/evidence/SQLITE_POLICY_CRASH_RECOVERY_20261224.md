# Recuperação da política na importação SQLite

O journal registra a política anterior e a próxima antes da importação. O marcador de commit integra a mesma transação dos dados. Na próxima aquisição do lock de admissão, o runtime recupera a política conforme o marcador. A identificação do banco impede aplicar um journal de outro banco.

EVIDENCE: `node --test test/sqlite-memory-snapshot.test.js` em integrations/agents-runtime | 4/4 PASS | exit 0. Inclui subprocessos encerrados antes e depois do commit do marcador. O teste recupera o journal diretamente após encerrar o processo proprietário do lock.

EVIDENCE: execução conjunta de snapshot e sqlite-memory | 42/43 PASS | exit 1. Um teste de backup falhou por `owner_host_identity_unknown` na recuperação do lock. Reexecução isolada do teste de backup | 1/1 PASS | exit 0. Identidade do host disponível em uma sondagem de processo pai/filho. Causa da falha intermitente ainda NOT_VERIFIED.

Falta testar falta de espaço no journal, interrupções em outros pontos e recuperação concorrente entre processos. O teste de falta de espaço da transação SQLite existente passou na execução conjunta. G03/H12 seguem NOT_VERIFIED. Nenhum push ou gasto externo.

Atualização — `node --test test/sqlite-memory-snapshot.test.js` | 6/6 PASS | exit 0. Foram acrescentadas falhas injetadas na transação de destino e na inspeção semântica. A inspeção semântica agora ocorre antes do commit, permitindo rollback das linhas importadas. A falha de disco é simulada, sem esgotar o disco real.

EVIDENCE: `npm run check:agents-runtime-bundle` | PASS | exit 0. Bundle iniciou, listou 40 ferramentas MCP e recusou verificador sem autorização. `git diff --check` passou com avisos de finais de linha.
