# mattpocock/skills install manifest

## Source

| | |
|---|---|
| Repo | https://github.com/mattpocock/skills |
| Commit | `3cca18b368ae95cdbdebbff572ccafa662551015` (main, 2026-09-04) |
| Commit msg | Merge pull request #1025 from mattpocock/chore/link-skills-exclude-misc |
| Downloaded | via node `fetch` from `codeload.github.com` (git/curl TLS is broken on this box: schannel `SEC_E_NO_CREDENTIALS`) |
| Local copy | `source/` (full repo checkout of that commit) |

## Targets

| Agent | Skill dir | Installed |
|---|---|---|
| DSH | `C:\Users\PC\.dsh\skills` | 25 |
| Codex | `C:\Users\PC\.codex\skills` | 25 |

Scope = the **promoted** set (`skills/engineering` + `skills/productivity`), which is exactly what
the official Claude Code plugin ships. Not installed: `skills/misc` (4), `skills/in-progress` (8),
`skills/deprecated`.

## What went in

### Model-invoked (11) — the agent can reach for these on its own

`code-review`, `codebase-design`, `diagnosing-bugs`, `domain-modeling`, `grilling`, `prototype`,
`research`, `resolving-merge-conflicts`, `tdd`, `wizard`, `writing-for-agents`

### User-invoked (14) — only you can trigger these, by name

`ask-matt`, `grill-with-docs`, `grill-me`, `handoff`, `implement`,
`improve-codebase-architecture`, `setup-matt-pocock-skills`, `teach`, `to-questionnaire`,
`to-spec`, `to-tickets`, `triage`, `wait-what`, `wayfinder`

These 14 carry `disable-model-invocation: true`. **DSH honours that natively** (its loader parses
`disable-model-invocation` and `user-invocable` and marks the skill `modelInvocable: false`), so
they stay out of the model's catalog and appear in the composer / skill picker for you to invoke.
Codex gets the same signal from the `agents/openai.yaml` in each skill folder
(`policy.allow_implicit_invocation: false`), which rode along with the copy.

## The `tdd` name clash

Both agents already had a *different* `tdd` — a standalone "Community" rules library (42 rules,
45 reference files), not Matt's workflow skill. Matt's `implement` and `ask-matt` drive `/tdd`
directly, so Matt's version takes the name:

- `tdd` is now **Matt's** red-green-refactor workflow skill.
- The old community skill was renamed to **`tdd-rules`** (folder + frontmatter `name`, plus a
  disambiguation note appended to its `description`). All 45 non-`SKILL.md` files are byte-identical
  to the pre-install version.
- Pre-change copies are kept in `backup/tdd-dsh` and `backup/tdd-codex`.

## Also refreshed

Codex already had 6 of Matt's skills from an earlier install. All were overwritten with the current
commit, which updated 3 stale ones: `to-spec`, `to-tickets` (old wording/em-dashes) and `tdd`.

## Next step

Run **once per repo** before using the engineering skills:

```
setup-matt-pocock-skills
```

It asks which issue tracker you use (GitHub / Linear / local markdown), your triage label
vocabulary, and where docs such as `CONTEXT.md` and ADRs should live. `/triage` depends on it.

## Updating later

```powershell
# 1. re-download the repo into source/ (replace the existing tree)
# 2. re-run the installer -- it is idempotent, and skips the tdd-rules migration
& "D:\桌面\AYA\aya\.mattpocock-skills\install-mp-skills.ps1"
```

The installer needs write access outside the workspace, so it must run with the sandbox widened
(`danger-full-access` in DSH terms). It writes a fresh `install-log.txt` on every run.

## Rolling back

- **Just the rename:** move `tdd-rules` back to `tdd` in a target dir, restore `SKILL.md` from
  `backup/`, and re-strip the added sentence from `description`.
- **The whole install:** delete the 25 skill folders listed above from `~/.dsh/skills` and
  `~/.codex/skills`, then restore `tdd` from `backup/`. Nothing else in either skill dir was touched.
