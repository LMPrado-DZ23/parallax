# AI Bridge — controle do proxy local pelo Parallax

## Objetivo

Fechar uma lacuna funcional observada na integração: o Parallax mostrava estado e porta do proxy, embora o sidecar e o host já oferecessem operações locais para iniciar e parar o servidor.

## Alterações

- O painel Gateway agora tem o botão **Iniciar proxy local / Parar proxy local**, mostra o endpoint `127.0.0.1:<porta>/v1` quando ativo e informa que o serviço exige autenticação local.
- Parar pede confirmação e explica que interromperá clientes conectados.
- O fluxo chama `providerBridge.startProxy()` e `providerBridge.stopProxy()` já expostos pelo processo principal. Não foram criadas rotas ou permissões adicionais.
- Os botões de preferência da bandeja e de inicialização não foram acionados durante a inspeção visual.

## Evidências executadas

- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run build` — PASS, exit 0; Vite transformou 2.639 módulos e o bundle Electron foi gerado.
- `npx vitest run src/main/provider-bridge-host.integration.test.ts` — PASS, 2/2. Os testes iniciam o proxy local com o serviço Python e com o sidecar Windows empacotado, verificam `/models` sem token (401), com bearer local (200), param o servidor e confirmam `running=false` pelo sidecar.
- `npx vitest run --maxWorkers=4` — PASS, 57 arquivos; 477 passaram, 1 foi ignorado, exit 0.
- `git diff --check` — PASS, exit 0; avisos de CRLF/LF são de arquivos modificados anteriormente.
- Inspeção visual do app lançado a partir do checkout `work/parallax-unification`; accessibility tree aponta para `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html`. O app usou `PARALLAX_USER_DATA` apontado para `%TEMP%/parallax-v41-proxy-ui-isolated`. O painel exibiu o botão **Iniciar proxy local** e status parado. Não foi clicado.

## Limites e pendências

- Não foi feita uma interação automatizada do componente React; a UI foi inspecionada visualmente e o backend foi exercitado via integração com o sidecar real.
- Nenhuma requisição de inferência ou chamada a provedor foi enviada.
- O cargo build offline do addon nativo Windows GNU tentou rodar nesta sessão e falhou no script de build do N-API porque `libnode.dll` não está disponível; exit 1. Isso não reprova a fatia do proxy e mantém G08 nativo como NOT_VERIFIED.
- A tentativa de revisão independente foi recusada pelo limite de threads de agentes. Nenhuma aprovação independente é alegada.
- A matriz canônica permanece 131 linhas, todas `NOT_VERIFIED`, sem vínculos atômicos reconciliados; esta entrega não promove requisitos nem altera percentual ou previsão global.

## Complemento — interação da UI no checkout (2026-12-19)

- Corrige a observação anterior: após gerar o relatório inicial, exercitei os controles da janela iniciada com `npm start` a partir do checkout de integração e com `PARALLAX_USER_DATA` isolado em `%TEMP%/parallax-v41-proxy-ui-live`.
- O accessibility tree confirmou o documento `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html`. Cliquei em **Iniciar proxy local**; a UI exibiu `ativo · http://127.0.0.1:38771/v1`. Em seguida, cliquei em **Parar proxy local**, confirmei o diálogo, e a UI voltou a `parado`; o cartão Claude Code também mudou de `gateway ativo` para `gateway parado`.
- A sessão mostrava zero perfis e zero modelos no Gateway. Nenhuma chamada de inferência/provedor foi feita. O usuário-data ficou isolado; a configuração preexistente do Claude Code no ambiente do usuário não foi alterada.
- **Limite de proveniência:** embora a página renderer fosse do checkout correto, o inventário de apps identificou o binário Electron em `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules\electron\dist\electron.exe`, e não sob o checkout de integração. Portanto isto verifica a UI servida pelo checkout com um runtime Electron resolvido de outra pasta; não é uma validação do pacote instalado nem uma inicialização totalmente isolada. A verificação automatizada do serviço/sidecar permanece a evidência de backend; a interação é evidência complementar da UI.
- A tentativa de fechar a janela encerrou a janela visível, mas o inventário ainda listou o app Electron em execução (provável comportamento de bandeja); o comando `npm start` foi interrompido. O encerramento total do processo não foi confirmado nesta rodada.
- Este complemento não altera a matriz, progresso global, branch ou SHA; não houve commit, push ou CI remoto.

## Correção de proveniência e repetição com perfil isolado comprovado (2026-12-19)

- Correção: a tentativa anterior usou `PARALLAX_USER_DATA`, variável que o código atual não lê. Portanto, aquela tentativa **não prova isolamento do perfil** e não deve ser usada como evidência de homologação visual isolada. O código fonte do renderer era do checkout, mas o caminho do runtime/perfil não havia sido provado corretamente.
- Repeti a inicialização chamando diretamente `work/parallax-unification/node_modules/electron/dist/electron.exe` (Electron 44.5.1), com `--user-data-dir=C:\Users\lmpra\AppData\Local\Temp\parallax-v41-verified-profile-bbff74a97c6740179b90165f7f75f9e0` e cwd no checkout. `Win32_Process` confirmou o executável local do checkout para processo principal, GPU, rede e renderer; o renderer recebeu `--app-path="...\work\parallax-unification"`; os subprocessos Chromium receberam o mesmo `--user-data-dir` temporário.
- No painel Gateway dessa nova instância: `0 perfis`, `0 modelos`, `Nenhum perfil de inferência configurado`. Iniciei o proxy e vi `ativo · http://127.0.0.1:38771/v1`; parei pela UI, aceitei a confirmação e depois vi `parado` e `gateway parado` no cartão do Claude Code.
- A UI também detectou a instalação/configuração de Claude Code do ambiente (estado do aplicativo externo); não conectei, editei nem restaurei essa configuração. Nenhuma chamada de inferência foi enviada. O processo principal detectou algumas CLIs locais consultando suas versões na inicialização; isso não enviou prompt nem dados de projeto.
- Este é um teste do código integrado no checkout com perfil Chromium isolado, não um teste do instalador final. Builds e testes automatizados citados acima foram executados em bloco anterior no mesmo HEAD; esta repetição confirma o ciclo de vida da UI e não substitui teste instalável.

### Correção adicional sobre caminhos físicos compartilhados

- `Win32_Process` reportou o argumento/executable path sob `work/parallax-unification`, e o renderer recebeu `--app-path` dessa árvore; porém `node fs.realpathSync('node_modules/electron/dist/electron.exe')` resolve para `dyad/parallax-inventory/node_modules/electron/dist/electron.exe`. O processo carregou o código e o renderer do checkout, mas o binário Electron é compartilhado por realpath; por isso o teste não prova um runtime Electron fisicamente isolado nem o pacote final.
- A variável `PARALLAX_USER_DATA` usada na primeira tentativa não é consumida pelo app. Só a repetição posterior com argumento `--user-data-dir` confirmou o perfil Chromium temporário e o Gateway vazio.

## Estado do Git

- Branch: `codex/v41-parallax-integration`.
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49` (sem commit novo).
- Sem push, CI remoto, publicação, deploy, uso de credenciais do usuário ou chamadas pagas.
