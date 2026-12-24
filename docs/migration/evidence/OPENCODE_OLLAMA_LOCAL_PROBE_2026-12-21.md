# OpenCode + Ollama local probe — 2026-12-21

## Scope

Disposable local probe only. No external provider, paid call, project workspace access, Git write, or product acceptance claim.

## Environment

- OpenCode CLI: `1.19.6`.
- Ollama: `0.40.16`, listening on `127.0.0.1:11434`.
- Local candidate model: `ollama/qwen2.5-coder:3b`.
- Probe workspace: `pre/artifacts/opencode-ollama-isolation-proof-20261220/workspace`.
- OpenCode permissions set in V1 format: deny by default; allow read; deny bash, task, webfetch, websearch, and external-directory access; allow edit only for the probe's `result.txt`.

## Evidence

- A direct request to `GET http://127.0.0.1:11434/v1/models` listed the local model catalog.
- A direct `POST http://127.0.0.1:11434/v1/chat/completions` to `qwen2.5-coder:3b` returned exactly `LOCAL_OLLAMA_CHAT_PASS` (37 prompt tokens, 7 completion tokens).
- Initially, OpenCode reported `Provider not found: ollama`. The first disposable config mixed the V2 `providers` shape and V1 permissions; OpenCode 1.19.6 requires the V1 singular `provider` and `permission` shapes. After switching to V1 provider configuration (`@ai-sdk/openai-compatible`, loopback `/v1` URL, explicit model), `opencode models ollama` listed `ollama/qwen2.5-coder:3b` with exit `0`.
- The first `opencode run` attempt then returned `UnknownError` / `Unexpected server error. Check server logs for details.` (`err_01946bb9`) and created no file.
- A later minimal `opencode run --pure --format json --model ollama/qwen2.5-coder:3b 'Reply exactly LOCAL_OPENCODE_PASS'` emitted the requested text, then continued through repeated assistant/compaction cycles instead of exiting. It was interrupted with Ctrl+C after repeated cycles (exit `1`). No project files were touched, and OpenCode had no shell, web, task, or general edit permission in the disposable config.
- The OpenCode log records the run but does not provide a root-cause stack for the first generic server error. The model was not present in session creation metadata before the provider config was corrected.
- No OpenCode process remained after interruption. The Ollama server started for this probe was stopped after confirming PID 91672 still matched the tracked `ollama.exe serve` command.

## Result

`PARTIAL` for local connectivity and model response; `NOT_VERIFIED` for stable OpenCode agent completion. Direct Ollama chat works, and OpenCode can resolve the model when given the correct V1 provider shape. However, the CLI did not settle after its first correct response. This does not prove a defect in Parallax's ACP runtime, because the probe did not invoke the product runtime or its trusted Docker ACP composition.

No V4.1 matrix requirement is promoted by this probe. Overall matrix progress remains `0/132` verified (`0%`, 132 pending).

## Next diagnostic

Reproduce the repeated continuation with project instruction discovery disabled or an explicitly minimal agent configuration, using bounded execution, and capture a clean server log. Then try one ACP session under the runtime's trusted Docker profile if the required image/profile is available. Do not remove runtime Docker trust requirements or broaden filesystem permissions to make the probe pass.
