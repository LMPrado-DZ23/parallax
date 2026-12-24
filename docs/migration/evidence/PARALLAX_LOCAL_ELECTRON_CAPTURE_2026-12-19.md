# Parallax — Electron local source smoke capture (2026-12-19)

- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch/SHA: `codex/v41-parallax-integration` / `8d431417d46bc350cce8addaf9552b6593a90d49` (source HEAD; local changes uncommitted).
- Built app entrypoint: checkout `dist/main/index.js`, produced by the successful local `npm run build`.
- Command: `& .\node_modules\.bin\electron.cmd .` with `PARALLAX_USER_DATA=<unique %TEMP% folder>`, `PARALLAX_CAPTURE=<unique %TEMP% PNG>`, `PARALLAX_CAPTURE_DELAY=8000`, `DZ23_ALLOW_PAID=false`.
- Exit code: 0. Electron's capture-and-quit path saved a 1360x854 screenshot and exited. User data is isolated under `%TEMP%`; no installed app was used or replaced. No provider request was sent.
- Screenshot: `PARALLAX_LOCAL_ELECTRON_CAPTURE_2026-12-19.png`, SHA-256 `ABD4E8A31317F6DE4AF3809D63796B5D902B3B3081DB76DF92814C6ADD90514C`.
- Observation: renderer loaded and showed Parallax home with the project-missions navigation entry. This proves only a local process/window/render smoke for the home screen. It does not prove interaction with the missions screen, settings flows, visual/accessibility acceptance, live authentication, or installed/packaged behavior. No matrix ID promoted by this capture.
