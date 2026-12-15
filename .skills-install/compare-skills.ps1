# Compares the skill folders currently installed in a target dir against the
# staged source folders, and reports new / changed / unchanged per skill.
# ASCII only (Windows PowerShell 5.1 reads .ps1 as ANSI without a BOM).
#
# Usage: & "<this folder>\compare-skills.ps1" [-TargetDir <path>]

param(
  [string]$TargetDir = (Join-Path $env:USERPROFILE ".dsh\skills")
)

$ErrorActionPreference = "Stop"
$here = $PSScriptRoot

function Get-TreeHash($dir) {
  if (-not (Test-Path $dir)) { return $null }
  $files = Get-ChildItem $dir -Recurse -File -Force | Sort-Object FullName
  $parts = foreach ($f in $files) {
    $rel = $f.FullName.Substring($dir.Length).TrimStart('\', '/').Replace('\', '/')
    $h = (Get-FileHash $f.FullName -Algorithm SHA256).Hash
    "$rel|$h"
  }
  $joined = ($parts -join "`n")
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($joined)
  return ([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '')
}

# ---------------------------------------------------------------- build plan
$plan = @()

foreach ($d in (Get-ChildItem (Join-Path $here "ponytail\skills") -Directory)) {
  $plan += [pscustomobject]@{ Source = "ponytail";          Name = $d.Name; Src = $d.FullName }
}
foreach ($b in @("engineering", "productivity")) {
  $bucketDir = Join-Path $here "mattpocock-skills\skills\$b"
  foreach ($d in (Get-ChildItem $bucketDir -Directory)) {
    $plan += [pscustomobject]@{ Source = "mattpocock/$b"; Name = $d.Name; Src = $d.FullName }
  }
}

Write-Host "Target: $TargetDir"
Write-Host "Plan:   $($plan.Count) skills ($(($plan | Where-Object Source -eq 'ponytail').Count) ponytail + $(($plan | Where-Object Source -ne 'ponytail').Count) mattpocock)"
Write-Host ""

$new = @(); $changed = @(); $same = @(); $missingSrc = @()

foreach ($p in $plan) {
  $srcSkillMd = Join-Path $p.Src "SKILL.md"
  if (-not (Test-Path $srcSkillMd)) { $missingSrc += $p.Name; continue }

  $dst = Join-Path $TargetDir $p.Name
  if (-not (Test-Path $dst)) { $new += $p.Name; continue }

  $a = Get-TreeHash $p.Src
  $b = Get-TreeHash $dst
  if ($a -eq $b) { $same += $p.Name } else { $changed += $p.Name }
}

Write-Host "NEW     ($($new.Count)): $(($new | Sort-Object) -join ', ')"
Write-Host "CHANGED ($($changed.Count)): $(($changed | Sort-Object) -join ', ')"
Write-Host "SAME    ($($same.Count)): $(($same | Sort-Object) -join ', ')"
if ($missingSrc.Count) { Write-Host "SRC-MISSING: $($missingSrc -join ', ')" }

# ------------------------------------------------- per-skill detail for changed
if ($changed.Count) {
  Write-Host ""
  Write-Host "--- detail for changed skills ---"
  foreach ($name in ($changed | Sort-Object)) {
    $p = $plan | Where-Object Name -eq $name | Select-Object -First 1
    $dst = Join-Path $TargetDir $name
    $srcFiles = Get-ChildItem $p.Src -Recurse -File -Force
    $dstFiles = Get-ChildItem $dst     -Recurse -File -Force
    $srcMap = @{}; foreach ($f in $srcFiles) { $srcMap[$f.FullName.Substring($p.Src.Length).TrimStart('\','/')] = (Get-FileHash $f.FullName -Algorithm SHA256).Hash }
    $dstMap = @{}; foreach ($f in $dstFiles) { $dstMap[$f.FullName.Substring($dst.Length).TrimStart('\','/')] = (Get-FileHash $f.FullName -Algorithm SHA256).Hash }
    $added   = @($srcMap.Keys | Where-Object { -not $dstMap.ContainsKey($_) })
    $removed = @($dstMap.Keys | Where-Object { -not $srcMap.ContainsKey($_) })
    $mod     = @($srcMap.Keys | Where-Object { $dstMap.ContainsKey($_) -and $dstMap[$_] -ne $srcMap[$_] })
    $bits = @()
    if ($added.Count)   { $bits += "+$($added.Count) ($($added -join ' '))" }
    if ($removed.Count) { $bits += "-$($removed.Count) ($($removed -join ' '))" }
    if ($mod.Count)     { $bits += "~$($mod.Count) ($($mod -join ' '))" }
    Write-Host ("  {0,-32} {1}" -f $name, ($bits -join "  "))
  }
}

# --------------------------------------------- invocation flags (installed vs new)
Write-Host ""
Write-Host "--- disable-model-invocation: installed vs new ---"
foreach ($p in ($plan | Sort-Object Name)) {
  $dst = Join-Path $TargetDir $p.Name
  $newRaw = Get-Content (Join-Path $p.Src "SKILL.md") -Raw
  $newFlag = if ($newRaw -match "(?m)^disable-model-invocation:\s*true") { "user" } else { "model" }
  if (Test-Path $dst) {
    $oldRaw = Get-Content (Join-Path $dst "SKILL.md") -Raw
    $oldFlag = if ($oldRaw -match "(?m)^disable-model-invocation:\s*true") { "user" } else { "model" }
  } else { $oldFlag = "(absent)" }
  $mark = if ($oldFlag -eq $newFlag) { " " } else { "*" }
  Write-Host (" {0} {1,-32} {2,-9} -> {3}" -f $mark, $p.Name, $oldFlag, $newFlag)
}
