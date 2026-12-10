param(
  [string]$UpstreamDir = 'C:\helpdesk-reference-upstream',
  [string]$StateFile = (Join-Path $PSScriptRoot '..\docs\upstream-sync\UPSTREAM_SYNC_STATE.json')
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path (Join-Path $UpstreamDir '.git'))) {
  throw "Upstream Git clone not found at $UpstreamDir. Clone https://github.com/atulssng-07/Zoho-Desk-and-FSM-architecture.git first."
}
if (-not (Test-Path $StateFile)) {
  throw "Sync state file not found at $StateFile"
}

$state = Get-Content $StateFile -Raw | ConvertFrom-Json
$lastReviewed = $state.lastReviewedCommit

Push-Location $UpstreamDir
try {
  git fetch origin --prune | Out-Null
  $headRef = (git symbolic-ref refs/remotes/origin/HEAD 2>$null)
  if (-not $headRef) {
    git remote set-head origin -a | Out-Null
    $headRef = git symbolic-ref refs/remotes/origin/HEAD
  }
  $defaultBranch = ($headRef -replace '^refs/remotes/origin/', '').Trim()
  $latestCommit = (git rev-parse --short "origin/$defaultBranch").Trim()
  $latestFull = (git rev-parse "origin/$defaultBranch").Trim()
  $reviewedFull = (git rev-parse $lastReviewed).Trim()

  if ($reviewedFull -eq $latestFull) {
    Write-Host "UPSTREAM_STATUS=UP_TO_DATE"
    Write-Host "DEFAULT_BRANCH=$defaultBranch"
    Write-Host "LAST_REVIEWED=$lastReviewed"
    Write-Host "LATEST_COMMIT=$latestCommit"
    Write-Host "NEW_COMMITS=0"
    exit 0
  }

  git merge-base --is-ancestor $reviewedFull $latestFull
  if ($LASTEXITCODE -ne 0) {
    Write-Error "UPSTREAM_HISTORY_REWRITTEN: $lastReviewed is not an ancestor of origin/$defaultBranch ($latestCommit). Stop for manual reconciliation."
    exit 2
  }

  $commits = git log --oneline "$reviewedFull..$latestFull"
  $diffFiles = git diff --name-status "$reviewedFull..$latestFull"

  Write-Host "UPSTREAM_STATUS=CHANGES_AVAILABLE"
  Write-Host "DEFAULT_BRANCH=$defaultBranch"
  Write-Host "LAST_REVIEWED=$lastReviewed"
  Write-Host "LATEST_COMMIT=$latestCommit"
  Write-Host "NEW_COMMITS=$($commits.Count)"
  Write-Host "--- NEW COMMITS ---"
  $commits | ForEach-Object { Write-Host $_ }
  Write-Host "--- CHANGED FILES ---"
  $diffFiles | ForEach-Object { Write-Host $_ }
} finally {
  Pop-Location
}
