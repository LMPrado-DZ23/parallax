# G00 checkout snapshot — 2026-12-22

Read-only local evidence for the three source repositories and the Parallax integration target. This snapshot does not close G00 or promote matrix statuses.

| Role | Local checkout | Branch | HEAD | HEAD tree | `git status --porcelain` |
|---|---|---|---|---|---:|
| Target/worktree | `work/parallax-unification` | `codex/v41-parallax-integration` | `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7` | `aea5f8f1346e38fef13bcea7fff4e93a7c82d094` | 370 lines |
| Parallax clean baseline | `work/source-parallax-main-clean` | detached | `531cbf335d30c52bcfa5a916e218dae119d68a97` | `80e56f7e6a0f3908b5be872d98eceedb1f77e2fa` | 0 |
| DZ23 source | `work/source-dz23-current` | `main` | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | `e57af3118057abea5895ce2ba11c075d3fc31009` | 0 |
| AI Bridge source | `work/source-ai-bridge-current` | `main` | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | `7bb64cbe8cd5fc94992ae0b141ad96cf35c10216` | 0 |

Commands executed from `C:\Users\lmpra\Documents\Codex\2026-12-09\pre`:

```powershell
$names='parallax-unification','source-parallax-main-clean','source-dz23-current','source-ai-bridge-current'
foreach($name in $names){
  $p=Join-Path (Get-Location) (Join-Path 'work' $name)
  git -C $p branch --show-current
  git -C $p rev-parse HEAD
  git -C $p rev-parse 'HEAD^{tree}'
  git -C $p status --porcelain=v1
}
```

Result: all three source checkouts are clean at the listed snapshots; the target checkout contains 370 staged/unstaged/untracked status lines and was not modified by this inventory command. The clean Parallax snapshot is detached. The separately observed `source-dz23-baseline-02` and `source-ai-bridge-baseline-02` checkouts resolve to the same SHAs/tree state as their `*-current` counterparts; no claim is made here that these snapshots are current with upstream because no fetch was performed.

Remaining G00 work: inventory source functions and artifacts; compare each to target implementation and regression evidence; capture relevant local environment/tool versions and binary identities; reconcile all 132 matrix requirements to atomic rows; obtain a genuinely independent review; freeze and approve the ledger. Thus G00 remains `NOT_VERIFIED` and no functional percent/ETA is inferred from this checkout snapshot.
