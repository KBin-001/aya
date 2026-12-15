# Skills install manifest: ponytail + mattpocock/skills

> **怎么用这些技能** → [`SKILLS-USAGE.md`](./SKILLS-USAGE.md)

Installed into **DSH only** (`C:\Users\PC\.dsh\skills`). Codex was deliberately left
untouched this round (the earlier mattpocock install had written both).

## Source

| Repo | Commit | Date | Version |
|---|---|---|---|
| https://github.com/DietrichGebert/ponytail | `e3ba2aa6f1e6f0bc4d69eb09c9f0d0a93af56156` | 2026-09-14 | v4.10.0 |
| https://github.com/mattpocock/skills | `c55ee46073ed923f86ce59a5eb3b6d895095d1b7` | 2026-09-18 | plugin 1.2.3 |

Downloaded via `node fetch` from `codeload.github.com` (`download.mjs`), extracted with
`bsdtar`. git/curl TLS is still broken on this box (schannel
`SEC_E_NO_CREDENTIALS`), so plain `git clone` does not work; `raw.githubusercontent.com`
also reset connections intermittently. Staging tree: `ponytail/`, `mattpocock-skills/`.

## What actually went in

### ponytail - 6 skills, all newly installed

`ponytail`, `ponytail-audit`, `ponytail-debt`, `ponytail-gain`, `ponytail-help`,
`ponytail-review`

Each is a single `SKILL.md`, **all model-invocable** (upstream sets no
`disable-model-invocation`), so all 6 appear in the agent's skill catalog.

### mattpocock/skills - 25 skills, already current

The promoted set (`skills/engineering` + `skills/productivity`), which is exactly what
`.claude-plugin/plugin.json` ships: 11 model-invoked, 14 user-invoked
(`disable-model-invocation: true`).

**No bytes changed.** The previous install recorded commit `3cca18b`; comparing the
installed trees against the current `main` (`c55ee46`) showed all 25 skills
byte-identical. Between those commits only repo-level files moved (README, PR template,
CHANGELOG), so the installer reported `25 already current` and touched nothing.
The recorded commit in the older manifest was simply behind the content it installed.

The installer is idempotent by tree hash: it skips any skill whose contents already
match, and backs up anything it does overwrite.

## Deliberately not installed

- `skills/misc` (4: `git-guardrails-claude-code`, `migrate-to-shoehorn`,
  `scaffold-exercises`, `setup-pre-commit`) - upstream keeps these unpromoted.
- `skills/in-progress` (9: `claude-handoff`, `implement-spec`, `loop-me`, `pr`, `retro`,
  `setup-ts-deep-modules`, `writing-beats`, `writing-fragments`, `writing-shape`) -
  beta, not in the plugin. Upstream's own `scripts/link-skills.sh` *does* link these.
- `skills/deprecated` - empty/retired.
- ponytail's non-skill surface: `hooks/` (Claude Code / Codex lifecycle hooks),
  `commands/*.toml` (Gemini), `.opencode/`, `ponytail-mcp/`, `.cursor/`, `.windsurf/`,
  `.kiro/`, `.qoder/`, `.clinerules/`, `.github/copilot-instructions.md`, and the
  repo-root `AGENTS.md` rule. DSH has no equivalent hook layer, so these have no
  DSH install path.

## Behaviour differences to know about in DSH

ponytail is upstream-designed as a **plugin with hooks**: in Claude Code it auto-activates
at session start and exposes `/ponytail`, `/ponytail-review`, ... slash commands.

In DSH only the `skills/*/SKILL.md` layer exists, so:

- **No auto-activation.** Nothing turns ponytail on at session start. It activates when
  the model picks the `ponytail` skill (its description fires on essentially any coding
  task, so this is broad by design), or when you ask for it by name / say
  "be lazy", "yagni", "simplest solution".
- **No slash commands.** `/ponytail` etc. are not wired up; trigger the skills by name.
- **No levels persistence or statusline.** `PONYTAIL_DEFAULT_MODE` and
  `~/.config/ponytail/config.json` are read by the hook layer, not by the skills, so they
  do nothing here. Say "lite"/"ultra"/"stop ponytail" in the prompt instead.
