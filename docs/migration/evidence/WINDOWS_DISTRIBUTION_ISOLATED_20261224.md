# Pacote Windows e serviço isolado

O build Python anterior herdava caminhos de outros projetos via ambiente. `build_parallax_service.py` agora reinvoca o interpretador com `-I`, ignorando PYTHONPATH e pacotes de usuário. As dependências necessárias foram verificadas no Python isolado. `npm run build:provider-bridge` concluiu com exit 0.

`npm run build:agents-runtime` concluiu com exit 0. O electron-builder gerou `dist/release-v41-fresh/win-unpacked` com `--publish never`. A tentativa anterior no diretório `release-v41-local` falhou com EBUSY durante a edição de Parallax.exe. A nova saída preservou a anterior.

O SHA-256 do executável Python empacotado coincidiu com o recém-gerado, `fde1d0f68d8af86fccc6023bad580c129982ce760fc00efa9e3a989df98d1d76`. `node scripts/smoke-packaged-provider.mjs dist/release-v41-fresh/win-unpacked/resources/ai-bridge/ParallaxProviderBridge.exe` passou o ping JSON-RPC em diretório temporário. Não houve chamada a provedores.

O smoke cobre inicialização do serviço. Instalação NSIS, assinatura válida, atualização, rollback, autenticação real e homologação integral continuam sem comprovação. O pacote anterior examinado estava sem assinatura Authenticode. Não houve publicação.

Após uma nova compilação com `-I`, o pacote fresco incorporou o executável de SHA-256 `fde1d0f68d8af86fccc6023bad580c129982ce760fc00efa9e3a989df98d1d76`. O smoke do executável dentro do pacote passou. `node scripts/smoke-agents-runtime-bundle.mjs dist/release-v41-fresh/win-unpacked/resources/dz23-runtime` passou, listando 40 ferramentas e verificando a recusa do perfil inválido. Não houve despacho de missão nem uso de provedor.

`node scripts/smoke-packaged-desktop.mjs` abriu o Electron empacotado com perfil, dados locais e configuração do bridge temporários. A navegação entre agentes, auditoria, projetos e inferência passou sem erros de página. Uma tentativa anterior alterou USERPROFILE e falhou por timeout; o teste passou preservando o perfil do sistema e isolando os diretórios da aplicação pelas variáveis próprias. A causa exata do timeout anterior não foi determinada.

O smoke também consultou o estado de provedores e o status do runtime pela API preload e IPC do Electron empacotado. O inventário retornou uma lista e o runtime informou conexão. A tentativa de usar `ping` pelo IPC foi corretamente recusada pela lista de métodos públicos; o teste passou a usar `state`. Nenhuma inferência foi solicitada.
