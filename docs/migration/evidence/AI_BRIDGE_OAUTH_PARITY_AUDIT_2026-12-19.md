# AI Bridge OAuth parity audit — 2026-12-19

## Escopo e fontes

- Origem: `source-ai-bridge-current`, branch `main`, commit `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`.
- Destino: `parallax-unification/integrations/provider-bridge`, checkout Parallax em `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Comparação limitada à implementação OAuth, callbacks/proxy e três suítes OAuth. Não equivale a homologação de todos os recursos do AI Bridge.

## Resultado

Os arquivos de produção OAuth continuam presentes e adaptados no destino. `ai_bridge/oauth.py` preserva a implementação da origem com duas mudanças relacionadas a segurança/integração: mensagens de erro não incluem corpo da resposta remota; `exchange_code(..., persist=False)` permite validar um fluxo antes de persistir credenciais. `ai_bridge/oauth_login.py` acrescenta callback HTTP restrito a loopback, estado protegido por lock, cancelamento/expiração e checagem final do perfil antes de salvar credenciais. `ai_bridge/proxy.py` acrescenta autenticação local opcional via `AI_BRIDGE_LOCAL_TOKEN`, reduz exposição de erros do callback e permite parar o servidor.

As suítes `tests/test_oauth.py`, `tests/test_bridge_oauth.py` e `tests/test_proxy_oauth.py` têm hashes SHA-256 idênticos entre origem e destino:

- `tests/test_oauth.py`: `034EED5CE49252687937DC0FD0E3DD9B95470EFEBFECBF25E8E09E2470533B1C`
- `tests/test_bridge_oauth.py`: `CDE53EFCDC8ECD58BCC12D5A33B413F432E45D2360BF78BD8937D15820E93B47`
- `tests/test_proxy_oauth.py`: `2A435A6A2E09EBC06354A8C393AEAB275F242626C7A70ECBFD93AE6268DB64CF`

## Evidência executada

- Origem: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-ai-bridge-source' tests/test_oauth.py tests/test_bridge_oauth.py tests/test_proxy_oauth.py -q` — PASS, 53 passed, exit code 0.
- Destino: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-ai-bridge-parallax' tests/test_oauth.py tests/test_bridge_oauth.py tests/test_proxy_oauth.py -q` — PASS, 53 passed, exit code 0.
- Não foram usados tokens, contas, rede de provedores ou chamadas pagas. Portanto, OAuth real de ponta a ponta com cada provedor permanece NOT_VERIFIED.

## Pontos de código para revisão

- `ai_bridge/oauth_login.py:175-242`: criação do login, validação loopback e limpeza após erro/expiração.
- `ai_bridge/oauth_login.py:245-291`: consumo único de estado, troca sem persistência prematura e validação final antes de salvar.
- `ai_bridge/oauth.py:714-752`: troca do código e opção de persistência.
- `ai_bridge/proxy.py:77-86`: token opcional para chamadas locais ao proxy.
- `ai_bridge/proxy.py:290-307`: callback OAuth com mensagens genéricas.
- `ai_bridge/proxy.py:624-650`: bind local e ciclo de parada do servidor.

## Limites e próximos itens

- A igualdade das suítes prova que os mesmos casos de teste foram portados; não prova cobertura integral nem equivalência funcional completa do AI Bridge.
- Os 53 testes não fazem autenticação real em provedores. Sessões OAuth reais e armazenamento seguro do token em cada sistema operacional permanecem NOT_VERIFIED neste ambiente.
- A auditoria foi feita pelo agente executor; não houve revisão independente nesta sessão.
- Um primeiro par de execuções paralelas usou a pasta temporária global compartilhada e terminou com falha de limpeza do pytest (`PermissionError` após os 53 casos passarem). Reexecuções sequenciais, com `--basetemp` distinto, passaram nas duas árvores.
- Verificar na próxima fatia: fluxo completo na UI Parallax sem expor tokens ao renderer; compatibilidade com cada callback/protocolo suportado; encerramento de servidor durante sucesso, erro, cancelamento e expiração; armazenamento e remoção de credenciais; execução de toda a suíte de `provider-bridge` e testes empacotados.

