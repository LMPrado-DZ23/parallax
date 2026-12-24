# V4.1 G10 — proveniência, licenças e SBOM — achados locais — 2026-12-19

## Fontes congeladas

- Parallax baseline `main` `531cbf335d30c52bcfa5a916e218dae119d68a97`: `LICENSE` e `package.json` declaram MIT. `LICENSE` contém copyright Parallax (Houchen181).
- DZ23 `main` `57233db61b4317b9678e217c326d8f7db9fbdb5f`: `LICENSE` e `NOTICE` presentes; pacote/runtime também inclui licença e NOTICE do projeto.
- AI Bridge `main` `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`: `git ls-files` não lista `LICENSE`, `COPYING`, `NOTICE` nem `pyproject.toml`. A revisão local confirmou que `README.md` termina com “Licença / MIT”, e uma leitura read-only do GitHub em `https://github.com/LMPrado-DZ23/ai-bridge` mostrou a mesma declaração para o mesmo SHA que `git ls-remote` retornou para `main`. Portanto, a licença **é declarada no README**, mas o repositório não inclui o arquivo de texto LICENSE nem SPDX metadata que ferramentas de identificação possam validar. Titularidade e suficiência para redistribuição continuam `NOT_VERIFIED`; não converter a declaração em parecer jurídico.

## Inconsistências do pacote integrado

- `integrations/agents-runtime/package.json` declara versão `4.4.1` e dependência runtime `google-auth-library` `11.4.0`.
- `integrations/agents-runtime/SBOM.spdx.json` declara pacote `@dz23/subagents-universal-mcp` versão `4.3.0` e comentário “no runtime or development npm dependencies”. Logo, não descreve fielmente a revisão integrada atual nem sua dependência direta.
- `integrations/provider-bridge` não contém SBOM local; o repositório-fonte AI Bridge também não apresenta arquivo de licença/NOTICE no snapshot analisado.
- O manifesto raiz do Parallax é MIT; isso não resolve por si só os termos ausentes da origem AI Bridge nem prova que o SBOM integrado cobre a distribuição.

## Decisão

- G10 permanece `NOT_VERIFIED`. Não declarar pacote redistribuível/compliant e não criar uma declaração de licença para a origem AI Bridge por inferência.
- A integração local autorizada segue preservada para desenvolvimento. Antes de distribuição, reconciliar a titularidade/termos da origem AI Bridge com autoridade verificável e gerar SBOM da revisão integrada a partir de manifests/lockfiles e componentes reais, incluindo sidecar/runtime.
- Não houve publicação, commit, alteração de license metadata ou download de dependências.
