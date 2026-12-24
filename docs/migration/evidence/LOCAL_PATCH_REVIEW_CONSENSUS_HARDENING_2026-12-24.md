# Correções após revisão adversarial

Branch codex/v41-parallax-integration, base HEAD
3640cb79279ed3df5d8c4b283dec8e8bee0d0b19. Alterações locais, sem commit.

## Achados e decisões

- A reserva em CliPatchPreparations já serializava aprovações concorrentes.
  O teste existente reproduz duas chamadas e garante uma única confirmação e
  emissão. Nenhuma alteração foi necessária para esse achado.
- O budget agregado de leitura agora é passado como limite restante antes de
  abrir cada arquivo. O parser também limita conteúdo proposto por arquivo
  e no total.
- A leitura Linux mantém descritores de diretórios e abre componentes com
  O_NOFOLLOW. Windows usa o prebuild N-API de ABI 2. Outros sistemas falham
  fechados para a preparação desse patch.
- A síntese de pareceres agora retorna unverified para votos favoráveis,
  pois o serviço local não autentica a origem nem a independência dos nomes.
  Divergência, reprovação, abstenção e bloqueadores continuam explícitos.
  A UI diz que não executa revisores e não verifica linhas.

## Evidências

- Testes focados desktop de patch e painel: 33 aprovados, exit 0.
- Suíte desktop: 82 arquivos, 718 aprovados, 2 ignorados, exit 0.
- Suíte provider bridge após mudanças anteriores: 459 aprovados, 2 ignorados,
  exit 0. Os testes focados de consenso após a correção final: 39 aprovados.
- Typecheck, lint e git diff --check: exit 0.
- Revisor independente confirmou não encontrar blocker nas correções focadas.
  Não executou build ou suíte geral. Teste Windows do limite agregado em
  fronteira exata e teste do caminho Linux por handles continuam pendentes.

## Limites

Não houve teste de integração com provedor pago, build MSVC do CI, instalador
final ou homologação. Independência real de provedores/agentes não é provada
pela síntese JSON. O denominador funcional G00 continua não reconciliado.
Sem commit, push, publicação ou deploy.