## Estado de cobertura

PARCIAL. A implementação e os testes OAuth selecionados estão presentes e passam em ambos os checkouts. Paridade integral do AI Bridge e homologação com provedores reais continuam NOT_VERIFIED. Não altera a contagem oficial de requisitos do GOAL V4.1.

## Suíte integral do AI Bridge

Execução posterior à auditoria OAuth, cobrindo todos os testes Python presentes nos diretórios `tests/`:

- Origem: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-ai-bridge-full-source' tests -q` — PASS, 227 passed, exit code 0.
- Destino: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-ai-bridge-full-parallax' tests -q` — PASS, 263 passed, exit code 0.
- Arquivos `test_*.py`: 22 na origem; 23 no destino. Nenhum arquivo de teste da origem está ausente no destino; o único arquivo extra no destino é `test_parallax_service.py`.

A suíte inteira passando no destino demonstra comportamento coberto por esses testes, não equivalência total de todas as funções. Os 36 casos adicionais estão no destino e exigem mapeamento aos requisitos/funções; contagem maior não é métrica de paridade. Provedores reais, integração do pacote empacotado em instalação limpa e homologação UI permanecem NOT_VERIFIED.

## Artefato Windows do serviço

- Antes do rebuild, `integrations/provider-bridge/dist/ParallaxProviderBridge.exe` tinha timestamp `2026-12-19 07:56:46 -03:00`, anterior à fonte `ai_bridge/parallax_service.py` (`2026-12-19 13:03:23 -03:00`). O teste inicial aprovou esse binário, mas o timestamp mostrou que ele não era evidência do código-fonte atual.
- O binário anterior foi preservado em `artifacts/provider-bridge-preserved-1605910FFFD18D8194B5B6C1130DEA698C9DE1F05157D0FD0A79252DCE36A491.exe`; SHA-256 preservado: `1605910FFFD18D8194B5B6C1130DEA698C9DE1F05157D0FD0A79252DCE36A491`.
- Rebuild executado: `python integrations/provider-bridge/build_parallax_service.py` — PyInstaller 6.22.3, Python 3.12.10, exit code 0. Novo binário: 28.831.656 bytes, timestamp `2026-12-19 17:49:31 -03:00`, SHA-256 `708CC124A135B5DD2B49C70C39D1B861B59AFF2DE7447335A7CF535402E96F35`.
- Após o rebuild: `npx vitest run src/main/provider-bridge-host.integration.test.ts` — PASS, 2/2. O teste inicia tanto o serviço Python local quanto o executável empacotado; verifica isolamento de estado, descoberta do catálogo e que o gateway local nega requisição sem token (401) e aceita a credencial do host (200).
- Build produziu avisos do PyInstaller para imports ocultos opcionais `pycparser.lextab` e `pycparser.yacctab`; o executável iniciou e os dois testes reais passaram. O instalador Electron completo, instalação limpa e atualização/rollback permanecem NOT_VERIFIED.

## Paridade das funções visíveis da UI legada

Inspeção estática de `ai_bridge/ui/index.html`, `ai_bridge/ui/app.js` e `ai_bridge/bridge.py` encontrou sete telas legadas (`home`, `target`, `providers`, `add`, `settings`, `monitor`, `logs`) e 18 métodos chamados pela interface. O painel Parallax já integra catálogo, estado/configuração de perfis, adição/remoção, login OAuth, conexão de destinos, proxy, métricas, eventos e descoberta/seleção de modelos. A implementação deste bloco trouxe métricas/eventos ao shell principal; a fatia seguinte também portou busca de modelos.

Ainda faltam equivalentes integrados, ou confirmação documentada do produto equivalente, para: edição/detalhe de perfil (`get_provider_detail` e edição em `add`), teste de conexão (`test_provider`), seleção explícita de modelo ativo (`set_active_model`), ajustes próprios do Bridge (`get_settings`/`set_setting`), importação do DeepSeek Harness (`get_dsh_providers`/`import_dsh_providers`) e atualização/reautenticação de sessão (`reauth_oauth`). `activate_target` precisa ser mapeado a conectar/desconectar preservando os estados anteriores do cliente. Operações de gestão de janela/tray são específicas da UI antiga e requerem mapeamento para os controles nativos do Parallax. A ausência no painel não deve ser tratada como função removida aceitável: estes itens mantêm o gate de paridade global aberto.

