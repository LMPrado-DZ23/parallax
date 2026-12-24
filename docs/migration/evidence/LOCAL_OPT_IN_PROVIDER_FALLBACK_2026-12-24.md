# Opt-in provider fallback

Local branch codex/v41-parallax-integration, base 3640cb7. No remote push.

- Added a desktop policy control with native confirmation. Default is one destination.
- Non-streaming chat requests may retry compatible configured models on transient network errors or 429/502/503/504. Other protocol endpoints and streaming remain outside this fallback implementation.
- Focused routing/proxy tests: 40 passed, exit 0 after final adjustments. Previous full provider suite: 365 passed, 2 skipped, exit 0 before those final adjustments.
- Typecheck, lint and diff check passed before final Python-only adjustments.
- Real provider interoperation, streaming fallback, and independent review remain unverified. No paid calls made.
