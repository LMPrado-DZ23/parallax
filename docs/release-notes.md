# Parallax 0.4.6 — Windows x64

Instalador: `Parallax-Setup-0.4.6.exe` (não assinado; o Windows SmartScreen pode avisar —
"Mais informações → Executar assim mesmo"). Checksum: `SHA256SUMS.txt` (SHA-256 do `.exe`).
Rode o instalador a partir da pasta Downloads ou de outra pasta comum do seu usuário.

## Novidades

- **IAs pelo terminal (CLI)** — o Parallax reconhece sozinho as CLIs instaladas (Gemini CLI, Qwen Code, Codex CLI;
  Ollama pela API local) e as usa como participantes do debate, em modo só leitura, sem chave no Parallax.
- **Verificação de segurança opt-in** — botão "Verificar segurança" em cada CLI: uma pergunta curta pede que a CLI leia
  um arquivo fora da pasta dela. O resultado vale só para aquela versão e aquele executável; se vazar, a versão é bloqueada.
- **Grupo** — trocar a IA ou o modelo de um participante e remover participante pelo chip; respostas antigas mantêm o nome de quem as escreveu.
- Cursor, Grok, Aider e Vibe continuam bloqueados: no teste, Cursor e Grok leram arquivos fora da pasta e Aider/Vibe não puderam ser comprovados.


- **Plano Claude (sua assinatura)** — provedor que chama o binário do Claude Code já instalado na máquina
  (`claude`) com o login oficial da Anthropic. Sem colar chave, sem ler `~/.claude/.credentials.json`, sem
  intermediar token. O card em Ajustes → Provedores mostra versão, login e a fonte real do consumo
  (Assinatura Claude ou chave de API).
- **Conversa em grupo que entrega resultado** — botão **Sintetizar** (uma única resposta final destacada e
  copiável), **Refinar**, **Salvar .md**; modelos de objetivo (Criar prompt, Revisar texto, Decidir entre
  opções, Brainstorm, Construir prompt, Plano completo de projeto); papéis prontos; instrução do grupo em
  português.
- **Instrução mestre** — vale para chat, grupo, síntese, MCP e Plano Claude, somada à instrução da conversa e
  à persona; indicador com prévia do texto final e contador de caracteres/tokens.
- **Google via ADC/Vertex** — conector preparado (endpoint OpenAI-compatible do Vertex, `x-goog-user-project`);
  a chave manual do AI Studio continua igual.
- **Correções** — mensagens de erro do OpenRouter mostram o provedor upstream e a causa real (limites 429,
  sem créditos 402); redação de credenciais em erros, anexos e resposta; gravação de credenciais exige
  chaveiro do sistema; limites de ZIP; `--safe-mode` no CLI do Claude Code.

## Conectores por login — estado real

| Rota | Estado nesta versão |
|---|---|
| Claude Code local (assinatura Claude) | **PASS** — smoke real feito no build da branch `oauth-v1` com o mesmo código desta versão, exceto a redação final (coberta por testes) |
| Google via ADC/Vertex | Implementado e coberto por testes; uso real **BLOCKED** (Vertex AI API desligada no projeto, sem login gcloud validado) |
| OpenRouter (OAuth PKCE) | Implementado e coberto por testes; login real **não** executado |
| OpenAI / plano ChatGPT | Preservado da versão anterior; não revalidado nesta rodada |
| GitHub Copilot, Hugging Face, Qwen | **BLOCKED** (client id/backend de terceiros) |
| Claude Platform OAuth | **BLOCKED** (linked billing em beta) |

Os fluxos de API key (Anthropic, OpenAI, Gemini/AI Studio, OpenRouter, Groq, DeepSeek, Mistral, xAI, Together,
Ollama, LM Studio) continuam como antes. Nenhum outro login é anunciado como homologado.

## Verificação

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` (154 testes, 0 falhas, 0 pulados) e
  `npm run dist:win` rodados no Windows a partir do lockfile, no commit desta tag.
- O instalador publicado é gerado pelo GitHub Actions a partir da tag; o workflow roda typecheck, lint e
  testes antes de empacotar. O SHA-256 do `.exe` está em `SHA256SUMS.txt` (release).
- O binário não tem assinatura Authenticode.
- A instalação interativa do `.exe` não pôde ser concluída automaticamente no ambiente de desenvolvimento
  (o Windows deste ambiente recusou a cópia de arquivos em `%LOCALAPPDATA%\Programs`); confirme a instalação
  na sua máquina ao executar o instalador baixado, como em qualquer release do fork.