Alguns métodos legados executam rede (`fetch_models`, `test_provider`) ou leem configuração externa (`import_dsh_providers`). Não foram expostos nem chamados neste bloco; qualquer port requer validação de SSRF/escopo, consentimento explícito, isolamento de credenciais e testes contra fixture local antes de tráfego real.

## Artefato após diagnósticos integrados

- Segundo rebuild após incluir `get_logs`/`get_metrics`: `python integrations/provider-bridge/build_parallax_service.py` — PASS, exit code 0, PyInstaller 6.22.3 / Python 3.12.10.
- Executável atual: `integrations/provider-bridge/dist/ParallaxProviderBridge.exe`, 28.836.101 bytes, timestamp `2026-12-19 17:58:01 -03:00`, SHA-256 `964183F83E339BF044A4FC5796D7AD52878E6F893C931031BB8AE8B0FA3083F1`.
- O executável que precedeu esse rebuild está preservado em `artifacts/provider-bridge-preserved-708CC124A135B5DD2B49C70C39D1B861B59AFF2DE7447335A7CF535402E96F35.exe`.
- Após o segundo rebuild: `npx vitest run src/main/provider-bridge-host.integration.test.ts` — PASS, 2/2, incluindo o executável atual. O teste comprova inicialização do sidecar, estado/catálogo, isolamento local e token de acesso do proxy; não comprova instalação Electron completa.
- Após as mudanças da interface: `npm run typecheck` — PASS; `npm run lint` — PASS; `npm test` — PASS, 57 arquivos, 477 passou e 1 ignorado.
- Build da aplicação após os diagnósticos: `npm run build` — PASS; TypeScript, Vite (2.639 módulos transformados) e bundle Electron (`dist/main`, `dist/preload`, `dist/renderer`) concluídos, exit code 0.
- Após as mudanças do serviço: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-provider-bridge-full-after-diagnostics' tests -q` — PASS, 265 passed. O teste direcionado do serviço também passou 25/25.

## Descoberta de modelos no formulário Parallax

- `fetch_models` foi adicionado ao contrato IPC allowlist do serviço e aos tipos TypeScript do host/renderer. Só aceita URL base e chave explícitas; recusa esquema diferente de HTTP(S), URL com credenciais embutidas/fragmento, porta inválida e entradas acima dos limites. A chamada ocorre apenas pelo botão da UI, mantém a chave no canal local e oferece seleção de modelos/gratuitos antes de preencher o formulário.
- `ai_bridge/discovery.py` agora não segue redirects e não devolve corpo de erro nem string de exceção com URL. Isso reduz redirecionamento para destinos não pretendidos e vazamento de credenciais em mensagens. A conexão a endpoint definido pelo usuário continua sendo uma operação de rede explícita e não foi exercitada contra serviço externo neste trabalho.
- Testes direcionados: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-model-discovery' tests/test_discovery.py tests/test_parallax_service.py -q` — PASS, 35 passed.
- Suíte completa do sidecar após essa fatia: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-provider-bridge-full-model-discovery' tests -q` — PASS, 266 passed.
- Aplicação após a UI de descoberta: `npm run typecheck` — PASS; `npm run lint` — PASS; `npm test` — PASS, 57 arquivos, 477 passou e 1 ignorado; `npm run build` — PASS.
- Sidecar reconstruído pelo comando `python integrations/provider-bridge/build_parallax_service.py` — PASS. Executável atual: 28.836.252 bytes, timestamp `2026-12-19 18:06:04 -03:00`, SHA-256 `1EEC1D4F4A2AB32E293B040DC7A9D6F92C93D9F14CC8ECC81D257347ED7F780A`. A versão anterior foi preservada em `artifacts/provider-bridge-preserved-964183F83E339BF044A4FC5796D7AD52878E6F893C931031BB8AE8B0FA3083F1.exe`.
- Após rebuild: `npx vitest run src/main/provider-bridge-host.integration.test.ts` — PASS, 2/2 testes contra sidecar real empacotado e serviço Python. Nenhum endpoint externo foi contatado; descoberta usa fixtures nos testes.

