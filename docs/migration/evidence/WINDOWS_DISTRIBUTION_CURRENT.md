# Distribuição Windows verificada localmente

Branch `codex/v41-parallax-integration`, base `6c655cd97482f9b528b810910eab778e948a3cd3`, com alterações locais não commitadas.

`npm run build` passou. `electron-builder --win dir --publish never` passou com saída separada em `dist/release-v41-current/win-unpacked`. A primeira chamada falhou por interpretação do argumento de configuração no PowerShell, corrigida com argumento explícito.

Os smokes do executável do serviço de inferência, do runtime empacotado e da interface Electron empacotada passaram (exit 0). O runtime anunciou 40 ferramentas e recusou o perfil inválido. A interface consultou serviços locais via IPC em perfil temporário. Nenhuma inferência ou missão foi despachada.

O SHA-256 do serviço empacotado coincidiu com o binário local, `fde1d0f68d8af86fccc6023bad580c129982ce760fc00efa9e3a989df98d1d76`.

Esta verificação não cobre instalação NSIS, assinatura confiável, atualização, rollback ou autenticação real. O gate completo do runtime tem execução separada. Nenhuma publicação foi realizada.

## Reconstrução após revisão

O bundle do runtime foi reconstruído e verificado após as correções dos agentes. O build e o empacotamento com `--publish never` passaram em `dist/release-v41-review-final/win-unpacked`. Os smokes de provedor, runtime e Electron passaram com exit 0 nesse pacote. Não houve despacho de missão nem inferência.

O roteamento adaptativo passou 18/18 com Vitest. O gate integral do runtime registrou falha no teste de shutdown anterior à correção do isolamento da conexão de teste. A reprodução corrigida passou isoladamente. O resultado integral anterior não constitui aprovação da árvore atual.