- The `ponytail:` comment convention and `ponytail-debt` ledger still work, they are
  pure prose instructions.

If you want ponytail globally active in DSH rather than merely available, add its rule to
the DSH agent instructions, which is a separate change from installing the skills.

## Verify

```powershell
# per-skill diff against the staged sources (expect NEW 0 / CHANGED 0 / SAME 31)
& "D:\桌面\AYA\aya\.skills-install\compare-skills.ps1"

# structural check across every skill dir in the target
Get-ChildItem "$env:USERPROFILE\.dsh\skills" -Directory | Measure-Object   # 89
```

Results of this run: `6 installed, 25 already current, 0 failed`; all 31 skills match
their sources byte-for-byte; all 89 dirs in `~/.dsh/skills` have a `SKILL.md` whose
frontmatter `name` matches the folder name, with no BOM.

## The `tdd` name clash (pre-existing, untouched)

Both `tdd` (Matt's red-green-refactor workflow) and `tdd-rules` (the standalone community
rules library, renamed during the earlier install) coexist. Verified intact after this
install.

## Updating later

```powershell
# 1. bump the sha in .skills-install/download.mjs, then:
node .skills-install\download.mjs
foreach ($n in @('ponytail','mattpocock-skills')) {
  Remove-Item ".skills-install\$n" -Recurse -Force
  New-Item -ItemType Directory ".skills-install\$n" | Out-Null
  tar -xzf ".skills-install\$n.tar.gz" -C ".skills-install\$n" --strip-components=1
}
# 2. re-run the installer (idempotent, skips unchanged skills, backs up the rest)
& "D:\桌面\AYA\aya\.skills-install\install-dsh-skills.ps1"
```

The installer writes outside the workspace, so it must run with the DSH sandbox widened
(`danger-full-access`). Each run rewrites `.skills-install/install-log.txt` and timestamps
its backups under `backup/`.

## Known quirks

- `mattpocock-skills/AGENTS.md` is a **symlink** to `CLAUDE.md` in the repo. Windows
  `bsdtar` cannot create it without privilege, so extraction logs
  `AGENTS.md: Can't create ...` and exits 1. Harmless: it is repo-root metadata, not part
  of any skill, and is not installed. `CLAUDE.md` itself extracts fine.
- The workspace folder name (`D:\桌面\AYA\aya`) is non-ASCII, so `bsdtar` mangles the path
  in its own error text. Cosmetic only.
- **The staging trees under `ponytail/` and `mattpocock-skills/` contain `AGENTS.md` /
  `CLAUDE.md`, which DSH auto-loads as scoped instructions** for work under those paths
  (ponytail's file asserts a "lazy senior developer" persona; the mattpocock one carries
  that repo's authoring rules, including a repo-wide em-dash ban). Scope is limited to
  those subtrees, but the effect is real. Delete the extracted trees to remove it; the
  `.tar.gz` files plus `download.mjs` are enough to restore them.

## Layout

| Path | What |
|---|---|
| `INSTALL.md` | this manifest |
| `SKILLS-USAGE.md` | how to actually use the installed skills |
| `download.mjs` | fetches the pinned tarballs (`node download.mjs`) |
| `install-dsh-skills.ps1` | idempotent installer |
| `compare-skills.ps1` | per-skill diff: installed vs staged sources |
| `install-log.txt` | log of the last installer run |
| `backup/<timestamp>/` | anything an installer run overwrote |
| `tools/` | `asar-index.mjs` / `extract-asar.mjs`, for reading files out of DSH's `app.asar` |
| `refs/` | DSH skill-system internals extracted from `app.asar`: how skills are discovered, invoked, and rendered |

## Rolling back

ponytail was a fresh install, so rollback is a plain delete:

```powershell
Remove-Item "$env:USERPROFILE\.dsh\skills\ponytail*" -Recurse -Force
```

mattpocock was not modified by this run, so there is nothing to roll back for it. Anything
a future run overwrites sits under `.skills-install/backup/<timestamp>/<name>/`.