## Teste de conexão de endpoint API

- O botão `Testar conexão` chama `test_provider`, que reutiliza o GET `/models` seguro da descoberta, retorna contagem/resultado sem incluir a chave e não executa inferência. O texto da UI deixa esse comportamento explícito.
- Validação direcionada: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-provider-connection' tests/test_parallax_service.py tests/test_discovery.py -q` — PASS, 36 passed. O teste de `test_provider` usa mock local e confere que a chave não aparece na resposta.
- Suíte completa posterior: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-provider-bridge-full-connection' tests -q` — PASS, 267 passed.
- Parallax: `npm run typecheck` e `npm run lint` — PASS; `npm test` — PASS, 57 arquivos, 477 passou e 1 ignorado; `npm run build` — PASS.

## Seleção do modelo ativo no painel Parallax

- A interface agora permite selecionar o modelo padrão do gateway. Usa o método existente `set_active_model` pela ponte local e recarrega o estado depois da gravação; a lista fica desabilitada quando não há modelos ou enquanto a operação está em andamento.
- `npm run typecheck` — PASS; `npm run lint` — PASS; `npm test` — PASS, 57 arquivos, 477 passou e 1 ignorado; `npm run build` — PASS (2.639 módulos Vite e bundles Electron); `git diff --check` — exit code 0, com avisos preexistentes de normalização CRLF/LF em outros arquivos.
- Não existe arquivo de teste `ProviderBridgePanel.test.tsx`; a tentativa filtrada não encontrou testes e não foi contabilizada como PASS. A suíte completa passou, mas interação visual manual e fluxo de gravação no app desktop continuam NOT_VERIFIED.
- A alteração permanece local, sem commit nem push. A matriz canônica V4.1 ainda requer reconciliação e evidência requisito a requisito; esta mudança isolada não altera um percentual oficial de conclusão.

## Edição de perfis do AI Bridge no Parallax

- O painel abre o detalhe pela operação `provider_detail` e permite editar nome, URL, protocolo e modelos. Preserva o tipo/fonte de autenticação; a chave/cookie nunca é lida pela UI e o campo secreto em branco mantém a credencial armazenada. Descoberta e teste de conexão ficam desabilitados durante a edição se exigirem chave que a UI não possui.
- Nova operação allowlisted `update_provider` no canal IPC e sidecar. Valida campos/limites, protocolo, URL e IDs/labels; só atualiza perfil existente, conserva autenticação OAuth/API/cookie, migra credencial no keyring ao renomear e atualiza o prefixo do modelo ativo. Falha de keyring/configuração executa rollback e tenta restaurar o segredo anterior.
- `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-provider-edit-rename' tests/test_parallax_service.py -q` — PASS, 33 passed. Suíte Python final: `python -m pytest --basetemp='C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-provider-bridge-full-edit-rename' tests -q` — PASS, 273 passed. Inclui renomeação de perfil API/keyring, preservação de cookie/OAuth, mudança do modelo ativo e rollback de falha de keyring.
- `npm run build` — PASS (inclui typecheck, Vite com 2.639 módulos e bundles Electron); `npm run lint` — PASS; `npx vitest run --maxWorkers=4` — PASS, 57 arquivos, 477 passed, 1 skipped. Duas falhas por timeout na primeira execução sob carga concorrente passaram isoladas antes da repetição completa bem-sucedida. O teste contra sidecar empacotado passou 2/2, incluindo renomear OAuth sintético e alterar modelo ativo pelo processo real, sem login nem tráfego externo.
- `git diff --check` — exit code 0, com avisos de normalização CRLF/LF em arquivos já modificados. Interação visual manual permanece NOT_VERIFIED. Não houve commit, push, chamadas a provedores ou OAuth real.
- Sidecar Windows final: `python integrations/provider-bridge/build_parallax_service.py` — exit code 0; 28.839.224 bytes, timestamp `2026-12-19T18:35:18.4028031-03:00`, SHA-256 `FD1554846F33DEEB39D2E8691D38EE058DCE0C3685E7E1FBA70C641833348E37`. A versão anterior foi preservada em `artifacts/provider-bridge-preserved-6E7167D081FD2E5E809FE777A7C42A40F3DFF27F235740CF3C8F4B36EF5F208A.exe`.
- Inspeção visual desktop por `npm start`: o painel Gateway integrado, a lista vazia e o formulário de endpoint renderizaram; os campos/ações ficaram legíveis e o cancelamento fechou o formulário sem salvar. Persistência da edição via formulário ainda não foi exercitada visualmente; o processo real sidecar foi verificado no teste de integração acima. `git diff --check` — exit code 0, com avisos de normalização CRLF/LF em arquivos já modificados. Sem commit, push, chamadas pagas, tráfego a provedores ou OAuth real.

