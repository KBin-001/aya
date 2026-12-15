# Installs the promoted mattpocock/skills set (engineering + productivity, 25 skills)
# into the DSH and Codex skill directories. Safe to re-run: it is idempotent.
#
# Kept strictly ASCII: Windows PowerShell 5.1 reads .ps1 as ANSI when there is no BOM.
#
# Usage:  & "<this folder>\install-mp-skills.ps1"
# Needs write access outside the workspace (~/.dsh/skills, ~/.codex/skills).

$ErrorActionPreference = "Stop"

$here       = $PSScriptRoot
$repoSrc    = Join-Path $here "source\skills"
$backupRoot = Join-Path $here "backup"
$log        = Join-Path $here "install-log.txt"
$stamp      = "mattpocock/skills @ 3cca18b (2026-09-04)"

if (-not (Test-Path (Join-Path $repoSrc "engineering\tdd\SKILL.md"))) {
  throw "Source skills not found under $repoSrc. Re-download mattpocock/skills into 'source' first."
}

$engineering = @(
  "ask-matt","code-review","codebase-design","diagnosing-bugs","domain-modeling",
  "grill-with-docs","implement","improve-codebase-architecture","prototype","research",
  "resolving-merge-conflicts","setup-matt-pocock-skills","tdd","to-spec","to-tickets",
  "triage","wayfinder","wizard"
)
$productivity = @(
  "grill-me","grilling","handoff","teach","to-questionnaire","wait-what","writing-for-agents"
)

$plan = @()
foreach ($n in $engineering)  { $plan += [pscustomobject]@{ Bucket="engineering";  Name=$n } }
foreach ($n in $productivity) { $plan += [pscustomobject]@{ Bucket="productivity"; Name=$n } }

$targets = @(
  [pscustomobject]@{ Id="DSH";   Path=(Join-Path $env:USERPROFILE ".dsh\skills") },
  [pscustomobject]@{ Id="CODEX"; Path=(Join-Path $env:USERPROFILE ".codex\skills") }
)

function Log($msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $msg
  Write-Host $line
  Add-Content -Path $log -Value $line -Encoding UTF8
}

if (Test-Path $log) { Remove-Item $log -Force }
Log "SOURCE: $repoSrc  ($stamp)"
Log "PLAN: $($plan.Count) promoted skills x $($targets.Count) targets"
Log ""

# ------------------------------------------- 1. free the name 'tdd' (once only)
$note = " (Renamed from 'tdd' to 'tdd-rules' to avoid clashing with the tdd workflow skill from mattpocock/skills; this one is the standalone rules-reference library.)"
foreach ($t in $targets) {
  $tdd   = Join-Path $t.Path "tdd"
  $rules = Join-Path $t.Path "tdd-rules"

  if (Test-Path $rules) {
    Log "MIGRATE $($t.Id): 'tdd-rules' already present, skipping backup+rename"
    continue
  }
  if (-not (Test-Path $tdd)) {
    Log "MIGRATE $($t.Id): no pre-existing 'tdd' dir, nothing to rename"
    continue
  }

  # 1a. back up the pre-existing (community) tdd before touching it
  $dest = Join-Path $backupRoot ("tdd-{0}" -f $t.Id.ToLower())
  if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  Copy-Item -Path (Join-Path $tdd "*") -Destination $dest -Recurse -Force
  Log "BACKUP  $($t.Id): tdd ($((Get-ChildItem $dest -Recurse -File -Force).Count) files) -> $dest"

  # 1b. rename in place, then rewrite the frontmatter name + disambiguation note
  Move-Item -Path $tdd -Destination $rules
  $skillMd = Join-Path $rules "SKILL.md"
  $raw = Get-Content $skillMd -Raw
  $patched = [regex]::Replace($raw, "(?m)^name:\s*tdd\s*$", "name: tdd-rules", 1)
  if ($patched -eq $raw) { throw "Failed to patch name: in $skillMd" }
  if ($patched -notmatch [regex]::Escape($note)) {
    $patched = [regex]::Replace($patched, "(?m)^(description:.*)(\r?\n---)", {
      param($m) $m.Groups[1].Value + $note + $m.Groups[2].Value
    }, 1)
  }
  # Write without a BOM: PowerShell 5.1's UTF8 encoding adds one, which would
  # make the file start with U+FEFF instead of '---'.
  [System.IO.File]::WriteAllText($skillMd, $patched, (New-Object System.Text.UTF8Encoding($false)))
  Log "RENAME  $($t.Id): tdd -> tdd-rules (frontmatter name patched)"
}
Log ""

# ----------------------------------------------------------- 2. install 25
foreach ($t in $targets) {
  if (-not (Test-Path $t.Path)) { New-Item -ItemType Directory -Force -Path $t.Path | Out-Null }
  $ok = 0; $fail = @()
  foreach ($p in $plan) {
    $src = Join-Path (Join-Path $repoSrc $p.Bucket) $p.Name
    $dst = Join-Path $t.Path $p.Name
    try {
      if (-not (Test-Path (Join-Path $src "SKILL.md"))) { throw "source SKILL.md missing" }
      if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
      Copy-Item -Path $src -Destination $dst -Recurse -Force
      if (-not (Test-Path (Join-Path $dst "SKILL.md"))) { throw "copy incomplete" }
      $ok++
    } catch {
      $fail += "$($p.Name): $($_.Exception.Message)"
    }
  }
  Log "INSTALL $($t.Id): $ok/$($plan.Count) copied to $($t.Path)"
  foreach ($f in $fail) { Log "        FAIL $f" }
}
Log ""

# --------------------------------------------------------------- 3. verify
foreach ($t in $targets) {
  Log "VERIFY  $($t.Id) ($($t.Path))"
  $bad = 0
  foreach ($p in $plan) {
    $skillMd = Join-Path (Join-Path $t.Path $p.Name) "SKILL.md"
    if (-not (Test-Path $skillMd)) { Log "        MISSING $($p.Name)"; $bad++; continue }
    # Check the BOM on raw bytes: in PS 5.1, "<text>".StartsWith([string][char]0xFEFF)
    # returns True for everything (the binder coerces the argument to ""), so the
    # string API cannot be trusted here.
    $bytes = [System.IO.File]::ReadAllBytes($skillMd)
    if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
      Log "        BOM in $($p.Name)"; $bad++
    }
    $raw = Get-Content $skillMd -Raw
    $m = [regex]::Match($raw, "(?m)^name:\s*(.+?)\s*$")
    if (-not $m.Success)                { Log "        NO-NAME $($p.Name)"; $bad++; continue }
    if ($m.Groups[1].Value -ne $p.Name) { Log "        NAME-MISMATCH dir=$($p.Name) frontmatter=$($m.Groups[1].Value)"; $bad++ }
  }
  $rulesMd = Join-Path $t.Path "tdd-rules\SKILL.md"
  if (Test-Path $rulesMd) {
    $rn = [regex]::Match((Get-Content $rulesMd -Raw), "(?m)^name:\s*(.+?)\s*$").Groups[1].Value
    if ($rn -ne "tdd-rules") { Log "        BAD tdd-rules frontmatter name=$rn"; $bad++ }
    else { Log "        tdd-rules frontmatter OK" }
  } else {
    Log "        WARNING tdd-rules missing"; $bad++
  }
  Log "        result: $(if ($bad -eq 0) { 'ALL CHECKS PASSED' } else { "$bad problem(s)" })"
  Log "        total skill dirs now: $((Get-ChildItem $t.Path -Directory -Force).Count)"
}
Log ""
Log "DONE"
