# Cancelamento durante inicialização do gateway

A conclusão de inferência agora inclui a inicialização do proxy no prazo da requisição. Um cancelamento anterior à chamada ou durante a inicialização impede o envio da conclusão. A inicialização compartilhada do proxy pode continuar até sua própria conclusão.

EVIDENCE: `npm test -- --maxWorkers=1 src/main/provider-bridge-host.test.ts src/main/provider-bridge-host.integration.test.ts` | PASS | exit 0 | 12/12.

EVIDENCE: `npm run typecheck` e `npm run lint` | PASS | exit 0.

Os testes usam serviço local e fixtures, sem provedores pagos. O teste de cancelamento usa resposta de inicialização atrasada.

Revisão independente por agente separado, somente leitura, identificou que o modo web local não expõe o painel AI Bridge disponível no desktop. Classificação PARTIAL, com aplicabilidade ao modo web a verificar contra o contrato de produto. A revisão foi estática e não comprova OAuth real ou paridade integral.