## Importação do DeepSeek Harness no Parallax — atualização posterior

- O diagnóstico de paridade acima era o estado anterior deste bloco. A UI Parallax agora oferece descoberta explícita de perfis DSH, seleção e botão de importação com confirmação. Não faz varredura no startup.
- O serviço devolve somente nome de perfil, URL, nomes de modelos e nome/estado-presente da variável de ambiente. Caminho local (`source_file`) e valor da variável/segredo não são devolvidos à UI. O importador não transfere nem lê o valor do segredo.
- A importação no desktop grava apenas a configuração selecionada e passa `discover_models=False`; portanto, não chama `/models` automaticamente. Descoberta de modelos e teste de conexão permanecem ações próprias do usuário.
- O canal local aceita somente `dsh_providers` sem argumentos e `import_dsh_providers` com lista explícita de 1–50 nomes únicos, cada um limitado a 100 caracteres. Não foi adicionado dispatch dinâmico.
- Evidência automatizada: `python -m pytest --basetemp=artifacts/pytest-dsh-parallax integrations/provider-bridge/tests/test_parallax_service.py integrations/provider-bridge/tests/test_dsh_import.py -q` — PASS, 41 testes. Inclui sanitização de caminhos/segredos e comprova que o dispatch usa `discover_models=False`; os fixtures não fazem rede.
- Aplicação: `npm run build` — PASS (typecheck, Vite 2.639 módulos, bundles Electron); `npm run lint` — PASS; `npx vitest run --maxWorkers=4` — PASS, 57 arquivos, 477 passed, 1 skipped.
- Sidecar Windows reconstruído com `python integrations/provider-bridge/build_parallax_service.py` — PASS, PyInstaller 6.22.3 / Python 3.12.10, exit code 0. SHA-256: `552792F168254771B77A3B69CA705DD6D152EF24DFA3F0DAA86B739B7224F230`. Cópias de versões anteriores permanecem em `artifacts/`.
- `npx vitest run src/main/provider-bridge-host.integration.test.ts` — PASS, 2/2, iniciou o sidecar Windows atual. A integração real do método DSH contra um arquivo fixture por meio desse binário ainda não foi exercitada; o teste da fronteira e do importador foi feito no serviço Python com fixtures.
- Conferência visual: Electron abriu o HTML em `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html`, usando `%TEMP%/parallax-v41-checkout-visual` para dados de usuário. O painel Gateway mostrou o botão “Localizar perfis do DeepSeek Harness”. Não foi clicado, para não ler o diretório DSH real do usuário durante inspeção visual.
- A inspeção visual anterior do painel não deve ser usada isoladamente para validar este checkout; esta observação posterior registra explicitamente o `app-path` do checkout e o HTML de build local. O fluxo de importação e sua confirmação ainda não foram exercitados interativamente.
- `git diff --check` — PASS, exit code 0; avisos de CRLF/LF nos arquivos já modificados. Sem commit, push, acesso a provedores, leitura dos perfis reais DSH ou chamadas pagas.

## Preferências desktop do AI Bridge integradas ao Parallax — bloco atual

