# Gravação de configuração do gateway

Cada gravação usa um arquivo temporário exclusivo no diretório da configuração e o substitui após serialização completa. A limpeza ocorre também em caso de erro de serialização.

EVIDENCE: `python -m pytest -q -p no:cacheprovider --basetemp <diretório temporário isolado> tests/test_config_atomic_save.py tests/test_provider_removal_transaction.py tests/test_oauth.py` | PASS | 0 | 57 passaram, 2 ignorados. O teste sincroniza quatro gravações no mesmo processo e verifica a integridade do JSON resultante. Outro teste verifica preservação do arquivo anterior após falha de serialização.

NOT_VERIFIED: atualizações concorrentes de leitura-modificação-gravação podem perder alterações entre processos. A substituição de arquivo por si só não resolve essa concorrência. Sem chamada a provedores ou publicação.

O teste concorrente expôs uma falha de substituição simultânea no Windows. A substituição foi serializada pelo lock compartilhado do processo e o teste passou em nova execução. A leitura de configuração agora propaga erros de acesso ao arquivo, preservando o arquivo original. O backup de conteúdo JSON inválido permanece disponível.

EVIDENCE: `python -m pytest -q -p no:cacheprovider --basetemp <temporário isolado> tests/test_config_atomic_save.py tests/test_provider_removal_transaction.py tests/test_bridge.py tests/test_oauth.py` | PASS | 0 | 76 passaram, 2 ignorados. `git diff --check` | PASS | 0.

As atualizações de preferências e seleção do modelo agora mantêm leitura e gravação sob o lock compartilhado do processo. Um teste concorrente verifica a preservação das três preferências e dos provedores. A coordenação das transações completas de alteração de provedores permanece pendente, incluindo a ordem dos locks de OAuth.

A configuração usa agora um lock próprio reentrante, adquirido após o guard do provedor nas operações de criação, remoção, OAuth e atualização de catálogo. O lock de operações do bridge continua separado para evitar inversão entre bridge e OAuth. O teste concorrente de criação confirma a preservação de quatro perfis distintos no processo.

EVIDENCE: suíte Python completa após a alteração | PASS | 0 | 477 passaram, 2 ignorados. Testes focados de configuração, remoção, OAuth e serviço | PASS | 0 | 111 passaram, 2 ignorados. Coordenação entre processos continua NOT_VERIFIED.
