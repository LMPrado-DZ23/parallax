# Verificação focal de memória, snapshots e recuperação — 2026-12-19

- Checkout Parallax: `work/parallax-unification`, branch `codex/v41-parallax-integration`, SHA `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Comando executado na cópia integrada: `node --test --test-concurrency=4 --test-reporter=spec` com 10 arquivos focais de filesystem/SQLite, migração, snapshots, backup e erasure (`memory-erase-filesystem`, `memory-erasure-backups`, `memory-erasure-snapshot`, `memory-io`, `memory-v2`, `memory-store`, `memory-store-factory`, `memory-snapshot`, `sqlite-memory`, `sqlite-memory-snapshot`).
- Resultado: **PASS**, 93 testes, 0 falhas, 0 ignorados, exit 0, duração 56.36s.
- Evidência cobre migração v1→v8, round-trip filesystem↔SQLite, WAL/concorrência, backup e restore, integrity/repair, falha simulada de disco, interrupção antes/depois da publicação, erasure seletivo de projeto/missão, snapshots e retenção de usage.
- Limites: teste automatizado local; não é medição aprovada de RPO/RTO, não prova continuidade em máquina limpa, instalação empacotada nem valida backup externo configurado pelo usuário. G03 permanece `NOT_VERIFIED` até reconciliar as metas e cumprir os demais critérios da matriz.
- Sem chamadas externas, alteração da instalação, commit ou push.
