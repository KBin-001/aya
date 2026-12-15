# Installs staged skills into a DSH skills directory.
#
# Sources (staged by download.mjs + bsdtar, see INSTALL.md):
#   - DietrichGebert/ponytail   -> skills/*            (6 skills)
#   - mattpocock/skills         -> skills/{engineering,productivity}/*  (25 promoted skills)
#
# Safe to re-run: idempotent. A skill whose tree already matches byte-for-byte is
# left untouched. Anything it does overwrite is first backed up under backup/.
# ASCII only (Windows PowerShell 5.1 reads .ps1 as ANSI when there is no BOM).
#
# Usage: & "<this folder>\install-dsh-skills.ps1"
# Needs write access outside the workspace (~/.dsh/skills).

param(
  [string]$TargetDir = (Join-Path $env:USERPROFILE ".dsh\skills"),
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$here       = $PSScriptRoot
$backupRoot = Join-Path $here "backup"
$stamp      = "{0:yyyy-MM-dd-HHmmss}" -f (Get-Date)
$backupDir  = Join-Path $backupRoot $stamp
$log        = Join-Path $here "install-log.txt"

function Log($msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $msg
  Write-Host $line
  Add-Content -Path $log -Value $line -Encoding UTF8
}

function Get-TreeHash($dir) {
  if (-not (Test-Path $dir)) { return $null }
  $files = Get-ChildItem $dir -Recurse -File -Force | Sort-Object FullName
  $parts = foreach ($f in $files) {
    $rel = $f.FullName.Substring($dir.Length).TrimStart('\', '/').Replace('\', '/')
    "$rel|$((Get-FileHash $f.FullName -Algorithm SHA256).Hash)"
  }
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $bytes = [System.Text.Encoding]::UTF8.GetBytes(($parts -join "`n"))
  ([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '')
}

# ------------------------------------------------------------------ build plan
$ponySrc = Join-Path $here "ponytail\skills"
$mpSrc   = Join-Path $here "mattpocock-skills\skills"

if (-not (Test-Path (Join-Path $ponySrc "ponytail\SKILL.md"))) {
  throw "ponytail source missing at $ponySrc. Re-run download.mjs and extract first."
}
if (-not (Test-Path (Join-Path $mpSrc "engineering\tdd\SKILL.md"))) {
  throw "mattpocock source missing at $mpSrc. Re-run download.mjs and extract first."
}

$plan = @()
foreach ($d in (Get-ChildItem $ponySrc -Directory)) {
  $plan += [pscustomobject]@{ Source = "ponytail"; Name = $d.Name; Src = $d.FullName }
}
foreach ($b in @("engineering", "productivity")) {
  foreach ($d in (Get-ChildItem (Join-Path $mpSrc $b) -Directory)) {
    $plan += [pscustomobject]@{ Source = "mattpocock/$b"; Name = $d.Name; Src = $d.FullName }
  }
}

if (Test-Path $log) { Remove-Item $log -Force }
Log "TARGET : $TargetDir"
Log "PLAN   : $($plan.Count) skills"
Log ""

if (-not (Test-Path $TargetDir)) { New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null }

# ------------------------------------------------------------------- install
$installed = 0; $skipped = 0; $backedUp = 0; $fail = @()

foreach ($p in $plan) {
  $src = $p.Src
  $dst = Join-Path $TargetDir $p.Name
  try {
    if (-not (Test-Path (Join-Path $src "SKILL.md"))) { throw "source SKILL.md missing" }

    if ((Test-Path $dst) -and -not $Force) {
      if ((Get-TreeHash $src) -eq (Get-TreeHash $dst)) {
        $skipped++
        continue
      }
    }

    # back up whatever we are about to replace
    if (Test-Path $dst) {
      New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
      $bk = Join-Path $backupDir $p.Name
      Copy-Item -Path $dst -Destination $bk -Recurse -Force
      $backedUp++
      Log "BACKUP  $($p.Name) -> $bk"
      Remove-Item $dst -Recurse -Force
    }

    Copy-Item -Path $src -Destination $dst -Recurse -Force
    if (-not (Test-Path (Join-Path $dst "SKILL.md"))) { throw "copy incomplete" }
    $installed++
    Log "INSTALL $($p.Name)  [$($p.Source)]"
  } catch {
    $fail += "$($p.Name): $($_.Exception.Message)"
    Log "FAIL    $($p.Name): $($_.Exception.Message)"
  }
}

Log ""
Log "RESULT : $installed installed, $skipped already current, $backedUp backed up, $($fail.Count) failed"
if ($backedUp -gt 0) { Log "BACKUPS: $backupDir" }

# --------------------------------------------------------------------- verify
Log ""
Log "VERIFY : $TargetDir"
$bad = 0
foreach ($p in ($plan | Sort-Object Name)) {
  $skillMd = Join-Path (Join-Path $TargetDir $p.Name) "SKILL.md"
  if (-not (Test-Path $skillMd)) { Log "  MISSING      $($p.Name)"; $bad++; continue }

  $bytes = [System.IO.File]::ReadAllBytes($skillMd)
  if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
    Log "  BOM          $($p.Name)"; $bad++
  }

  $raw = Get-Content $skillMd -Raw
  # frontmatter must open the file, and name: must match the folder name
  if ($raw -notmatch "^\s*---\r?\n") { Log "  NO-FRONTMATTER $($p.Name)"; $bad++ }
  $m = [regex]::Match($raw, "(?m)^name:\s*(.+?)\s*$")
  if (-not $m.Success) { Log "  NO-NAME      $($p.Name)"; $bad++; continue }
  if ($m.Groups[1].Value -ne $p.Name) { Log "  NAME-MISMATCH dir=$($p.Name) frontmatter=$($m.Groups[1].Value)"; $bad++ }
}
Log "  result: $(if ($bad -eq 0) { 'ALL CHECKS PASSED' } else { "$bad problem(s)" })"
Log "  total skill dirs in target: $((Get-ChildItem $TargetDir -Directory -Force).Count)"
Log ""
Log "DONE"