- O painel Gateway do Parallax expõe `close_to_tray` e `start_with_windows` com persistência pela ponte local. O autostart é aplicado pelo Electron no Windows; o sidecar persiste a preferência sem tentar controlar o registro ou iniciar o antigo app AI Bridge.
- A bandeja usa o recurso `resources/parallax-tray.png` no pacote e `build/icon.png` no checkout. Se o ícone não carregar, o fechamento agora mantém a janela visível; um lançamento automático só inicia oculto quando a bandeja foi criada. Isso evita deixar o processo sem janela acessível.
- `npx vitest run src/main/provider-bridge-host.integration.test.ts` — PASS, 2 testes; inclui chamadas `get_settings` e `set_setting` contra o executável sidecar real empacotado, com preferência revertida ao valor original do perfil temporário do teste.
- `npx electron-builder --win --dir --publish never --config.directories.output=artifacts/parallax-settings-package` — PASS, aplicativo unpacked local. Foram confirmados sidecar e ícone no pacote. SHA-256 sidecar: `DE474C1155D4C08375FE95D9199E2C4A723E2AEE962E0DA001116F124EDC7DA7`; SHA-256 ícone: `30AB6B60A136758D7E92E38AF91C15DAC7362ED74531BD9319D53228E488D858`.
- A validação visual usa o renderer e `app-path` do checkout Parallax em `work/parallax-unification`, com perfil isolado em `%TEMP%`; não é a instalação pessoal do Parallax. A tela de preferências carregou, mas as caixas não foram alternadas. Não foi alterado o autostart real do Windows nem verificado clique na bandeja em runtime.
- A suíte anterior desta fatia passou: typecheck, lint, 275 testes Python, 57 arquivos Vitest (477 passou, 1 ignorado), build e integração sidecar 2/2. Após o ajuste defensivo para falha de ícone, typecheck/lint/build precisam ser repetidos antes de registrar PASS para essa revisão exata.
- Sem commit, push, publicação ou chamadas externas. `git diff --check` foi executado; restaram apenas avisos de normalização CRLF/LF em arquivos já modificados.

## Renovação explícita de sessão OAuth pelo Parallax — 2026-12-19

- Fechada uma lacuna identificada no inventário: a UI original AI Bridge oferecia `reauth_oauth`, enquanto a UI Parallax permitia iniciar login apenas quando o estado estava desconectado.
- Nova operação local `oauth_refresh`: exige perfil OAuth, chama `oauth.resolve(..., force_refresh=True)` no sidecar e retorna somente `renewed/source/protocol/account_id`; se credenciais estiverem ausentes, retorna `needs_login` para o processo principal abrir o fluxo PKCE já existente e validado. Exceções do provedor são substituídas por mensagem genérica para não repassar corpo remoto/segredo. O renderer não recebe token nem cabeçalhos.
- A interface mostra `OAuth expirado` quando aplicável e uma ação Renovar sessão/Reautenticar. Na falta de sessão, usa `beginOAuth` do processo principal; não invoca `webbrowser` no Python. Não foi iniciado OAuth real.
- Arquivos da fatia: `integrations/provider-bridge/ai_bridge/parallax_service.py`, `integrations/provider-bridge/tests/test_parallax_service.py`, `src/main/provider-bridge-host.ts`, `src/main/index.ts`, `src/shared/bridge.ts`, `src/renderer/src/components/settings/ProviderBridgePanel.tsx`, `src/main/provider-bridge-host.integration.test.ts`.
- Testes Python do sidecar: `python -m pytest --basetemp=artifacts/pytest-provider-bridge-oauth-refresh integrations/provider-bridge/tests -q` — PASS, 278 testes.
- Parallax: `npm run typecheck` PASS; `npm run lint` PASS; `npm test -- --maxWorkers=4` PASS, 57 arquivos/477 PASS/1 SKIP; `npm run build` PASS, Vite 2.639 módulos, bundles main/preload/server gerados.
- Runtime empacotado atualizado: preservado executável anterior SHA-256 `DE474C1155D4C08375FE95D9199E2C4A723E2AEE962E0DA001116F124EDC7DA7`; `python integrations/provider-bridge/build_parallax_service.py` PASS, novo sidecar 28.842.102 bytes, SHA-256 `E9A398E75C76F9EC4F884881A92D4AB3BF0A1EA55B6FFF3A57A5D0D4CD9C9D5C`. PyInstaller avisou que `pycparser.lextab` e `pycparser.yacctab` não foram encontrados; impacto não foi isoladamente determinado.
- `npx vitest run src/main/provider-bridge-host.integration.test.ts` após rebuild — PASS, 2/2; o teste agora chama `oauth_refresh` pelo processo host contra o serviço Python e o executável empacotado, com perfil OAuth sintético sem arquivo de credencial. Resultado observado: `needs_login`; nenhum endpoint externo foi chamado. Repetição com `node --preserve-symlinks node_modules/vitest/vitest.mjs run src/main/provider-bridge-host.integration.test.ts` — PASS, 2/2.
- Proveniência de dependências: os testes apontam a raiz V4.1 correta, mas o `realpath` padrão de Vitest/Electron em `node_modules` resolve para `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory`. A chamada Vitest com `--preserve-symlinks` resolveu o pacote pelo caminho do checkout. `git status` do checkout antigo permaneceu exatamente nos mesmos três caminhos previamente alterados, sem diffs novos dos testes. O processo Electron da validação visual confirmou `--app-path` no checkout, mas o binário Electron continua uma dependência compartilhada por realpath; instalador final continua NOT_VERIFIED.
- Nenhuma chamada a provedor/modelo, credencial real, commit, push, CI remoto ou instalação foi feita. UI de renovação com perfil conectado ainda precisa de inspeção visual com fixture sintética; renovação OAuth real segue NOT_VERIFIED.
- A matriz canônica continua 131/131 `NOT_VERIFIED`, sem vínculos atômicos reconciliados; esta fatia não altera progresso nem prontidão.

