# Local Docker prerequisites for ACP — 2026-12-19

## Read-only observations

- `Get-Command docker.exe` resolved `C:\Program Files\Docker\Docker\resources\bin\docker.exe`.
- `docker version --format '{{.Client.Version}}'` returned `29.10.2`, exit 0.
- `docker context show` returned `desktop-linux`, exit 0.
- `docker info --format '{{.ServerVersion}}|{{.OSType}}|{{.OperatingSystem}}'` returned `29.10.2|linux|Docker Desktop`, exit 0.
- `docker image ls --no-trunc --format '{{.Repository}}:{{.Tag}}|{{.ID}}' | Select-String -Pattern 'acp|agent|parallax' -CaseSensitive:$false | Select-Object -First 30` showed three `dz23/parallax-egress-proxy` images and no ACP/agent image in those matching results.

## Interpretation

- Local Docker Engine access is available. This verifies a prerequisite only; it does not prove Parallax can safely launch an ACP agent image, broker the workspace, enforce policy, cancel, clean up, or recover a mission.
- The proxy images are not ACP agent runtimes. No image was pulled, built, started, removed, or modified, and no CLI/provider call was made.
- A real ACP mission remains unverified until a fixed, owner-approved agent image/profile is available, verified and executed through the Parallax mission route under the required permission, workspace, staging and cleanup checks.
- No matrix row promoted; the V4.1 matrix is still 131/131 `NOT_VERIFIED`. No commit, push or remote CI.
