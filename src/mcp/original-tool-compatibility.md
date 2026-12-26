# Compatibilidade de `health_check` e `mission_start`

Estado `NOT_VERIFIED` para equivalência integral. `health_check` possui um contrato coletivo limitado. `mission_start` permanece sem alias integral.

## health_check

Na origem DZ23, `src/tools.js` declara `confirm_billable: true` e `src/core.js` executa uma geração em cada alvo elegível, com reserva de orçamento e registro de resultados por alvo. O booleano enviado pelo cliente não constitui consentimento do proprietário no Parallax.

O MCP público oferece `verify_model` para um alvo explícito, com origem de credencial, preços e confirmação nativa. Não há contrato de verificação coletiva com seleção congelada dos alvos e consentimento nativo para o conjunto. Repetir `verify_model` automaticamente mudaria a semântica, poderia gerar cobranças adicionais e não preservaria a autorização. `discover_models` também não executa inferência.

O contrato coletivo aceita até sete alvos explícitos, valida IDs únicos, verifica o orçamento estimado, solicita consentimento nativo e preserva resultados parciais. A deduplicação vale durante a sessão do aplicativo. O limite estimado não controla a fatura do provedor. A seleção automática de alvos da origem e a integração com provedores reais permanecem sem homologação.

## mission_start

Na origem, `src/mcp.js` verifica a lease e chama `missionStart`. O contrato inclui execução sem plano em loop de swarm, opções de roteamento, retomada de DAG, lease e idempotência.

`mission_start_original` aceita um subconjunto com projeto registrado, DAG de executores e revisores distintos, política explícita de destinos e orçamento e consentimento nativo. Sem DAG, a política `planWhenMissing: single_worker_review` permite criar um executor e um revisor distintos. O adaptador rejeita campos não suportados. O contrato exige `request` e `policy`, ausentes na chamada original. `mission_start_analyze` é somente leitura. `mission_start_provider` e `mission_start_acp` têm contratos próprios.

O adaptador oferece retomada de DAG pausado com identidade e política correspondentes, recibos persistidos e consentimento nativo. A recuperação após reinício foi testada em processos locais com provedores controlados, incluindo retomadas sucessivas e limites de chamadas. A autorização visual e os provedores comerciais permanecem sem homologação. O contrato de origem também inclui execução CLI/ACP, opções de swarm e leases externas que ainda precisam de equivalência comprovada. A rota limitada continua disponível com seu nome e requisitos próprios.