## Verificação de pacote isolado do checkout — 2026-12-19

- A suspeita do proprietário foi parcialmente confirmada: `release/win-unpacked` existente era um artefato antigo (06:45), anterior aos bundles do checkout (19:48) e ao sidecar atual (19:51). O Parallax instalado não foi atualizado nem usado como prova das mudanças locais.
- `npm run build` executado no checkout `work/parallax-unification`, branch `codex/v41-parallax-integration`, SHA `8d431417d46bc350cce8addaf9552b6593a90d49` — PASS, exit 0. Typecheck incluído; Vite transformou 2.639 módulos e os bundles Electron foram gerados.
- `electron-builder 26.15.3 --win --x64 --dir --publish never --config %TEMP%/parallax-v41-electron-builder-20261219.yml` — PASS, exit 0. Pasta isolada: `%TEMP%/parallax-v41-checkout-unpacked-20261219/win-unpacked`; não alterou o diretório de instalação nem `release/win-unpacked` preexistente.
- SHA-256 do renderer `dist/renderer/index.html` dentro do pacote corresponde byte a byte ao checkout: `876cd9ccd250f28bae0fde95d0974af47904d9bcee74a9eb022c2d0b451f1179`. Bundles main e preload também correspondem: `c0f702348444655e3c680b3c7084c1e017396ecd72916c20b41ec0ee08aeb92f` e `cae66b7352ef1908ed45651789145aed892a5f85b8e3e68a3f1769ff66959674`.
- O bundle renderer empacotado contém as ações `Reautenticar`, `Renovar sessão` e `oauth_refresh`. Sidecar fonte e empacotado têm SHA-256 idêntico `E9A398E75C76F9EC4F884881A92D4AB3BF0A1EA55B6FFF3A57A5D0D4CD9C9D5C`.
- Limite: prova de conteúdo/empacotamento, não homologação visual ou prova de OAuth real; o app empacotado ainda não foi iniciado neste bloco. O Vitest/Electron dos testes continua resolvendo dependências por `node_modules` compartilhado com `dyad/parallax-inventory`; portanto, esses testes não são a prova do pacote. Nenhum login, chamada de provedor, custo, alteração da instalação, commit, push ou CI remoto.

## Smoke do executável empacotado após correção da indicação de conexão — 2026-12-19

