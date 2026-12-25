# Encerramento do broker ACP

Após o retorno do prompt, o broker bloqueia novas leituras e escritas e aguarda as escritas já admitidas antes de examinar alterações staged. Falha de escrita impede aceitar o resultado. O prazo da tarefa continua limitando a espera.

EVIDENCE: `node --test integrations/agents-runtime/test/acp-mission-executor.test.js integrations/agents-runtime/test/acp-staged-filesystem.test.js` | 49 PASS, 1 SKIP | exit 0 | inclui escrita atrasada e rejeição de escrita tardia. O teste de addon nativo foi ignorado por ausência de configuração no processo.

LIMITAÇÃO: testes locais com agente controlado. Integração com agente externo e isolamento em ambiente real permanecem NOT_VERIFIED.

EVIDENCE: teste final `node --test integrations/agents-runtime/test/acp-mission-executor.test.js` | 40/40 PASS | exit 0 | inclui falha de escrita e leitura após fechamento. O reteste intermediário revelou que o mapeador retorna uma Promise; o teste de rejeição foi corrigido. A validação do prazo também recebeu margem para o intervalo entre relógios de validação.
