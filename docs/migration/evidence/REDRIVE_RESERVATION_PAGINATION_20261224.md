# Recuperação de missão e reservas

A prova de ausência de reservas ativas recusa páginas com total variável, IDs repetidos, escopo incompatível, estados desconhecidos ou tamanho fora dos limites. A recuperação exige nova leitura consistente quando a listagem muda durante a consulta.

EVIDENCE: `node --test integrations/agents-runtime/test/mission-dlq-redrive.test.js` | 15/15 PASS | exit 0 | inclui recuperação com filesystem e SQLite WAL, além de páginas inconsistentes.

LIMITAÇÃO: a paginação não é uma transação de snapshot entre chamadas. Totais e IDs estáveis não garantem detectar toda alteração concorrente; a recuperação ainda depende dos fences e da revalidação transacional aplicáveis.