- A inicialização anterior do app isolado mostrou `1 provedor conectado` num perfil sem dados próprios. A causa foi confirmada no código: `providerReady()` trata `claude-code` como pronto só por estar no desktop, e `finishHydration()` oferece o preset Plano Claude. O contador da sidebar não representava login verificado. Corrigida a cópia para `provedor(es) habilitado(s)` e a mensagem vazia para orientar Configurações → Provedores, sem presumir chave API.
- Pós-correção: `npm run typecheck` PASS; `npm run lint` PASS; `npm test -- --maxWorkers=4` PASS, 57 arquivos, 477 PASS / 1 SKIP; `npm run build` PASS; electron-builder Windows x64 `--dir` para `%TEMP%/parallax-v41-checkout-unpacked-20261219` PASS.
- Smoke local do executável temporário: `Parallax.exe` abriu com `--user-data-dir=%TEMP%/parallax-v41-isolated-profile-copyfix-20261219`; URL carregada sob `resources/app.asar/dist/renderer/index.html`, título `Parallax`, `document.readyState=complete`, texto da tela presente, cópia observada `1 provedor habilitado`, 0 exceções de runtime. O processo foi encerrado e conferência posterior não encontrou `Parallax.exe` apontando para o pacote/perfil temporário.
- Hashes main/preload/renderer conferidos contra o checkout; sidecar fonte/empacotado correspondem, SHA-256 `E9A398E75C76F9EC4F884881A92D4AB3BF0A1EA55B6FFF3A57A5D0D4CD9C9D5C`. Esta evidência substitui a limitação anterior de que o pacote ainda não tinha sido iniciado.
- Limites: a sessão do Claude Code instalada no ambiente foi deliberadamente não interrogada; nenhum CLI, login, OAuth, conversa, inferência ou endpoint de provedor foi acionado intencionalmente. Smoke valida startup e renderer, não autenticação real nem todos os fluxos visuais. O pacote instalado do usuário não foi alterado. Testes ainda usam os pacotes compartilhados em `dyad/parallax-inventory/node_modules`. Nenhum commit/push/CI remoto.

## Retificação de isolamento e smoke OAuth de UI com fixture sintética — 2026-12-19

- Retificação: as primeiras inicializações do executável temporário usaram `--user-data-dir`, mas não passaram `PARALLAX_USER_DATA`. O ponto de entrada usa `app.setPath('userData', ...)` com essa variável (`src/main/index.ts:76`). Portanto, não há prova suficiente de que as tentativas anteriores isolaram os dados de aplicação; elas podem ter lido o userData padrão. Não é possível afirmar se houve escrita no perfil padrão. Nenhum conteúdo de credencial foi impresso, nenhum botão OAuth foi acionado e nenhuma conversa/inferência foi enviada. Os resultados anteriores ficam limitados a caminho do executável/renderer e não contam como teste com perfil isolado.
- Smoke válido repetido com ambiente do processo `PARALLAX_USER_DATA=%TEMP%/parallax-v41-oauth-ui-fixture-20261219` (também fornecido `--user-data-dir` apontando para o mesmo caminho). A fixture `config.json` contém um perfil OAuth Codex; `oauth/codex/auth.json` contém somente token sintético com expiração futura e refresh token fictício. Nenhum segredo real foi copiado. Sidecar e Gateway carregaram; a tela exibiu `OAuth conectado` e `Renovar sessão`.
- O botão `Renovar sessão` foi observado, não clicado. Assim, este smoke verifica startup, leitura de perfil isolado e renderização do estado conectado; não verifica refresh OAuth real nem início de login. A fixture continua apenas em `%TEMP%`; instalador e dados do usuário não foram intencionalmente editados.
- Estado de possível leitura/escrita em userData padrão pelas execuções anteriores: `NOT_VERIFIED`; sem evidência de alteração persistente. Próximos smokes obrigatoriamente exportam `PARALLAX_USER_DATA` antes de iniciar o Electron.

- Evidência visual da fatia OAuth: `artifacts/AI_BRIDGE_OAUTH_FIXTURE_UI_SCROLLED_20261219.png`, SHA-256 `3c772959f0ad7fc77e5f9a3f3258662b1ad1ccb5ce1d4de4ff63a3eb541587b5`. Captura produzida do executável temporário com `PARALLAX_USER_DATA` explícito e token sintético; mostra o cartão Codex / ChatGPT, estado OAuth conectado e botão Renovar sessão. Nenhuma ação de renovação foi executada.
